-- CargaPadron con 6 columnas (Apellido, Nombre, DNI, Equipo/Grupo, Tira/Subgrupo, Estado).
-- Antes cada fila debía traer categoria, equipo y jugador no vacíos: el formato nuevo manda
-- apellido y nombre por separado y una fila incompleta rechazaba todo el lote.
-- Ahora se aceptan filas incompletas (Muni360 las muestra como error en la revisión) con topes de largo.
begin;
create or replace function mc_private.worker_staging(p_secret text,p_activity text,p_sheet text,p_rows jsonb) returns jsonb language plpgsql security definer set search_path='' as $$begin
 perform mc_private.worker_auth(p_secret);
 if not exists(select 1 from mc_private.sheet_targets where activity=p_activity and sheet_id=p_sheet) or jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows)>500 then raise exception 'Carga o destino inválido.';end if;
 if exists(select 1 from jsonb_array_elements(p_rows)r where jsonb_typeof(r) is distinct from 'object'
   or exists(select 1 from jsonb_each(r) f where f.key not in('fila','categoria','equipo','jugador','apellido','nombre','dni'))
   or length(coalesce(r->>'categoria',''))>160 or length(coalesce(r->>'equipo',''))>160 or length(coalesce(r->>'jugador',''))>160
   or length(coalesce(r->>'apellido',''))>160 or length(coalesce(r->>'nombre',''))>160 or length(coalesce(r->>'dni',''))>20
   or (r ? 'fila' and jsonb_typeof(r->'fila') is distinct from 'number')) then raise exception 'Filas de nombres inválidas.';end if;
 insert into mc_private.staging(activity,rows,updated_at) values(p_activity,p_rows,now()) on conflict(activity)do update set rows=excluded.rows,updated_at=excluded.updated_at;
 return jsonb_build_object('ok',true,'rows',jsonb_array_length(p_rows));
end$$;
revoke all on function mc_private.worker_staging(text,text,text,jsonb) from public;grant execute on function mc_private.worker_staging(text,text,text,jsonb) to anon,authenticated;
commit;
