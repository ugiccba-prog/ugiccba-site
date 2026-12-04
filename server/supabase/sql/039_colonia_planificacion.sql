-- Planificación de Colonia. La lista es independiente de la entrada oficial CargaPadron.
begin;
create table mc_private.colonia_planes(
  sheet_id text primary key,
  planes jsonb not null,
  updated_at timestamptz not null default clock_timestamp()
);
alter table mc_private.colonia_planes enable row level security;
revoke all on mc_private.colonia_planes from public,anon,authenticated;

create function mc_private.worker_colonia_planes(p_secret text,p_sheet text,p_planes jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
  perform mc_private.worker_auth(p_secret);
  perform 1 from mc_private.sheet_targets where activity='Colonia' and sheet_id=p_sheet and state='active' for share;
  if not found then raise exception 'Destino de Colonia no disponible'; end if;
  if jsonb_typeof(p_planes) is distinct from 'array' or jsonb_array_length(p_planes)>24 then
    raise exception 'Planificación inválida';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_planes) e where
      coalesce(e->>'mes','') !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' or
      coalesce(e->>'gid','') !~ '^[0-9]{1,10}$' or
      case when jsonb_typeof(e->'filas')='array' then jsonb_array_length(e->'filas')>1000 else true end
  ) then raise exception 'Planificación inválida'; end if;
  if exists (
    select 1 from jsonb_array_elements(p_planes) e cross join lateral jsonb_array_elements(e->'filas') f
    where case when jsonb_typeof(f)='array' then jsonb_array_length(f)<>3 or
      exists(select 1 from jsonb_array_elements(f) v where jsonb_typeof(v)<>'string' or length(v#>>'{}')>240)
      else true end
  ) then raise exception 'Fila de planificación inválida'; end if;
  insert into mc_private.colonia_planes(sheet_id,planes)
  select p_sheet,coalesce(jsonb_agg(jsonb_build_object('mes',e->'mes','gid',e->'gid','filas',e->'filas') order by e->>'mes'),'[]'::jsonb)
    from jsonb_array_elements(p_planes) e
  on conflict(sheet_id) do update set planes=excluded.planes,updated_at=clock_timestamp();
  return jsonb_build_object('ok',true);
end$$;
revoke all on function mc_private.worker_colonia_planes(text,text,jsonb) from public;
grant execute on function mc_private.worker_colonia_planes(text,text,jsonb) to anon,authenticated;
create function public.mc_worker_colonia_planes(p_secret text,p_sheet text,p_planes jsonb) returns jsonb
language sql security invoker set search_path='' as $$select mc_private.worker_colonia_planes(p_secret,p_sheet,p_planes)$$;
revoke all on function public.mc_worker_colonia_planes(text,text,jsonb) from public;
grant execute on function public.mc_worker_colonia_planes(text,text,jsonb) to anon,authenticated;

create function mc_private.colonia_planes(p_uid text) returns jsonb language plpgsql security definer set search_path='' as $$
declare v_sheet text; v_planes jsonb; v_time timestamptz;
begin
  v_sheet:=mc_private.sheet_link(p_uid,'Colonia')->>'sheetId';
  select c.planes,c.updated_at into v_planes,v_time
    from mc_private.sheet_targets t join mc_private.colonia_planes c on c.sheet_id=t.sheet_id
    where t.activity='Colonia' and t.sheet_id=v_sheet and t.state='active';
  return jsonb_build_object('sheetId',v_sheet,'planes',coalesce(v_planes,'[]'::jsonb),'updatedAt',v_time);
end$$;
revoke all on function mc_private.colonia_planes(text) from public,anon,authenticated;
grant execute on function mc_private.colonia_planes(text) to service_role;
create function public.mc_colonia_planes(p_uid text) returns jsonb
language sql security invoker set search_path='' as $$select mc_private.colonia_planes(p_uid)$$;
revoke all on function public.mc_colonia_planes(text) from public,anon,authenticated;
grant execute on function public.mc_colonia_planes(text) to service_role;
commit;
