-- Safe reset: queued by owner, executed only by the authorized institutional bridge
-- after a private verified database backup and verified cleanup of all selected Sheets.
begin;
create table mc_private.reset_control(id boolean primary key default true check(id),enabled boolean not null default true, private_backup_checked_at timestamptz);
insert into mc_private.reset_control default values;
create table mc_private.reset_jobs(
 id uuid primary key default gen_random_uuid(), uid text not null, activity text, targets jsonb not null,
 status text not null default 'pending' check(status in('pending','complete')),
 created_at timestamptz not null default now(), finished_at timestamptz, last_error_at timestamptz,
 db_backup jsonb, sheet_backups jsonb not null default '{}'::jsonb,
 cleared jsonb not null default '{}'::jsonb, result jsonb);
create unique index reset_one_pending on mc_private.reset_jobs((true)) where status='pending';
alter table mc_private.reset_control enable row level security;
alter table mc_private.reset_jobs enable row level security;
revoke all on mc_private.reset_control,mc_private.reset_jobs from public,anon,authenticated;
create or replace function mc_private.reset_pruebas_execute(p_uid text,p_confirm text,p_activity text default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare c mc_private.settings%rowtype; a record; n bigint; counts jsonb:='{}'::jsonb; total jsonb:='{}'::jsonb; newver bigint;
 keep_ids text[]; affected_ids text[];
begin
 select * into strict c from mc_private.settings where id;
 if p_uid is distinct from c.owner_uid then raise exception using errcode='42501',message='Solo la cuenta propietaria puede borrar los datos de prueba.';end if;
 if p_confirm is distinct from 'BORRAR TODO' then raise exception using errcode='22023',message='Escribí BORRAR TODO para confirmar.';end if;
 if p_activity is not null and not exists(select 1 from mc_private.activities where name=p_activity) then raise exception using errcode='22023',message='Actividad inexistente.';end if;
 perform pg_advisory_xact_lock(3602027);
 select coalesce(array_agg(distinct id),'{}') into affected_ids from (
   select person_id as id from mc_private.inscripciones where p_activity is null or activity=p_activity
   union select r->>'id' from mc_private.records d cross join lateral jsonb_array_elements(d.data->'rows') r where d.kind='padron' and (p_activity is null or d.activity=p_activity)
 ) ids where id is not null;
 for a in select name from mc_private.activities where p_activity is null or name=p_activity order by name loop
  counts:='{}'::jsonb;
  delete from mc_private.records where activity=a.name and kind in('padron','asistencia','evaluaciones','sesiones');get diagnostics n=row_count;counts:=counts||jsonb_build_object('registros',n);
  delete from mc_private.fichas where activity=a.name;get diagnostics n=row_count;counts:=counts||jsonb_build_object('fichas',n);
  delete from mc_private.versions where activity=a.name;
  delete from mc_private.receipts where activity=a.name;
  delete from mc_private.audit where activity=a.name;get diagnostics n=row_count;counts:=counts||jsonb_build_object('auditoria',n);
  delete from mc_private.archives where activity=a.name;get diagnostics n=row_count;counts:=counts||jsonb_build_object('temporadas_archivadas',n);
  delete from mc_private.movimientos_padron m using mc_private.inscripciones i where i.id=m.inscription_id and i.activity=a.name;
  delete from mc_private.inscripciones where activity=a.name;get diagnostics n=row_count;counts:=counts||jsonb_build_object('inscripciones',n);
  delete from mc_private.padron_parts where activity=a.name;
  update mc_private.staging set rows='[]'::jsonb,ready=false,batch_id=null,expected_rows=null,source_hash=null,pending_hash=null,snapshot_revision=snapshot_revision+1,updated_at=now() where activity=a.name;
  if to_regclass('mc_private.inteligencia_cases') is not null then
   execute 'delete from mc_private.inteligencia_cases where activity=$1' using a.name;get diagnostics n=row_count;counts:=counts||jsonb_build_object('alertas',n);
  end if;
  if to_regclass('mc_private.mc_competitions') is not null then
   execute 'delete from mc_private.mc_competition_events e using mc_private.mc_competitions x where x.id=e.competition_id and x.activity_id=$1' using a.name;
   execute 'delete from mc_private.mc_competition_roster r using mc_private.mc_competitions x where x.id=r.competition_id and x.activity_id=$1' using a.name;
   execute 'delete from mc_private.mc_competitions where activity_id=$1' using a.name;get diagnostics n=row_count;counts:=counts||jsonb_build_object('competencias',n);
  end if;
  -- La planilla de Sheets se vuelve a proyectar vacía.
  update mc_private.activities set version=version+1,epoch=epoch+1 where name=a.name returning version into newver;
  insert into mc_private.outbox values(a.name,newver,now()) on conflict(activity)do update set version=excluded.version,updated_at=excluded.updated_at;
  total:=total||jsonb_build_object(a.name,counts);
 end loop;
 -- Identidades: quedan solo las que todavía aparecen en algún padrón no borrado.
 select coalesce(array_agg(distinct r->>'id'),'{}') into keep_ids from mc_private.records d cross join lateral jsonb_array_elements(d.data->'rows') r where d.kind='padron';
 keep_ids:=keep_ids||coalesce((select array_agg(distinct person_id) from mc_private.inscripciones),'{}');
 delete from mc_private.personas p where not exists(select 1 from mc_private.inscripciones i where i.person_id=p.id) and not (p.id=any(keep_ids)) and (p_activity is null or p.id=any(affected_ids));get diagnostics n=row_count;total:=total||jsonb_build_object('personas',n);
 delete from mc_private.identities where not (id=any(keep_ids)) and (p_activity is null or id=any(affected_ids));get diagnostics n=row_count;total:=total||jsonb_build_object('dni',n);
 update mc_private.personas_revision set revision=revision+1 where id;
 insert into mc_private.resets(uid,alcance,conteos) values(p_uid,coalesce(p_activity,'Todas las actividades'),total);
 return jsonb_build_object('ok',true,'alcance',coalesce(p_activity,'Todas las actividades'),'conteos',total);
end$$;

revoke all on function mc_private.reset_pruebas_execute(text,text,text) from public,anon,authenticated,service_role;

create function mc_private.reset_assert_owner(p_uid text) returns void language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from mc_private.settings s join mc_private.users u on u.uid=s.owner_uid where s.id and s.owner_uid=p_uid and u.record->>'status'='activo') then
  raise exception using errcode='42501',message='Solo la cuenta propietaria puede borrar los datos de prueba.';
 end if;
end$$;
revoke all on function mc_private.reset_assert_owner(text) from public,anon,authenticated,service_role;
create function mc_private.reset_status(p_uid text) returns jsonb language plpgsql security definer set search_path='' as $$
declare j mc_private.reset_jobs%rowtype;begin
 perform mc_private.reset_assert_owner(p_uid);
 select * into j from mc_private.reset_jobs order by created_at desc limit 1;
 return jsonb_build_object('enabled',(select enabled from mc_private.reset_control where id),'backupReady',coalesce((select private_backup_checked_at>now()-interval '15 minutes' from mc_private.reset_control where id),false),'jobId',j.id,'status',j.status,'alcance',coalesce(j.activity,'Todas las actividades'),'total',jsonb_array_length(j.targets),'cleared',(select count(*) from jsonb_object_keys(j.cleared)),'backup',j.db_backup is not null,'errorAt',j.last_error_at,'projectionPending',(select count(*) from mc_private.outbox o where j.id is not null and (j.activity is null or o.activity=j.activity)),'conteos',j.result->'conteos');
end$$;
revoke all on function mc_private.reset_status(text) from public,anon,authenticated;
grant execute on function mc_private.reset_status(text) to service_role;
create function public.mc_reset_status(p_uid text) returns jsonb language sql security invoker set search_path='' as $$select mc_private.reset_status(p_uid);$$;
revoke all on function public.mc_reset_status(text) from public,anon,authenticated;
grant execute on function public.mc_reset_status(text) to service_role;

create or replace function mc_private.reset_pruebas(p_uid text,p_confirm text,p_activity text default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare t jsonb;n integer;begin
 perform mc_private.reset_assert_owner(p_uid);
 if p_confirm is distinct from 'BORRAR TODO' then raise exception using errcode='22023',message='Escribí BORRAR TODO para confirmar.';end if;
 perform pg_advisory_xact_lock(3602027);
 if not (select enabled from mc_private.reset_control where id) then raise exception using errcode='42501',message='El borrado de prueba está deshabilitado.';end if;
 if exists(select 1 from mc_private.reset_jobs where status='pending') then raise exception using errcode='PT409',message='Hay un borrado en curso. Consultá su estado.';end if;
 if not coalesce((select private_backup_checked_at>now()-interval '15 minutes' from mc_private.reset_control where id),false) then raise exception using errcode='PT409',message='El puente todavía no verificó el respaldo privado.';end if;
 select count(*) into n from mc_private.activities where p_activity is null or name=p_activity;
 select coalesce(jsonb_agg(jsonb_build_object('activity',a.name,'sheet_id',s.sheet_id) order by a.name),'[]') into t from mc_private.activities a join mc_private.sheet_targets s on s.activity=a.name where (p_activity is null or a.name=p_activity) and s.sheet_id is not null;
 if n=0 or n<>jsonb_array_length(t) then raise exception using errcode='PT409',message='Faltan planillas oficiales registradas; no se inició el borrado.';end if;
 insert into mc_private.reset_jobs(uid,activity,targets) values(p_uid,p_activity,t);
 return mc_private.reset_status(p_uid);
end$$;
create or replace function public.mc_reset_pruebas(p_uid text,p_confirm text,p_activity text default null) returns jsonb language sql security invoker set search_path='' as $$select mc_private.reset_pruebas(p_uid,p_confirm,p_activity);$$;

-- Serialize all ordinary activity writes with the request/completion and reject
-- writes for the affected activities while the external bridge is working.
alter function mc_private.commit_snapshot(jsonb) rename to commit_snapshot_before_reset;
revoke all on function mc_private.commit_snapshot_before_reset(jsonb) from public,anon,authenticated,service_role;
create function mc_private.commit_snapshot(p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if p#>>'{operation,tipo}' in('PADRON_SYNC','ALTA_PADRON','ALTA_PADRON_LOTE','BAJA_PADRON','LEGAJO','RESET_DATOS') then perform pg_advisory_xact_lock(3602027);
 else perform pg_advisory_xact_lock_shared(3602027);end if;
 if exists(select 1 from mc_private.reset_jobs where status='pending' and (activity is null or activity=p->>'activity')) then raise exception using errcode='PT409',message='Hay un borrado de prueba en curso. No se guardó la operación.';end if;
 return mc_private.commit_snapshot_before_reset(p);
end$$;
revoke all on function mc_private.commit_snapshot(jsonb) from public,anon,authenticated;
grant execute on function mc_private.commit_snapshot(jsonb) to service_role;
create or replace function public.mc_commit(p jsonb) returns jsonb language sql security invoker set search_path='' as $$select mc_private.commit_snapshot(p);$$;

alter function mc_private.worker_padron_batch(text,text,text,text,text,integer,integer,jsonb,text) rename to worker_padron_batch_before_reset;
revoke all on function mc_private.worker_padron_batch_before_reset(text,text,text,text,text,integer,integer,jsonb,text) from public,anon,authenticated;
create function mc_private.worker_padron_batch(p_secret text,p_activity text,p_sheet text,p_action text,p_batch text default null,p_total integer default null,p_offset integer default null,p_rows jsonb default null,p_hash text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 perform mc_private.worker_auth(p_secret);
 perform pg_advisory_xact_lock_shared(3602027);
 if exists(select 1 from mc_private.reset_jobs where status='pending' and (activity is null or activity=p_activity)) then
  raise exception using errcode='PT409',message='El padrón está en proceso de borrado.';
 end if;
 return mc_private.worker_padron_batch_before_reset(p_secret,p_activity,p_sheet,p_action,p_batch,p_total,p_offset,p_rows,p_hash);
end$$;
revoke all on function mc_private.worker_padron_batch(text,text,text,text,text,integer,integer,jsonb,text) from public;
grant execute on function mc_private.worker_padron_batch(text,text,text,text,text,integer,integer,jsonb,text) to anon,authenticated;
create or replace function public.mc_worker_padron_batch(p_secret text,p_activity text,p_sheet text,p_action text,p_batch text default null,p_total integer default null,p_offset integer default null,p_rows jsonb default null,p_hash text default null)
returns jsonb language sql security invoker set search_path='' as $$select mc_private.worker_padron_batch(p_secret,p_activity,p_sheet,p_action,p_batch,p_total,p_offset,p_rows,p_hash);$$;

-- The bridge uses the original private maintenance credential, never the public key alone.
create function mc_private.reset_worker(p_secret text,p_action text,p_job uuid default null,p_activity text default null,p_report jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare j mc_private.reset_jobs%rowtype;b jsonb; extra jsonb; k text; t jsonb; r jsonb;
begin
 perform mc_private.source_auth(p_secret);
 if p_action='preflight' then
  update mc_private.reset_control set private_backup_checked_at=case when p_report->>'private'='true' then now() else null end where id;
  return jsonb_build_object('ok',true);
 end if;
 if p_action='list' then
  select * into j from mc_private.reset_jobs where status='pending';
  return case when not found then jsonb_build_object('pending',false) else jsonb_build_object('pending',true,'id',j.id,'targets',j.targets,'backup',j.db_backup,'sheetBackups',j.sheet_backups,'cleared',j.cleared) end;
 end if;
 perform pg_advisory_xact_lock(3602027);
 select * into j from mc_private.reset_jobs where id=p_job and status='pending' for update;
 if not found then raise exception using errcode='PT409',message='El borrado ya no está pendiente.';end if;
 if p_action='failed' then
  update mc_private.reset_jobs set last_error_at=now() where id=j.id;return jsonb_build_object('ok',true);
 end if;
 if p_action='backup' then
  b:=mc_private.backup(p_secret);
  -- Include optional module records and all staged data for manual recovery.
  extra:=jsonb_build_object('staging',coalesce((select jsonb_agg(to_jsonb(s)) from mc_private.staging s),'[]'));
  foreach k in array array['inteligencia_cases','mc_competitions','mc_competition_events','mc_competition_roster'] loop
   if to_regclass('mc_private.'||k) is not null then
    execute format('select coalesce(jsonb_agg(to_jsonb(x)),''[]''::jsonb) from mc_private.%I x',k) into t;
    extra:=extra||jsonb_build_object(k,t);
   end if;
  end loop;
  return b||jsonb_build_object('resetJob',j.id,'resetExtra',extra);
 end if;
 if p_action in('database_saved','sheet_saved') then
  if jsonb_typeof(p_report) is distinct from 'object' or coalesce(p_report->>'sha256','') !~ '^[0-9a-f]{64}$' or coalesce(p_report->>'fileId','')='' then raise exception 'Falta comprobante de respaldo.';end if;
  if p_action='database_saved' then
   if j.db_backup is not null and j.db_backup is distinct from p_report then raise exception 'El respaldo ya fue registrado.';end if;
   update mc_private.reset_jobs set db_backup=p_report,last_error_at=null where id=j.id;
  else
   if j.db_backup is null or not exists(select 1 from jsonb_array_elements(j.targets) x where x->>'activity'=p_activity) then raise exception 'Destino o respaldo inválido.';end if;
   if j.sheet_backups?p_activity and j.sheet_backups->p_activity is distinct from p_report then raise exception 'El respaldo de la planilla ya fue registrado.';end if;
   update mc_private.reset_jobs set sheet_backups=sheet_backups||jsonb_build_object(p_activity,p_report),last_error_at=null where id=j.id;
  end if;
  return jsonb_build_object('ok',true);
 end if;
 if p_action='sheet_cleared' then
  if j.db_backup is null or not(j.sheet_backups?p_activity) or p_report->>'empty' is distinct from 'true' then raise exception 'No se verificó el respaldo y vaciado de la planilla.';end if;
  update mc_private.reset_jobs set cleared=cleared||jsonb_build_object(p_activity,true),last_error_at=null where id=j.id;
  return jsonb_build_object('ok',true);
 end if;
 if p_action='finish' then
  if j.db_backup is null or exists(select 1 from jsonb_array_elements(j.targets) x where not(j.cleared?(x->>'activity')) or not(j.sheet_backups?(x->>'activity'))) then raise exception 'No se verificaron todas las planillas y respaldos.';end if;
  -- The completion flag is visible only within this transaction until commit.
  update mc_private.reset_jobs set status='complete' where id=j.id;
  r:=mc_private.reset_pruebas_execute(j.uid,'BORRAR TODO',j.activity);
  update mc_private.reset_jobs set finished_at=now(),result=r,last_error_at=null where id=j.id;
  return r;
 end if;
 raise exception 'Acción de borrado inválida.';
end$$;
revoke all on function mc_private.reset_worker(text,text,uuid,text,jsonb) from public;
grant execute on function mc_private.reset_worker(text,text,uuid,text,jsonb) to anon,authenticated;
create function public.mc_reset_worker(p_secret text,p_action text,p_job uuid default null,p_activity text default null,p_report jsonb default null)
returns jsonb language sql security invoker set search_path='' as $$select mc_private.reset_worker(p_secret,p_action,p_job,p_activity,p_report);$$;
revoke all on function public.mc_reset_worker(text,text,uuid,text,jsonb) from public;
grant execute on function public.mc_reset_worker(text,text,uuid,text,jsonb) to anon,authenticated;
-- Optional modules use separate write RPCs; freeze those writes while the
-- backup/clear process is pending, to prevent new records after the backup.
create function mc_private.reset_guard_optional() returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform pg_advisory_xact_lock_shared(3602027);
 if exists(select 1 from mc_private.reset_jobs where status='pending') then
  raise exception using errcode='PT409',message='Hay un borrado de prueba en curso. No se guardó la operación.';
 end if;
 return null;
end$$;
revoke all on function mc_private.reset_guard_optional() from public,anon,authenticated;
do $$declare t text;begin
 foreach t in array array['inteligencia_cases','mc_competitions','mc_competition_events','mc_competition_roster'] loop
  if to_regclass('mc_private.'||t) is not null then
   execute format('create trigger reset_guard_optional before insert or update or delete or truncate on mc_private.%I for each statement execute function mc_private.reset_guard_optional()',t);
  end if;
 end loop;
end$$;
commit;
