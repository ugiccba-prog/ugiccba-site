-- 032 · Pestaña Equipos habilitada por actividad.
--
-- Hasta ahora el puente preparaba Equipos sólo para Colonia, con el nombre fijo en
-- el código de Apps Script. Con esta migración la habilitación es un dato de la base:
--   update mc_private.activities set equipos_habilitado=true where name='<actividad>';
-- y no hace falta volver a publicar el puente para sumar un deporte.
--
-- Compatibilidad:
--  * El puente actual (Colonia fijo) sigue llamando a mc_worker_grupos y no cambia.
--  * El puente nuevo llama a mc_worker_grupos_config. Si la base todavía no tiene 032,
--    vuelve a la regla anterior (sólo Colonia). Se puede publicar en cualquier orden.
--  * Una actividad deshabilitada no recibe filas de Equipos y la revisión del padrón no
--    las usa, aunque hubieran quedado de una habilitación anterior.
-- Requiere 031.
begin;
alter table mc_private.activities add column equipos_habilitado boolean not null default false;
update mc_private.activities set equipos_habilitado=true where name='Colonia';

-- Catálogo para el puente con el estado de habilitación de la actividad.
create function mc_private.worker_grupos_config(p_secret text,p_activity text,p_sheet text) returns jsonb language plpgsql security definer set search_path='' as $$
declare habilitado boolean;
begin
 perform mc_private.worker_auth(p_secret);
 if not exists(select 1 from mc_private.sheet_targets where activity=p_activity and sheet_id=p_sheet) then raise exception 'Destino de equipos inválido.';end if;
 select equipos_habilitado into habilitado from mc_private.activities where name=p_activity;
 return jsonb_build_object('habilitado',coalesce(habilitado,false),'grupos',case when coalesce(habilitado,false) then mc_private.grupos_catalogo(p_activity) else '[]'::jsonb end);
end$$;
revoke all on function mc_private.worker_grupos_config(text,text,text) from public;
grant execute on function mc_private.worker_grupos_config(text,text,text) to anon,authenticated;
create function public.mc_worker_grupos_config(p_secret text,p_activity text,p_sheet text) returns jsonb language sql security invoker set search_path='' as $$select mc_private.worker_grupos_config(p_secret,p_activity,p_sheet);$$;
revoke all on function public.mc_worker_grupos_config(text,text,text) from public;
grant execute on function public.mc_worker_grupos_config(text,text,text) to anon,authenticated;

-- Equipos sólo se recibe de actividades habilitadas.
alter function mc_private.worker_equipos(text,text,text,jsonb) rename to worker_equipos_before_habilitar;
revoke all on function mc_private.worker_equipos_before_habilitar(text,text,text,jsonb) from public,anon,authenticated;
create function mc_private.worker_equipos(p_secret text,p_activity text,p_sheet text,p_rows jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 perform mc_private.worker_auth(p_secret);
 if not exists(select 1 from mc_private.activities where name=p_activity and equipos_habilitado) then
  raise exception using errcode='PT409',message='La pestaña Equipos no está habilitada para esta actividad.';
 end if;
 return mc_private.worker_equipos_before_habilitar(p_secret,p_activity,p_sheet,p_rows);
end$$;
revoke all on function mc_private.worker_equipos(text,text,text,jsonb) from public;
grant execute on function mc_private.worker_equipos(text,text,text,jsonb) to anon,authenticated;

-- La revisión del padrón sólo usa Equipos en actividades habilitadas.
create or replace function mc_private.staging_snapshot(p_uid text,p_activity text) returns jsonb language plpgsql security definer set search_path='' as $$
declare s mc_private.staging%rowtype;habilitado boolean;
begin
 perform mc_private.staging_rows(p_uid,p_activity);
 select * into s from mc_private.staging where activity=p_activity;
 if not found or not s.ready or s.updated_at<clock_timestamp()-interval '15 minutes' then
   raise exception using errcode='PT409',message='El padrón todavía no tiene una lectura completa y reciente de Google Sheets.';
 end if;
 select equipos_habilitado into habilitado from mc_private.activities where name=p_activity;
 return jsonb_build_object('rows',s.rows,'equipos',case when coalesce(habilitado,false) then s.equipos end,'revision',s.snapshot_revision::text,'updatedAt',s.updated_at);
end$$;

-- Respaldos: cada actividad guarda si tiene Equipos habilitado y la restauración lo
-- recupera. Un respaldo anterior a 032 restaura con la regla anterior (sólo Colonia).
alter function mc_private.backup(text) rename to backup_before_habilitar;
revoke all on function mc_private.backup_before_habilitar(text) from public,anon,authenticated;
create function mc_private.backup(p_secret text) returns jsonb language plpgsql security definer set search_path='' as $$
declare b jsonb;i integer;activity_name text;begin
 b:=mc_private.backup_before_habilitar(p_secret);
 for i in 1..jsonb_array_length(b->'units')-1 loop
  activity_name:=b#>>array['units',i::text,'unit'];
  b:=jsonb_set(b,array['units',i::text,'data','institutional'],coalesce(b#>array['units',i::text,'data','institutional'],'{}'::jsonb)||jsonb_build_object(
   'equiposHabilitado',coalesce((select equipos_habilitado from mc_private.activities where name=activity_name),false)),true);
 end loop;
 return b;
end$$;
revoke all on function mc_private.backup(text) from public;
grant execute on function mc_private.backup(text) to anon,authenticated;
create or replace function public.mc_backup(p_secret text) returns jsonb language sql security invoker set search_path='' as $$select mc_private.backup(p_secret);$$;
alter function mc_private.import_unit(text,text) rename to import_unit_before_habilitar;
revoke all on function mc_private.import_unit_before_habilitar(text,text) from public,anon,authenticated,service_role;
create function mc_private.import_unit(p_unit text,p_checksum text) returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;j jsonb;begin
 result:=mc_private.import_unit_before_habilitar(p_unit,p_checksum);
 if p_unit<>'global' then
  select string_agg(body,'' order by part)::jsonb into j from mc_private.import_parts where unit=p_unit;
  update mc_private.activities set equipos_habilitado=case when jsonb_typeof(j#>'{institutional,equiposHabilitado}')='boolean'
   then (j#>>'{institutional,equiposHabilitado}')::boolean else name='Colonia' end where name=p_unit;
 end if;
 return result;
end$$;
revoke all on function mc_private.import_unit(text,text) from public,anon,authenticated;
grant execute on function mc_private.import_unit(text,text) to service_role;
create or replace function public.mc_import_unit(p_unit text,p_checksum text) returns jsonb language sql security invoker set search_path='' as $$select mc_private.import_unit(p_unit,p_checksum);$$;
commit;
