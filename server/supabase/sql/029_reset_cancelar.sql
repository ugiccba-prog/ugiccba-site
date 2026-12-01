-- Cancelar un borrado de prueba pendiente (solo la cuenta propietaria).
-- Un trabajo pendiente bloquea la escritura de las actividades alcanzadas; si el puente
-- se traba (planilla con cambios, respaldo que no verifica), la cuenta propietaria lo cancela.
-- No borra nada de la base: las planillas que el puente ya vació quedan vacías y su
-- respaldo queda en la carpeta privada de Drive del propietario.
begin;
alter table mc_private.reset_jobs drop constraint if exists reset_jobs_status_check;
alter table mc_private.reset_jobs add constraint reset_jobs_status_check check(status in('pending','complete','cancelled'));

create function mc_private.reset_cancel(p_uid text) returns jsonb language plpgsql security definer set search_path='' as $$
declare j mc_private.reset_jobs%rowtype;begin
 perform mc_private.reset_assert_owner(p_uid);
 perform pg_advisory_xact_lock(3602027);
 select * into j from mc_private.reset_jobs where status='pending' for update;
 if not found then raise exception using errcode='PT409',message='No hay ningún borrado pendiente para cancelar.';end if;
 update mc_private.reset_jobs set status='cancelled',finished_at=now(),result=jsonb_build_object('canceladoPor',p_uid) where id=j.id;
 return mc_private.reset_status(p_uid);
end$$;
revoke all on function mc_private.reset_cancel(text) from public,anon,authenticated;
grant execute on function mc_private.reset_cancel(text) to service_role;
create function public.mc_reset_cancel(p_uid text) returns jsonb language sql security invoker set search_path='' as $$select mc_private.reset_cancel(p_uid);$$;
revoke all on function public.mc_reset_cancel(text) from public,anon,authenticated;
grant execute on function public.mc_reset_cancel(text) to service_role;
commit;
