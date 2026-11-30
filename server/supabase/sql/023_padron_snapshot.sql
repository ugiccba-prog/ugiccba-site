-- Entrada de padrones por lotes completos, independientes de la proyección.
begin;
alter table mc_private.staging add column ready boolean not null default false,
 add column batch_id text, add column expected_rows integer, add column source_hash text,
 add column pending_hash text, add column snapshot_revision bigint not null default 0;
create table mc_private.padron_parts(
 activity text not null references mc_private.staging(activity) on delete cascade,
 offset_rows integer not null check(offset_rows>=0), rows jsonb not null,
 primary key(activity,offset_rows));
alter table mc_private.padron_parts enable row level security;
revoke all on mc_private.padron_parts from public,anon,authenticated;
create function mc_private.worker_padron_batch(p_secret text,p_activity text,p_sheet text,p_action text,p_batch text default null,p_total integer default null,p_offset integer default null,p_rows jsonb default null,p_hash text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s mc_private.staging%rowtype; part record; n integer:=0; assembled jsonb;
begin
 perform mc_private.worker_auth(p_secret);
 if not exists(select 1 from mc_private.sheet_targets where activity=p_activity and sheet_id=p_sheet) then raise exception 'Destino de padrón inválido.';end if;
 insert into mc_private.staging(activity) values(p_activity) on conflict do nothing;
 select * into strict s from mc_private.staging where activity=p_activity for update;
 if p_action='invalidate' then
   update mc_private.staging set ready=false,batch_id=null,pending_hash=null,expected_rows=null where activity=p_activity;
   delete from mc_private.padron_parts where activity=p_activity;
   return jsonb_build_object('ok',true);
 end if;
 if p_action='begin' then
   if p_batch is null or p_batch !~ '^[0-9a-fA-F-]{36}$' or p_hash is null or length(p_hash) not between 32 and 100 or p_total is null or p_total<0 then raise exception 'Cabecera de padrón inválida.';end if;
   if s.ready and s.source_hash=p_hash and jsonb_array_length(s.rows)=p_total then
      update mc_private.staging set updated_at=clock_timestamp() where activity=p_activity;
      return jsonb_build_object('ok',true,'unchanged',true,'rows',p_total);
   end if;
   update mc_private.staging set ready=false,batch_id=p_batch,pending_hash=p_hash,expected_rows=p_total where activity=p_activity;
   delete from mc_private.padron_parts where activity=p_activity;
   return jsonb_build_object('ok',true,'unchanged',false);
 end if;
 if s.batch_id is null or s.batch_id is distinct from p_batch or s.ready then raise exception 'El lote de padrón ya no está vigente.';end if;
 if p_action='part' then
   if p_offset is null or p_offset<0 or jsonb_typeof(p_rows) is distinct from 'array' then raise exception 'Parte inválida.';end if;
   n:=jsonb_array_length(p_rows);
   if n not between 1 and 500 or p_offset::bigint+n>s.expected_rows or octet_length(p_rows::text)>500000 then raise exception 'Parte fuera de capacidad.';end if;
   if exists(select 1 from jsonb_array_elements(p_rows) r where jsonb_typeof(r) is distinct from 'object'
    or exists(select 1 from jsonb_each(r) f where f.key not in('fila','categoria','equipo','jugador','apellido','nombre','dni','filaId'))
    or length(coalesce(r->>'categoria',''))>160 or length(coalesce(r->>'equipo',''))>160 or length(coalesce(r->>'jugador',''))>160
    or length(coalesce(r->>'apellido',''))>160 or length(coalesce(r->>'nombre',''))>160 or length(coalesce(r->>'dni',''))>20
    or coalesce(r->>'filaId','') !~ '^[0-9a-fA-F]{8}-([0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12} or (r?'fila' and jsonb_typeof(r->'fila') is distinct from 'number')) then raise exception 'Filas inválidas.';end if;
   insert into mc_private.padron_parts(activity,offset_rows,rows) values(p_activity,p_offset,p_rows) on conflict do nothing;
   if not exists(select 1 from mc_private.padron_parts where activity=p_activity and offset_rows=p_offset and rows=p_rows) then raise exception 'Parte repetida con contenido distinto.';end if;
   return jsonb_build_object('ok',true,'rows',n);
 end if;
 if p_action='finish' then
   for part in select offset_rows,rows from mc_private.padron_parts where activity=p_activity order by offset_rows loop
     if part.offset_rows<>n then raise exception 'El padrón tiene partes faltantes o superpuestas.';end if;
     n:=n+jsonb_array_length(part.rows);
   end loop;
   if n<>s.expected_rows then raise exception 'No llegaron todas las filas del padrón.';end if;
   select coalesce(jsonb_agg(r.value order by p.offset_rows,r.ordinality),'[]'::jsonb) into assembled
   from mc_private.padron_parts p cross join lateral jsonb_array_elements(p.rows) with ordinality r(value,ordinality) where p.activity=p_activity;
   update mc_private.staging set rows=assembled,ready=true,source_hash=s.pending_hash,pending_hash=null,batch_id=null,expected_rows=null,
     snapshot_revision=s.snapshot_revision+case when s.rows is distinct from assembled then 1 else 0 end,updated_at=clock_timestamp() where activity=p_activity;
   delete from mc_private.padron_parts where activity=p_activity;
   return jsonb_build_object('ok',true,'rows',n);
 end if;
 raise exception 'Acción de padrón inválida.';
end$$;
revoke all on function mc_private.worker_padron_batch(text,text,text,text,text,integer,integer,jsonb,text) from public;
grant execute on function mc_private.worker_padron_batch(text,text,text,text,text,integer,integer,jsonb,text) to anon,authenticated;
create function public.mc_worker_padron_batch(p_secret text,p_activity text,p_sheet text,p_action text,p_batch text default null,p_total integer default null,p_offset integer default null,p_rows jsonb default null,p_hash text default null)
returns jsonb language sql security invoker set search_path='' as $$select mc_private.worker_padron_batch(p_secret,p_activity,p_sheet,p_action,p_batch,p_total,p_offset,p_rows,p_hash);$$;
revoke all on function public.mc_worker_padron_batch(text,text,text,text,text,integer,integer,jsonb,text) from public;
grant execute on function public.mc_worker_padron_batch(text,text,text,text,text,integer,integer,jsonb,text) to anon,authenticated;

-- Legacy projection ACK must not overwrite staged rows even during a rolling upgrade.
create or replace function mc_private.worker_ack(p_secret text,p_activity text,p_version bigint,p_sheet text,p_staging jsonb default '[]'::jsonb)
returns jsonb language sql security definer set search_path='' as $$select mc_private.worker_projection_ack(p_secret,p_activity,p_version,p_sheet);$$;
-- Legacy input cannot be certified as complete.
create or replace function mc_private.worker_staging(p_secret text,p_activity text,p_sheet text,p_rows jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$begin
 perform mc_private.worker_auth(p_secret);
 if not exists(select 1 from mc_private.sheet_targets where activity=p_activity and sheet_id=p_sheet) then raise exception 'Destino inválido.';end if;
 insert into mc_private.staging(activity,ready) values(p_activity,false) on conflict(activity) do update set ready=false,batch_id=null;
 return jsonb_build_object('ok',false,'rows',0);
end$$;

create function mc_private.staging_snapshot(p_uid text,p_activity text) returns jsonb language plpgsql security definer set search_path='' as $$
declare s mc_private.staging%rowtype;
begin
 perform mc_private.staging_rows(p_uid,p_activity);
 select * into s from mc_private.staging where activity=p_activity;
 if not found or not s.ready or s.updated_at<clock_timestamp()-interval '15 minutes' then
   raise exception using errcode='PT409',message='El padrón todavía no tiene una lectura completa y reciente de Google Sheets.';
 end if;
 return jsonb_build_object('rows',s.rows,'revision',s.snapshot_revision::text,'updatedAt',s.updated_at);
end$$;
revoke all on function mc_private.staging_snapshot(text,text) from public,anon,authenticated;
grant execute on function mc_private.staging_snapshot(text,text) to service_role;
create function public.mc_staging_snapshot(p_uid text,p_activity text) returns jsonb language sql security invoker set search_path='' as $$select mc_private.staging_snapshot(p_uid,p_activity);$$;
revoke all on function public.mc_staging_snapshot(text,text) from public,anon,authenticated;
grant execute on function public.mc_staging_snapshot(text,text) to service_role;

-- Commit and worker serialize on the same snapshot. A changed, incomplete or expired
-- snapshot cannot authorize a roster modification even after the preview succeeded.
create function mc_private.commit_snapshot(p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare s mc_private.staging%rowtype;
begin
 if p#>>'{operation,tipo}'='PADRON_SYNC' then
   select * into s from mc_private.staging where activity=p->>'activity' for share;
   if not found or not s.ready or s.updated_at<clock_timestamp()-interval '15 minutes'
      or s.snapshot_revision::text is distinct from p->>'snapshotRevision' then
     raise exception using errcode='PT409',message='Cambió la lectura del padrón. Volvé a revisar antes de confirmar.';
   end if;
 end if;
 return mc_private.commit(p);
end$$;
revoke all on function mc_private.commit_snapshot(jsonb) from public,anon,authenticated;
grant execute on function mc_private.commit_snapshot(jsonb) to service_role;
create or replace function public.mc_commit(p jsonb) returns jsonb language sql security invoker set search_path='' as $$select mc_private.commit_snapshot(p);$$;
commit;
 or (r?'fila' and jsonb_typeof(r->'fila') is distinct from 'number')) then raise exception 'Filas inválidas.';end if;
   insert into mc_private.padron_parts(activity,offset_rows,rows) values(p_activity,p_offset,p_rows) on conflict do nothing;
   if not exists(select 1 from mc_private.padron_parts where activity=p_activity and offset_rows=p_offset and rows=p_rows) then raise exception 'Parte repetida con contenido distinto.';end if;
   return jsonb_build_object('ok',true,'rows',n);
 end if;
 if p_action='finish' then
   for part in select offset_rows,rows from mc_private.padron_parts where activity=p_activity order by offset_rows loop
     if part.offset_rows<>n then raise exception 'El padrón tiene partes faltantes o superpuestas.';end if;
     n:=n+jsonb_array_length(part.rows);
   end loop;
   if n<>s.expected_rows then raise exception 'No llegaron todas las filas del padrón.';end if;
   select coalesce(jsonb_agg(r.value order by p.offset_rows,r.ordinality),'[]'::jsonb) into assembled
   from mc_private.padron_parts p cross join lateral jsonb_array_elements(p.rows) with ordinality r(value,ordinality) where p.activity=p_activity;
   update mc_private.staging set rows=assembled,ready=true,source_hash=s.pending_hash,pending_hash=null,batch_id=null,expected_rows=null,
     snapshot_revision=s.snapshot_revision+case when s.rows is distinct from assembled then 1 else 0 end,updated_at=clock_timestamp() where activity=p_activity;
   delete from mc_private.padron_parts where activity=p_activity;
   return jsonb_build_object('ok',true,'rows',n);
 end if;
 raise exception 'Acción de padrón inválida.';
end$$;
revoke all on function mc_private.worker_padron_batch(text,text,text,text,text,integer,integer,jsonb,text) from public;
grant execute on function mc_private.worker_padron_batch(text,text,text,text,text,integer,integer,jsonb,text) to anon,authenticated;
create function public.mc_worker_padron_batch(p_secret text,p_activity text,p_sheet text,p_action text,p_batch text default null,p_total integer default null,p_offset integer default null,p_rows jsonb default null,p_hash text default null)
returns jsonb language sql security invoker set search_path='' as $$select mc_private.worker_padron_batch(p_secret,p_activity,p_sheet,p_action,p_batch,p_total,p_offset,p_rows,p_hash);$$;
revoke all on function public.mc_worker_padron_batch(text,text,text,text,text,integer,integer,jsonb,text) from public;
grant execute on function public.mc_worker_padron_batch(text,text,text,text,text,integer,integer,jsonb,text) to anon,authenticated;

-- Legacy projection ACK must not overwrite staged rows even during a rolling upgrade.
create or replace function mc_private.worker_ack(p_secret text,p_activity text,p_version bigint,p_sheet text,p_staging jsonb default '[]'::jsonb)
returns jsonb language sql security definer set search_path='' as $$select mc_private.worker_projection_ack(p_secret,p_activity,p_version,p_sheet);$$;
-- Legacy input cannot be certified as complete.
create or replace function mc_private.worker_staging(p_secret text,p_activity text,p_sheet text,p_rows jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$begin
 perform mc_private.worker_auth(p_secret);
 if not exists(select 1 from mc_private.sheet_targets where activity=p_activity and sheet_id=p_sheet) then raise exception 'Destino inválido.';end if;
 insert into mc_private.staging(activity,ready) values(p_activity,false) on conflict(activity) do update set ready=false,batch_id=null;
 return jsonb_build_object('ok',false,'rows',0);
end$$;

create function mc_private.staging_snapshot(p_uid text,p_activity text) returns jsonb language plpgsql security definer set search_path='' as $$
declare s mc_private.staging%rowtype;
begin
 perform mc_private.staging_rows(p_uid,p_activity);
 select * into s from mc_private.staging where activity=p_activity;
 if not found or not s.ready or s.updated_at<clock_timestamp()-interval '15 minutes' then
   raise exception using errcode='PT409',message='El padrón todavía no tiene una lectura completa y reciente de Google Sheets.';
 end if;
 return jsonb_build_object('rows',s.rows,'revision',s.snapshot_revision::text,'updatedAt',s.updated_at);
end$$;
revoke all on function mc_private.staging_snapshot(text,text) from public,anon,authenticated;
grant execute on function mc_private.staging_snapshot(text,text) to service_role;
create function public.mc_staging_snapshot(p_uid text,p_activity text) returns jsonb language sql security invoker set search_path='' as $$select mc_private.staging_snapshot(p_uid,p_activity);$$;
revoke all on function public.mc_staging_snapshot(text,text) from public,anon,authenticated;
grant execute on function public.mc_staging_snapshot(text,text) to service_role;

-- Commit and worker serialize on the same snapshot. A changed, incomplete or expired
-- snapshot cannot authorize a roster modification even after the preview succeeded.
create function mc_private.commit_snapshot(p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare s mc_private.staging%rowtype;
begin
 if p#>>'{operation,tipo}'='PADRON_SYNC' then
   select * into s from mc_private.staging where activity=p->>'activity' for share;
   if not found or not s.ready or s.updated_at<clock_timestamp()-interval '15 minutes'
      or s.snapshot_revision::text is distinct from p->>'snapshotRevision' then
     raise exception using errcode='PT409',message='Cambió la lectura del padrón. Volvé a revisar antes de confirmar.';
   end if;
 end if;
 return mc_private.commit(p);
end$$;
revoke all on function mc_private.commit_snapshot(jsonb) from public,anon,authenticated;
grant execute on function mc_private.commit_snapshot(jsonb) to service_role;
create or replace function public.mc_commit(p jsonb) returns jsonb language sql security invoker set search_path='' as $$select mc_private.commit_snapshot(p);$$;
commit;
