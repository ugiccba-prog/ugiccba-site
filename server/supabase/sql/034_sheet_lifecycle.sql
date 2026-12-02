-- Ciclo de vida de las planillas de Google Sheets (034).
-- 1) Estado verificable de la copia: solicitada, en proceso, con error o confirmada tras releer Google.
-- 2) Un fallo de una planilla no frena a las demás (se registra y pasa al final de la cola).
-- 3) Retiro seguro y reconexión: suspende la sincronización sin borrar datos ni tocar el archivo.
-- No modifica registros, versiones, permisos ni destinos existentes. Aplicar después de 033.
begin;

alter table mc_private.sheet_targets
  add column state text not null default 'active' check(state in('active','retiring','retired')),
  add column retired_at timestamptz,
  add column retired_by text,
  add column retire_backup jsonb;

alter table mc_private.outbox
  add column requested_at timestamptz,
  add column requested_by text,
  add column claimed_at timestamptz,
  add column attempts integer not null default 0,
  add column last_error_at timestamptz,
  add column last_error text;

alter table mc_private.activities
  add column sheet_confirmed_at timestamptz,
  add column sheet_confirmed_version bigint;
-- Una copia ya releída y confirmada antes de esta migración sigue figurando como confirmada.
update mc_private.activities a set sheet_confirmed_version=a.projected_version
  where a.projected_version>=0 and exists(select 1 from mc_private.sheet_targets t where t.activity=a.name);

create table mc_private.sheet_retirements(
  id uuid primary key default gen_random_uuid(),
  activity text not null references mc_private.activities(name),
  sheet_id text not null,
  kind text not null default 'retire' check(kind in('retire','reconnect')),
  status text not null default 'requested' check(status in('requested','retired','failed','cancelled','reconnected')),
  request_key text not null,
  requested_by text not null,
  requested_at timestamptz not null default now(),
  source_hash text,
  source_rows integer,
  source_revision bigint,
  equipos jsonb,
  backup jsonb,
  attempts integer not null default 0,
  error text,
  finished_at timestamptz);
create unique index sheet_retire_open on mc_private.sheet_retirements(activity) where status='requested';
create unique index sheet_retire_key on mc_private.sheet_retirements(activity,request_key);
alter table mc_private.sheet_retirements enable row level security;
create policy deny_direct on mc_private.sheet_retirements as restrictive for all to anon,authenticated using(false) with check(false);
revoke all on mc_private.sheet_retirements from public,anon,authenticated;

-- Una actividad retirada o en retiro no recibe trabajos nuevos: los cambios de la base siguen
-- guardándose, pero no se encolan hacia un destino suspendido.
create function mc_private.outbox_state_guard() returns trigger language plpgsql set search_path='' as $$
begin
  if exists(select 1 from mc_private.sheet_targets t where t.activity=new.activity and t.state<>'active') then return null; end if;
  return new;
end$$;
create trigger outbox_state_guard before insert or update on mc_private.outbox
  for each row execute function mc_private.outbox_state_guard();

create function mc_private.sheet_admin_assert(p_uid text,p_activity text) returns void language plpgsql security definer set search_path='' as $$
begin
  if not exists(select 1 from mc_private.settings s join mc_private.users u on u.uid=s.owner_uid
    where s.id and s.owner_uid=p_uid and s.mode='ready' and s.areas ? p_activity
      and u.record->>'status'='activo' and u.record->>'rol'='Dirección UGI'
      and (u.record->>'expiresAt' is null or (u.record->>'expiresAt')::timestamptz>now())) then
    raise exception using errcode='42501',message='Solo Dirección UGI administra las planillas.';
  end if;
end$$;
revoke all on function mc_private.sheet_admin_assert(text,text) from public,anon,authenticated;

-- Los trabajos que entrega el puente quedan marcados como en proceso, con su contador de intentos.
alter function mc_private.worker_jobs(text,integer) rename to worker_jobs_base;
revoke all on function mc_private.worker_jobs_base(text,integer) from public,anon,authenticated;
create function mc_private.worker_jobs(p_secret text,p_limit integer default 5) returns jsonb language plpgsql security definer set search_path='' as $$
declare r jsonb;
begin
  r:=mc_private.worker_jobs_base(p_secret,p_limit);
  update mc_private.outbox o set claimed_at=clock_timestamp(),attempts=o.attempts+1
    where o.activity in(select x->>'activity' from jsonb_array_elements(r) x);
  return r;
end$$;
revoke all on function mc_private.worker_jobs(text,integer) from public;
grant execute on function mc_private.worker_jobs(text,integer) to anon,authenticated;

-- Un destino que falla se anota y pasa al final de la cola: no bloquea a los demás.
create function mc_private.worker_projection_failure(p_secret text,p_activity text,p_version bigint,p_error text) returns jsonb language plpgsql security definer set search_path='' as $$
begin
  perform mc_private.worker_auth(p_secret);
  update mc_private.outbox set last_error_at=clock_timestamp(),last_error=left(coalesce(nullif(btrim(p_error),''),'Error sin detalle'),200),updated_at=clock_timestamp()
    where activity=p_activity and version>=coalesce(p_version,0);
  return jsonb_build_object('ok',true,'recorded',found);
end$$;
revoke all on function mc_private.worker_projection_failure(text,text,bigint,text) from public;
grant execute on function mc_private.worker_projection_failure(text,text,bigint,text) to anon,authenticated;
create function public.mc_worker_projection_failure(p_secret text,p_activity text,p_version bigint,p_error text) returns jsonb language sql security invoker set search_path='' as $$select mc_private.worker_projection_failure(p_secret,p_activity,p_version,p_error);$$;
revoke all on function public.mc_worker_projection_failure(text,text,bigint,text) from public;
grant execute on function public.mc_worker_projection_failure(text,text,bigint,text) to anon,authenticated;

-- La confirmación sólo vale para destinos activos y deja constancia de la lectura posterior en Google.
create or replace function mc_private.worker_projection_ack(p_secret text,p_activity text,p_version bigint,p_sheet text) returns jsonb language plpgsql security definer set search_path='' as $$
#variable_conflict use_variable
declare previous text;st text;begin
 perform mc_private.worker_auth(p_secret);
 if p_sheet !~ '^[a-zA-Z0-9_-]{20,150}$' or p_version<0 then raise exception 'Destino o carga de nombres inválidos.';end if;
 perform 1 from mc_private.activities where name=p_activity for update;
 select sheet_id,state into previous,st from mc_private.sheet_targets where activity=p_activity;
 if previous is not null and previous<>p_sheet then raise exception 'No se cambia un destino existente automáticamente.';end if;
 if st is not null and st<>'active' then raise exception using errcode='PT409',message='La planilla está retirada o en retiro; no se confirma la copia.';end if;
 if not exists(select 1 from mc_private.outbox where activity=p_activity and version>=p_version) then raise exception 'No existe ese trabajo pendiente.';end if;
 insert into mc_private.sheet_targets(activity,sheet_id) values(p_activity,p_sheet) on conflict do nothing;
 update mc_private.activities set projected_version=greatest(projected_version,p_version),sheet_confirmed_at=clock_timestamp(),
   sheet_confirmed_version=greatest(coalesce(sheet_confirmed_version,-1),p_version) where name=p_activity;
 delete from mc_private.outbox where activity=p_activity and version=p_version;
 return jsonb_build_object('verified',true,'version',p_version,'activity',p_activity);
end$$;

-- Las lecturas de CargaPadron y Equipos no escriben en un destino suspendido.
alter function mc_private.worker_padron_batch(text,text,text,text,text,integer,integer,jsonb,text) rename to worker_padron_batch_base;
revoke all on function mc_private.worker_padron_batch_base(text,text,text,text,text,integer,integer,jsonb,text) from public,anon,authenticated;
create function mc_private.worker_padron_batch(p_secret text,p_activity text,p_sheet text,p_action text,p_batch text default null,p_total integer default null,p_offset integer default null,p_rows jsonb default null,p_hash text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  perform mc_private.worker_auth(p_secret);
  if exists(select 1 from mc_private.sheet_targets where activity=p_activity and state<>'active') then
    raise exception using errcode='PT409',message='La planilla está retirada o en retiro.';
  end if;
  return mc_private.worker_padron_batch_base(p_secret,p_activity,p_sheet,p_action,p_batch,p_total,p_offset,p_rows,p_hash);
end$$;
revoke all on function mc_private.worker_padron_batch(text,text,text,text,text,integer,integer,jsonb,text) from public;
grant execute on function mc_private.worker_padron_batch(text,text,text,text,text,integer,integer,jsonb,text) to anon,authenticated;

alter function mc_private.worker_equipos(text,text,text,jsonb) rename to worker_equipos_base;
revoke all on function mc_private.worker_equipos_base(text,text,text,jsonb) from public,anon,authenticated;
create function mc_private.worker_equipos(p_secret text,p_activity text,p_sheet text,p_rows jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
begin
  perform mc_private.worker_auth(p_secret);
  if exists(select 1 from mc_private.sheet_targets where activity=p_activity and state<>'active') then
    raise exception using errcode='PT409',message='La planilla está retirada o en retiro.';
  end if;
  return mc_private.worker_equipos_base(p_secret,p_activity,p_sheet,p_rows);
end$$;
revoke all on function mc_private.worker_equipos(text,text,text,jsonb) from public;
grant execute on function mc_private.worker_equipos(text,text,text,jsonb) to anon,authenticated;

-- El puente sólo recibe destinos activos; los retirados quedan fuera de toda lectura y proyección.
create or replace function mc_private.worker_targets(p_secret text) returns jsonb language plpgsql security definer set search_path='' as $$begin
  perform mc_private.worker_auth(p_secret);
  return coalesce((select jsonb_agg(jsonb_build_object('activity',activity,'sheet_id',sheet_id) order by activity) from mc_private.sheet_targets where state='active'),'[]'::jsonb);
end$$;

-- La revisión del padrón no usa una lectura de una planilla suspendida.
create or replace function mc_private.staging_snapshot(p_uid text,p_activity text) returns jsonb language plpgsql security definer set search_path='' as $$
declare s mc_private.staging%rowtype;habilitado boolean;
begin
 perform mc_private.staging_rows(p_uid,p_activity);
 if exists(select 1 from mc_private.sheet_targets where activity=p_activity and state<>'active') then
   raise exception using errcode='PT409',message='La planilla de esta actividad está retirada. Reconectala para revisar el padrón.';
 end if;
 select * into s from mc_private.staging where activity=p_activity;
 if not found or not s.ready or s.updated_at<clock_timestamp()-interval '15 minutes' then
   raise exception using errcode='PT409',message='El padrón todavía no tiene una lectura completa y reciente de Google Sheets.';
 end if;
 select equipos_habilitado into habilitado from mc_private.activities where name=p_activity;
 return jsonb_build_object('rows',s.rows,'equipos',case when coalesce(habilitado,false) then s.equipos end,'revision',s.snapshot_revision::text,'updatedAt',s.updated_at);
end$$;

-- Solicitud de creación o regeneración: queda registrada y no la confunde con una copia ya confirmada.
create or replace function mc_private.request_sheet_projection(p_uid text,p_activity text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_version bigint; v_sheet text; v_state text;
begin
  perform mc_private.sheet_admin_assert(p_uid,p_activity);
  select version into v_version from mc_private.activities where name=p_activity and enabled for update;
  if not found then raise exception 'La actividad no está habilitada.';end if;
  if exists(select 1 from mc_private.reset_jobs where status='pending' and (activity is null or activity=p_activity)) then
    raise exception using errcode='PT409',message='Hay un borrado en curso para esta actividad.';
  end if;
  select sheet_id,state into v_sheet,v_state from mc_private.sheet_targets where activity=p_activity;
  if v_state is not null and v_state<>'active' then
    raise exception using errcode='PT409',message='La planilla está retirada o en retiro. Reconectala antes de regenerarla.';
  end if;
  insert into mc_private.outbox(activity,version,requested_at,requested_by) values(p_activity,v_version,clock_timestamp(),p_uid)
  on conflict(activity) do update set version=greatest(mc_private.outbox.version,excluded.version),
    requested_at=excluded.requested_at,requested_by=excluded.requested_by,updated_at=clock_timestamp(),
    last_error_at=null,last_error=null,claimed_at=null;
  return jsonb_build_object('queued',true,'creating',v_sheet is null);
end$$;

-- Estado de la copia. «sincronizado» exige cola vacía y una confirmación posterior a la lectura de Google.
create function mc_private.sheet_status(p_uid text,p_activity text) returns jsonb language plpgsql security definer set search_path='' as $$
declare a mc_private.activities%rowtype; o mc_private.outbox%rowtype; t mc_private.sheet_targets%rowtype; j mc_private.sheet_retirements%rowtype; e text;
begin
  perform mc_private.sheet_admin_assert(p_uid,p_activity);
  select * into a from mc_private.activities where name=p_activity;
  if not found then raise exception 'Actividad inexistente.';end if;
  select * into o from mc_private.outbox where activity=p_activity;
  select * into t from mc_private.sheet_targets where activity=p_activity;
  select * into j from mc_private.sheet_retirements where activity=p_activity and status='requested';
  e:=case
    when t.state='retiring' then 'retirando'
    when t.state='retired' then 'retirada'
    when o.activity is not null and o.last_error_at is not null and (o.claimed_at is null or o.last_error_at>=o.claimed_at) then 'error'
    when o.activity is not null and o.claimed_at is not null and o.claimed_at>=o.updated_at and o.claimed_at>clock_timestamp()-interval '10 minutes' then 'procesando'
    when o.activity is not null then 'solicitada'
    when t.activity is null then 'sin_planilla'
    when a.projected_version>=a.version and coalesce(a.sheet_confirmed_version,-1)>=a.version then 'sincronizado'
    else 'solicitada' end;
  return jsonb_build_object('estado',e,'version',a.version,'versionConfirmada',a.sheet_confirmed_version,'confirmadaEn',a.sheet_confirmed_at,
    'solicitadaEn',o.requested_at,'intentos',coalesce(o.attempts,0),'error',case when e='error' then o.last_error end,
    'planilla',coalesce(t.state,'ninguna'),'retiradaEn',t.retired_at,'retiro',case when j.id is null then null else jsonb_build_object('id',j.id,'desde',j.requested_at,'intentos',j.attempts) end);
end$$;
revoke all on function mc_private.sheet_status(text,text) from public,anon,authenticated;
grant execute on function mc_private.sheet_status(text,text) to service_role;
create function public.mc_sheet_status(p_uid text,p_activity text) returns jsonb language sql security invoker set search_path='' as $$select mc_private.sheet_status(p_uid,p_activity);$$;
revoke all on function public.mc_sheet_status(text,text) from public,anon,authenticated;
grant execute on function public.mc_sheet_status(text,text) to service_role;

-- Solicitud de retiro. Se bloquea si hay algo que pueda perderse; es idempotente por request y por actividad.
create function mc_private.request_sheet_retirement(p_uid text,p_activity text,p_request text,p_revision text) returns jsonb language plpgsql security definer set search_path='' as $$
declare t mc_private.sheet_targets%rowtype; a mc_private.activities%rowtype; s mc_private.staging%rowtype; j mc_private.sheet_retirements%rowtype;
begin
  perform mc_private.sheet_admin_assert(p_uid,p_activity);
  if p_request is null or p_request !~ '^[a-zA-Z0-9_-]{16,100}$' then raise exception using errcode='22023',message='Identificador de solicitud inválido.';end if;
  select * into a from mc_private.activities where name=p_activity and enabled for update;
  if not found then raise exception 'La actividad no está habilitada.';end if;
  select * into j from mc_private.sheet_retirements where activity=p_activity and request_key=p_request;
  if found then return jsonb_build_object('retiring',j.status='requested','retired',j.status='retired','id',j.id,'repeat',true);end if;
  select * into t from mc_private.sheet_targets where activity=p_activity for update;
  if not found then raise exception using errcode='PT409',message='La actividad no tiene planilla para retirar.';end if;
  if t.state='retired' then return jsonb_build_object('retired',true,'already',true);end if;
  select * into j from mc_private.sheet_retirements where activity=p_activity and status='requested';
  if found then return jsonb_build_object('retiring',true,'id',j.id,'already',true);end if;
  if exists(select 1 from mc_private.reset_jobs where status='pending' and (activity is null or activity=p_activity)) then
    raise exception using errcode='PT409',message='Hay un borrado de prueba en curso para esta actividad.';
  end if;
  if exists(select 1 from mc_private.outbox where activity=p_activity) then
    raise exception using errcode='PT409',message='La copia a Sheets está solicitada, en proceso o con error. Esperá a que se confirme o resolvé el error antes de retirar.';
  end if;
  if a.projected_version<a.version then
    raise exception using errcode='PT409',message='Hay cambios que todavía no llegaron a Sheets. Esperá la confirmación antes de retirar.';
  end if;
  select * into s from mc_private.staging where activity=p_activity for update;
  if not found or not s.ready or s.batch_id is not null or s.updated_at<clock_timestamp()-interval '15 minutes' then
    raise exception using errcode='PT409',message='La lectura de CargaPadron está incompleta o desactualizada. Esperá la próxima lectura.';
  end if;
  if p_revision is distinct from s.snapshot_revision::text then
    raise exception using errcode='PT409',message='El padrón cambió mientras se revisaba. Volvé a intentar.';
  end if;
  insert into mc_private.sheet_retirements(activity,sheet_id,request_key,requested_by,source_hash,source_rows,source_revision,equipos)
    values(p_activity,t.sheet_id,p_request,p_uid,s.source_hash,jsonb_array_length(s.rows),s.snapshot_revision,s.equipos)
    returning * into j;
  update mc_private.sheet_targets set state='retiring' where activity=p_activity;
  return jsonb_build_object('retiring',true,'id',j.id);
end$$;
revoke all on function mc_private.request_sheet_retirement(text,text,text,text) from public,anon,authenticated;
grant execute on function mc_private.request_sheet_retirement(text,text,text,text) to service_role;
create function public.mc_request_sheet_retirement(p_uid text,p_activity text,p_request text,p_revision text) returns jsonb language sql security invoker set search_path='' as $$select mc_private.request_sheet_retirement(p_uid,p_activity,p_request,p_revision);$$;
revoke all on function public.mc_request_sheet_retirement(text,text,text,text) from public,anon,authenticated;
grant execute on function public.mc_request_sheet_retirement(text,text,text,text) to service_role;

-- Cancelar un retiro que todavía no se confirmó.
create function mc_private.cancel_sheet_retirement(p_uid text,p_activity text) returns jsonb language plpgsql security definer set search_path='' as $$
declare j mc_private.sheet_retirements%rowtype;
begin
  perform mc_private.sheet_admin_assert(p_uid,p_activity);
  perform 1 from mc_private.activities where name=p_activity for update;
  select * into j from mc_private.sheet_retirements where activity=p_activity and status='requested' for update;
  if not found then return jsonb_build_object('cancelled',false);end if;
  update mc_private.sheet_retirements set status='cancelled',finished_at=clock_timestamp(),error='Cancelado por Dirección.' where id=j.id;
  update mc_private.sheet_targets set state='active' where activity=p_activity and state='retiring';
  return jsonb_build_object('cancelled',true);
end$$;
revoke all on function mc_private.cancel_sheet_retirement(text,text) from public,anon,authenticated;
grant execute on function mc_private.cancel_sheet_retirement(text,text) to service_role;
create function public.mc_cancel_sheet_retirement(p_uid text,p_activity text) returns jsonb language sql security invoker set search_path='' as $$select mc_private.cancel_sheet_retirement(p_uid,p_activity);$$;
revoke all on function public.mc_cancel_sheet_retirement(text,text) from public,anon,authenticated;
grant execute on function public.mc_cancel_sheet_retirement(text,text) to service_role;

-- Reconexión: vuelve a vincular el mismo archivo, exige una lectura nueva y regenera la copia.
create function mc_private.reconnect_sheet(p_uid text,p_activity text,p_request text) returns jsonb language plpgsql security definer set search_path='' as $$
declare t mc_private.sheet_targets%rowtype; v bigint;
begin
  perform mc_private.sheet_admin_assert(p_uid,p_activity);
  if p_request is null or p_request !~ '^[a-zA-Z0-9_-]{16,100}$' then raise exception using errcode='22023',message='Identificador de solicitud inválido.';end if;
  select version into v from mc_private.activities where name=p_activity and enabled for update;
  if not found then raise exception 'La actividad no está habilitada.';end if;
  if exists(select 1 from mc_private.sheet_retirements where activity=p_activity and request_key=p_request) then return jsonb_build_object('reconnected',true,'repeat',true);end if;
  select * into t from mc_private.sheet_targets where activity=p_activity for update;
  if not found then raise exception using errcode='PT409',message='La actividad no tiene planilla.';end if;
  if t.state='active' then return jsonb_build_object('reconnected',true,'already',true);end if;
  if t.state='retiring' then raise exception using errcode='PT409',message='El retiro todavía no terminó. Cancelalo o esperá su confirmación.';end if;
  if exists(select 1 from mc_private.reset_jobs where status='pending' and (activity is null or activity=p_activity)) then
    raise exception using errcode='PT409',message='Hay un borrado de prueba en curso para esta actividad.';
  end if;
  update mc_private.sheet_targets set state='active',retired_at=null,retired_by=null where activity=p_activity;
  insert into mc_private.sheet_retirements(activity,sheet_id,kind,status,request_key,requested_by,finished_at,backup)
    values(p_activity,t.sheet_id,'reconnect','reconnected',p_request,p_uid,clock_timestamp(),t.retire_backup);
  -- La planilla pudo editarse mientras estuvo retirada: no se reutiliza la lectura anterior.
  update mc_private.staging set ready=false,batch_id=null,pending_hash=null,expected_rows=null,source_hash=null where activity=p_activity;
  delete from mc_private.padron_parts where activity=p_activity;
  insert into mc_private.outbox(activity,version,requested_at,requested_by) values(p_activity,v,clock_timestamp(),p_uid)
    on conflict(activity) do update set version=greatest(mc_private.outbox.version,excluded.version),requested_at=excluded.requested_at,requested_by=excluded.requested_by,updated_at=clock_timestamp(),last_error_at=null,last_error=null,claimed_at=null;
  return jsonb_build_object('reconnected',true);
end$$;
revoke all on function mc_private.reconnect_sheet(text,text,text) from public,anon,authenticated;
grant execute on function mc_private.reconnect_sheet(text,text,text) to service_role;
create function public.mc_reconnect_sheet(p_uid text,p_activity text,p_request text) returns jsonb language sql security invoker set search_path='' as $$select mc_private.reconnect_sheet(p_uid,p_activity,p_request);$$;
revoke all on function public.mc_reconnect_sheet(text,text,text) from public,anon,authenticated;
grant execute on function public.mc_reconnect_sheet(text,text,text) to service_role;

-- Puente: lista el retiro abierto, guarda el respaldo verificado y confirma o informa el fallo.
create function mc_private.retire_worker(p_secret text,p_action text,p_job uuid default null,p_report jsonb default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare j mc_private.sheet_retirements%rowtype; t mc_private.sheet_targets%rowtype;
begin
  perform mc_private.worker_auth(p_secret);
  if p_action='list' then
    -- Un retiro abierto más de una hora se cierra y el destino vuelve a sincronizarse.
    for j in select * from mc_private.sheet_retirements where status='requested' and requested_at<clock_timestamp()-interval '1 hour' for update loop
      update mc_private.sheet_retirements set status='failed',finished_at=clock_timestamp(),error='Se agotó el tiempo del retiro.' where id=j.id;
      update mc_private.sheet_targets set state='active' where activity=j.activity and state='retiring';
    end loop;
    select * into j from mc_private.sheet_retirements where status='requested' order by requested_at limit 1;
    if not found then return jsonb_build_object('pending',false);end if;
    return jsonb_build_object('pending',true,'id',j.id,'activity',j.activity,'sheetId',j.sheet_id,'sourceHash',j.source_hash,'sourceRows',j.source_rows,'equipos',j.equipos,'backup',j.backup,'attempts',j.attempts);
  end if;
  select * into j from mc_private.sheet_retirements where id=p_job for update;
  if not found then raise exception using errcode='PT409',message='Retiro inexistente.';end if;
  if p_action='backup_saved' then
    if j.status<>'requested' then raise exception using errcode='PT409',message='El retiro ya no está vigente.';end if;
    if p_report->>'fileId' is null or p_report->>'sha256' !~ '^[0-9a-f]{64}$' then raise exception 'Respaldo inválido.';end if;
    if j.backup is not null and j.backup->>'sha256' is distinct from p_report->>'sha256' then raise exception using errcode='PT409',message='Ya hay otro respaldo registrado.';end if;
    update mc_private.sheet_retirements set backup=jsonb_build_object('fileId',p_report->>'fileId','sha256',p_report->>'sha256') where id=j.id;
    return jsonb_build_object('ok',true);
  end if;
  if p_action='confirm' then
    if j.status='retired' then return jsonb_build_object('ok',true,'repeat',true);end if;
    if j.status<>'requested' then raise exception using errcode='PT409',message='El retiro ya no está vigente.';end if;
    if j.backup is null then raise exception using errcode='PT409',message='Falta el respaldo verificado.';end if;
    if p_report->>'sourceHash' is distinct from j.source_hash or (p_report->>'sourceRows')::integer is distinct from j.source_rows then
      raise exception using errcode='PT409',message='La planilla cambió durante el retiro.';
    end if;
    if exists(select 1 from mc_private.reset_jobs where status='pending' and (activity is null or activity=j.activity)) then
      raise exception using errcode='PT409',message='Hay un borrado de prueba en curso.';
    end if;
    perform 1 from mc_private.activities where name=j.activity for update;
    update mc_private.sheet_targets set state='retired',retired_at=clock_timestamp(),retired_by=j.requested_by,retire_backup=j.backup where activity=j.activity;
    delete from mc_private.outbox where activity=j.activity;
    update mc_private.sheet_retirements set status='retired',finished_at=clock_timestamp(),error=null where id=j.id;
    return jsonb_build_object('ok',true);
  end if;
  if p_action='fail' then
    if j.status<>'requested' then return jsonb_build_object('ok',true,'repeat',true);end if;
    update mc_private.sheet_retirements set attempts=attempts+1,error=left(coalesce(p_report->>'error','Error sin detalle'),200) where id=j.id returning * into j;
    if j.attempts>=3 or coalesce((p_report->>'final')::boolean,false) then
      update mc_private.sheet_retirements set status='failed',finished_at=clock_timestamp() where id=j.id;
      update mc_private.sheet_targets set state='active' where activity=j.activity and state='retiring';
      return jsonb_build_object('ok',true,'closed',true);
    end if;
    return jsonb_build_object('ok',true,'closed',false);
  end if;
  raise exception 'Acción inválida.';
end$$;
revoke all on function mc_private.retire_worker(text,text,uuid,jsonb) from public;
grant execute on function mc_private.retire_worker(text,text,uuid,jsonb) to anon,authenticated;
create function public.mc_retire_worker(p_secret text,p_action text,p_job uuid default null,p_report jsonb default null) returns jsonb language sql security invoker set search_path='' as $$select mc_private.retire_worker(p_secret,p_action,p_job,p_report);$$;
revoke all on function public.mc_retire_worker(text,text,uuid,jsonb) from public;
grant execute on function public.mc_retire_worker(text,text,uuid,jsonb) to anon,authenticated;

commit;
