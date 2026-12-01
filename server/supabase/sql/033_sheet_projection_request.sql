begin;
-- Solicitud de Dirección. Reusa la cola de vistas sin cambiar el padrón ni el destino.
create function mc_private.request_sheet_projection(p_uid text,p_activity text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_version bigint; v_sheet text;
begin
  if not exists(select 1 from mc_private.settings s join mc_private.users u on u.uid=s.owner_uid
    where s.id and s.owner_uid=p_uid and s.mode='ready' and s.areas ? p_activity
      and u.record->>'status'='activo' and u.record->>'rol'='Dirección UGI'
      and (u.record->>'expiresAt' is null or (u.record->>'expiresAt')::timestamptz>now())) then
    raise exception using errcode='42501',message='Solo Dirección UGI puede solicitar esta planilla.';
  end if;
  select version into v_version from mc_private.activities where name=p_activity and enabled for update;
  if not found then raise exception 'La actividad no está habilitada.';end if;
  if exists(select 1 from mc_private.reset_jobs where status='pending' and (activity is null or activity=p_activity)) then
    raise exception using errcode='PT409',message='Hay un borrado en curso para esta actividad.';
  end if;
  select sheet_id into v_sheet from mc_private.sheet_targets where activity=p_activity;
  insert into mc_private.outbox(activity,version) values(p_activity,v_version)
  on conflict(activity) do update set version=greatest(mc_private.outbox.version,excluded.version);
  return jsonb_build_object('queued',true,'creating',v_sheet is null);
end$$;
revoke all on function mc_private.request_sheet_projection(text,text) from public,anon,authenticated;
grant execute on function mc_private.request_sheet_projection(text,text) to service_role;
create function public.mc_request_sheet_projection(p_uid text,p_activity text)
returns jsonb language sql security invoker set search_path='' as $$
  select mc_private.request_sheet_projection(p_uid,p_activity);
$$;
revoke all on function public.mc_request_sheet_projection(text,text) from public,anon,authenticated;
grant execute on function public.mc_request_sheet_projection(text,text) to service_role;
commit;
