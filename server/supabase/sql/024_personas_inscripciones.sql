-- Identidad institucional estable e inscripción independiente por actividad y temporada.
-- Los registros anteriores siguen siendo la proyección compatible del portal.
begin;
create table mc_private.personas(
 id text primary key, apellido text not null default '', nombre text not null default '',
 jugador text not null, name_key text not null, created_at timestamptz not null default now(),
 updated_at timestamptz not null default now());
create index personas_name_key_idx on mc_private.personas(name_key);
create table mc_private.inscripciones(
 id uuid primary key default gen_random_uuid(),
 person_id text not null references mc_private.personas(id),
 activity text not null references mc_private.activities(name), temporada integer not null,
 categoria text not null, equipo text not null, sheet_row_id text,
 jugador text not null, activo boolean not null default true,
 alta_at timestamptz not null default now(), baja_at timestamptz,
 updated_at timestamptz not null default now(), unique(activity,temporada,person_id));
create unique index inscripciones_fila_unique on mc_private.inscripciones(activity,temporada,sheet_row_id) where sheet_row_id is not null;
create table mc_private.movimientos_padron(
 id uuid primary key default gen_random_uuid(), inscription_id uuid not null references mc_private.inscripciones(id),
 actor_uid text not null, operation_id text not null, tipo text not null, antes jsonb, despues jsonb,
 created_at timestamptz not null default now());
create table mc_private.personas_revision(id boolean primary key default true check(id),revision bigint not null default 0);
insert into mc_private.personas_revision default values;
alter table mc_private.personas enable row level security;
alter table mc_private.inscripciones enable row level security;
alter table mc_private.movimientos_padron enable row level security;
alter table mc_private.personas_revision enable row level security;
revoke all on mc_private.personas,mc_private.inscripciones,mc_private.movimientos_padron,mc_private.personas_revision from public,anon,authenticated;

create function mc_private.person_name_key(v text) returns text language sql immutable set search_path='' as $$
 select coalesce(string_agg(token,' ' order by token collate "C"),'')
 from regexp_split_to_table(regexp_replace(regexp_replace(lower(normalize(coalesce(v,''),NFD)),'[̀-ͯ]','','g'),'[^[:alnum:]]+',' ','g'),' ') token
 where token<>'';
$$;
revoke all on function mc_private.person_name_key(text) from public,anon,authenticated;
create function mc_private.reconcile_inscriptions(p_activity text,p_actor text,p_operation text) returns void language plpgsql security definer set search_path='' as $$
declare season integer; item jsonb; prior mc_private.inscripciones%rowtype; current_row mc_private.inscripciones%rowtype; roster jsonb;
 changed boolean:=false; person_changed boolean:=false; person_label text; new_active boolean;
begin
 select epoch into strict season from mc_private.activities where name=p_activity;
 select coalesce(jsonb_agg(r.value order by d.key,r.ordinality),'[]'::jsonb) into roster
 from mc_private.records d cross join lateral jsonb_array_elements(d.data->'rows') with ordinality r(value,ordinality)
 where d.activity=p_activity and d.kind='padron';
 if exists(select 1 from jsonb_array_elements(roster) r group by r->>'id' having count(*)>1) then
   raise exception using errcode='PT409',message='Una persona tiene dos inscripciones en la misma actividad. Dirección debe revisar.';
 end if;
 for item in select value from jsonb_array_elements(roster) loop
   person_label:=item->>'jugador';new_active:=coalesce((item->>'activo')::boolean,true);
   insert into mc_private.personas(id,apellido,nombre,jugador,name_key)
   values(item->>'id',coalesce(item->>'apellido',''),coalesce(item->>'nombre',''),person_label,mc_private.person_name_key(person_label))
   on conflict(id) do nothing;
   if found then changed:=true; end if;
   select * into prior from mc_private.inscripciones where activity=p_activity and temporada=season and person_id=item->>'id';
   if prior.id is not null and prior.jugador is distinct from person_label then
      update mc_private.personas set jugador=person_label,name_key=mc_private.person_name_key(person_label),
       apellido=coalesce(item->>'apellido',apellido),nombre=coalesce(item->>'nombre',nombre),updated_at=now()
       where id=item->>'id';
      if found then changed:=true;end if;
   end if;
   insert into mc_private.inscripciones(person_id,activity,temporada,categoria,equipo,sheet_row_id,jugador,activo,baja_at)
   values(item->>'id',p_activity,season,item->>'categoria',item->>'equipo',nullif(item->>'sheetRowId',''),person_label,new_active,case when new_active then null else now() end)
   on conflict(activity,temporada,person_id) do update set categoria=excluded.categoria,equipo=excluded.equipo,sheet_row_id=excluded.sheet_row_id,jugador=excluded.jugador,
    activo=excluded.activo,baja_at=case when excluded.activo then null when mc_private.inscripciones.activo then now() else mc_private.inscripciones.baja_at end,updated_at=now()
   where (mc_private.inscripciones.categoria,mc_private.inscripciones.equipo,mc_private.inscripciones.sheet_row_id,mc_private.inscripciones.jugador,mc_private.inscripciones.activo)
    is distinct from (excluded.categoria,excluded.equipo,excluded.sheet_row_id,excluded.jugador,excluded.activo)
   returning * into current_row;
   if found then
     changed:=true;
     insert into mc_private.movimientos_padron(inscription_id,actor_uid,operation_id,tipo,antes,despues)
     values(current_row.id,p_actor,p_operation,case when prior.id is null then 'ALTA' when prior.activo and not current_row.activo then 'BAJA' when not prior.activo and current_row.activo then 'REINCORPORACION' when (prior.categoria,prior.equipo) is distinct from (current_row.categoria,current_row.equipo) then 'MOVIMIENTO' else 'CORRECCION' end,case when prior.id is null then null else to_jsonb(prior) end,to_jsonb(current_row));
   end if;
 end loop;
 for prior in select * from mc_private.inscripciones i where i.activity=p_activity and i.activo and (i.temporada<>season or not exists(select 1 from jsonb_array_elements(roster) r where r->>'id'=i.person_id)) loop
   update mc_private.inscripciones set activo=false,baja_at=now(),updated_at=now() where id=prior.id returning * into current_row;
   insert into mc_private.movimientos_padron(inscription_id,actor_uid,operation_id,tipo,antes,despues)
   values(prior.id,p_actor,p_operation,case when prior.temporada<>season then 'CIERRE_TEMPORADA' else 'BAJA' end,to_jsonb(prior),to_jsonb(current_row));
   changed:=true;
 end loop;
 if changed then update mc_private.personas_revision set revision=revision+1 where id;end if;
end$$;
revoke all on function mc_private.reconcile_inscriptions(text,text,text) from public,anon,authenticated;

-- Initialize without deleting any existing data. Synthetic/legacy duplicates stop migration
-- rather than silently choosing an identity.
do $$declare a record;begin
 for a in select name from mc_private.activities order by name loop
  perform mc_private.reconcile_inscriptions(a.name,'migration','024');
 end loop;
end$$;

create function mc_private.people_candidates(p_uid text,p_activity text,p_keys jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare u jsonb; result jsonb; rev bigint;begin
 select record into u from mc_private.users where uid=p_uid;
 if u is null or u->>'status'<>'activo' or u->>'rol' not in('Dirección UGI','Coordinación')
  or (u->>'expiresAt' is not null and (u->>'expiresAt')::timestamptz<=now())
  or (u->>'rol'<>'Dirección UGI' and not(coalesce(u->'areas','[]'::jsonb)?p_activity)) then
    raise exception using errcode='42501',message='No tenés acceso a las identidades.';
 end if;
 if jsonb_typeof(p_keys) is distinct from 'array' then raise exception 'Claves inválidas.';end if;
 select revision into rev from mc_private.personas_revision where id;
 select coalesce(jsonb_agg(distinct case when u->>'rol'='Dirección UGI'
  then jsonb_build_object('key',p.name_key,'id',p.id,'jugador',p.jugador,'external',true)
  else jsonb_build_object('key',p.name_key,'external',true) end),'[]'::jsonb)
 into result from mc_private.personas p where p.name_key in(select jsonb_array_elements_text(p_keys))
 and not exists(select 1 from mc_private.inscripciones i join mc_private.activities a on a.name=i.activity and a.epoch=i.temporada where i.person_id=p.id and i.activity=p_activity);
 return jsonb_build_object('revision',rev::text,'candidates',result);
end$$;
revoke all on function mc_private.people_candidates(text,text,jsonb) from public,anon,authenticated;
grant execute on function mc_private.people_candidates(text,text,jsonb) to service_role;
create function public.mc_people_candidates(p_uid text,p_activity text,p_keys jsonb) returns jsonb language sql security invoker set search_path='' as $$select mc_private.people_candidates(p_uid,p_activity,p_keys);$$;
revoke all on function public.mc_people_candidates(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.mc_people_candidates(text,text,jsonb) to service_role;

-- Serialize institutional identity writes. Validate registry revision and staged data in
-- the same transaction as the existing records/receipt/audit/outbox commit.
create or replace function mc_private.commit_snapshot(p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare s mc_private.staging%rowtype; result jsonb; kind text:=p#>>'{operation,tipo}'; rev bigint;
begin
 if kind in('PADRON_SYNC','ALTA_PADRON','ALTA_PADRON_LOTE','BAJA_PADRON','LEGAJO','RESET_DATOS') then
  perform pg_advisory_xact_lock(3602027);
 end if;
 if kind='PADRON_SYNC' then
   select * into s from mc_private.staging where activity=p->>'activity' for share;
   if not found or not s.ready or s.updated_at<clock_timestamp()-interval '15 minutes'
      or s.snapshot_revision::text is distinct from p->>'snapshotRevision' then
     raise exception using errcode='PT409',message='Cambió la lectura del padrón. Volvé a revisar antes de confirmar.';
   end if;
   select revision into rev from mc_private.personas_revision where id;
   if rev::text is distinct from p->>'registryRevision' then
     raise exception using errcode='PT409',message='Cambió el registro institucional. Volvé a revisar las identidades.';
   end if;
 end if;
 result:=mc_private.commit(p);
 if coalesce((result->>'retry')::boolean,false) then return result;end if;
 if kind in('PADRON_SYNC','ALTA_PADRON','ALTA_PADRON_LOTE','BAJA_PADRON','LEGAJO','RESET_DATOS') then
  perform mc_private.reconcile_inscriptions(p->>'activity',p->>'uid',p#>>'{operation,requestId}');
 end if;
 return result;
end$$;
commit;
