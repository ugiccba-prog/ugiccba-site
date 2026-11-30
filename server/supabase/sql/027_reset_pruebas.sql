-- Borrado total de datos de prueba (solo la cuenta propietaria).
-- Elimina personas, padrones, asistencias, evaluaciones, fichas, sesiones, historiales,
-- identidades (huellas de DNI) y la copia leída de CargaPadron. No toca usuarios, permisos,
-- asignaciones de equipos, gestos, cuestionarios ni la configuración de cada actividad.
-- Pensado para la etapa de pruebas: no se puede deshacer (el respaldo diario de Drive queda).
begin;
create table if not exists mc_private.resets(
 id uuid primary key default gen_random_uuid(), fecha timestamptz not null default now(),
 uid text not null, alcance text not null, conteos jsonb not null);
alter table mc_private.resets enable row level security;
revoke all on mc_private.resets from public,anon,authenticated;

create or replace function mc_private.reset_pruebas(p_uid text,p_confirm text,p_activity text default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare c mc_private.settings%rowtype; a record; n bigint; counts jsonb:='{}'::jsonb; total jsonb:='{}'::jsonb; newver bigint;
 keep_ids text[];
begin
 select * into strict c from mc_private.settings where id;
 if p_uid is distinct from c.owner_uid then raise exception using errcode='42501',message='Solo la cuenta propietaria puede borrar los datos de prueba.';end if;
 if p_confirm is distinct from 'BORRAR TODO' then raise exception using errcode='22023',message='Escribí BORRAR TODO para confirmar.';end if;
 if p_activity is not null and not exists(select 1 from mc_private.activities where name=p_activity) then raise exception using errcode='22023',message='Actividad inexistente.';end if;
 perform pg_advisory_xact_lock(3602027);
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
  update mc_private.activities set version=version+1 where name=a.name returning version into newver;
  insert into mc_private.outbox values(a.name,newver,now()) on conflict(activity)do update set version=excluded.version,updated_at=excluded.updated_at;
  total:=total||jsonb_build_object(a.name,counts);
 end loop;
 -- Identidades: quedan solo las que todavía aparecen en algún padrón no borrado.
 select coalesce(array_agg(distinct r->>'id'),'{}') into keep_ids from mc_private.records d cross join lateral jsonb_array_elements(d.data->'rows') r where d.kind='padron';
 delete from mc_private.personas p where not exists(select 1 from mc_private.inscripciones i where i.person_id=p.id) and not (p.id=any(keep_ids));get diagnostics n=row_count;total:=total||jsonb_build_object('personas',n);
 delete from mc_private.identities where not (id=any(keep_ids));get diagnostics n=row_count;total:=total||jsonb_build_object('dni',n);
 update mc_private.personas_revision set revision=revision+1 where id;
 insert into mc_private.resets(uid,alcance,conteos) values(p_uid,coalesce(p_activity,'Todas las actividades'),total);
 return jsonb_build_object('ok',true,'alcance',coalesce(p_activity,'Todas las actividades'),'conteos',total);
end$$;
revoke all on function mc_private.reset_pruebas(text,text,text) from public,anon,authenticated;
grant execute on function mc_private.reset_pruebas(text,text,text) to service_role;
create or replace function public.mc_reset_pruebas(p_uid text,p_confirm text,p_activity text default null) returns jsonb language sql security invoker set search_path='' as $$select mc_private.reset_pruebas(p_uid,p_confirm,p_activity);$$;
revoke all on function public.mc_reset_pruebas(text,text,text) from public,anon,authenticated;
grant execute on function public.mc_reset_pruebas(text,text,text) to service_role;
commit;
