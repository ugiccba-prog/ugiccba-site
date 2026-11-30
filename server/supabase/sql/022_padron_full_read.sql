-- Padrón: aceptar una lectura íntegra sin tope por cantidad de personas.
-- Límite de transporte explícito por bytes; jamás aceptar un recorte silencioso.
-- La confirmación de proyección no escribe ni borra el staging editable.
-- Desplegar coordinadamente con ambos puentes y la Edge Function; no ejecutar en producción sin pruebas.
begin;
create or replace function mc_private.worker_staging(p_secret text,p_activity text,p_sheet text,p_rows jsonb) returns jsonb language plpgsql security definer set search_path='' as $$begin
 perform mc_private.worker_auth(p_secret);
 if not exists(select 1 from mc_private.sheet_targets where activity=p_activity and sheet_id=p_sheet) or jsonb_typeof(p_rows) is distinct from 'array' or octet_length(p_rows::text)>2000000 then raise exception 'Carga o destino inválido.';end if;
 if exists(select 1 from jsonb_array_elements(p_rows)r where jsonb_typeof(r) is distinct from 'object'
   or exists(select 1 from jsonb_each(r) f where f.key not in('fila','categoria','equipo','jugador','apellido','nombre','dni'))
   or length(coalesce(r->>'categoria',''))>160 or length(coalesce(r->>'equipo',''))>160 or length(coalesce(r->>'jugador',''))>160
   or length(coalesce(r->>'apellido',''))>160 or length(coalesce(r->>'nombre',''))>160 or length(coalesce(r->>'dni',''))>20
   or (r ? 'fila' and jsonb_typeof(r->'fila') is distinct from 'number')) then raise exception 'Filas de nombres inválidas.';end if;
 insert into mc_private.staging(activity,rows,updated_at) values(p_activity,p_rows,now()) on conflict(activity)do update set rows=excluded.rows,updated_at=excluded.updated_at;
 return jsonb_build_object('ok',true,'rows',jsonb_array_length(p_rows));
end$$;
revoke all on function mc_private.worker_staging(text,text,text,jsonb) from public;grant execute on function mc_private.worker_staging(text,text,text,jsonb) to anon,authenticated;
create or replace function mc_private.worker_projection_ack(p_secret text,p_activity text,p_version bigint,p_sheet text) returns jsonb language plpgsql security definer set search_path='' as $$
#variable_conflict use_variable
declare previous text;begin
 perform mc_private.worker_auth(p_secret);
 if p_sheet !~ '^[a-zA-Z0-9_-]{20,150}$' or p_version<0 then raise exception 'Destino o carga de nombres inválidos.';end if;
 perform 1 from mc_private.activities where name=p_activity for update;
 select sheet_id into previous from mc_private.sheet_targets where activity=p_activity;
 if previous is not null and previous<>p_sheet then raise exception 'No se cambia un destino existente automáticamente.';end if;
 if not exists(select 1 from mc_private.outbox where activity=p_activity and version>=p_version) then raise exception 'No existe ese trabajo pendiente.';end if;
 insert into mc_private.sheet_targets values(p_activity,p_sheet) on conflict do nothing;

 update mc_private.activities set projected_version=greatest(projected_version,p_version) where name=p_activity;
 delete from mc_private.outbox where activity=p_activity and version=p_version;
 return jsonb_build_object('verified',true,'version',p_version,'activity',p_activity);
end$$;
revoke all on function mc_private.worker_projection_ack(text,text,bigint,text) from public;
grant execute on function mc_private.worker_projection_ack(text,text,bigint,text) to anon,authenticated;
create function public.mc_worker_projection_ack(p_secret text,p_activity text,p_version bigint,p_sheet text) returns jsonb language sql security invoker set search_path='' as $$select mc_private.worker_projection_ack(p_secret,p_activity,p_version,p_sheet);$$;
revoke all on function public.mc_worker_projection_ack(text,text,bigint,text) from public;
grant execute on function public.mc_worker_projection_ack(text,text,bigint,text) to anon,authenticated;
commit;
