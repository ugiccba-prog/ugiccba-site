-- Two-phase cancellation. A request is NOT an acknowledgement that Sheets stopped.
begin;
alter table mc_private.reset_jobs add column cancel_requested_at timestamptz, add column clearing_activity text;
-- During rolling deployment the old bridge must not certify readiness for a new reset.
update mc_private.reset_control set private_backup_checked_at=null where id;
create or replace function mc_private.reset_status(p_uid text) returns jsonb language plpgsql security definer set search_path='' as $$
declare j mc_private.reset_jobs%rowtype;begin
 perform mc_private.reset_assert_owner(p_uid);
 select * into j from mc_private.reset_jobs order by created_at desc limit 1;
 return jsonb_build_object('enabled',(select enabled from mc_private.reset_control where id),'backupReady',coalesce((select private_backup_checked_at>now()-interval '15 minutes' from mc_private.reset_control where id),false),'cancelRequested',j.cancel_requested_at is not null,'clearing',j.clearing_activity,'jobId',j.id,'status',j.status,'alcance',coalesce(j.activity,'Todas las actividades'),'total',jsonb_array_length(j.targets),'cleared',(select count(*) from jsonb_object_keys(j.cleared)),'backup',j.db_backup is not null,'errorAt',j.last_error_at,'projectionPending',(select count(*) from mc_private.outbox o where j.id is not null and (j.activity is null or o.activity=j.activity)),'conteos',j.result->'conteos');
end$$;

create or replace function mc_private.reset_cancel(p_uid text) returns jsonb language plpgsql security definer set search_path='' as $$
declare j mc_private.reset_jobs%rowtype;begin
 perform mc_private.reset_assert_owner(p_uid);
 perform pg_advisory_xact_lock(3602027);
 select * into j from mc_private.reset_jobs where status='pending' for update;
 if not found then raise exception using errcode='PT409',message='No hay ningún borrado pendiente para cancelar.';end if;
 update mc_private.reset_jobs set cancel_requested_at=coalesce(cancel_requested_at,now()) where id=j.id;
 return mc_private.reset_status(p_uid);
end$$;
alter function mc_private.reset_worker(text,text,uuid,text,jsonb) rename to reset_worker_before_cancel;
revoke all on function mc_private.reset_worker_before_cancel(text,text,uuid,text,jsonb) from public,anon,authenticated,service_role;
create function mc_private.reset_worker(p_secret text,p_action text,p_job uuid default null,p_activity text default null,p_report jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare j mc_private.reset_jobs%rowtype; r jsonb;
begin
 perform mc_private.source_auth(p_secret);
 if p_action='preflight' then
  if p_report->>'protocol' is distinct from '2' then
   update mc_private.reset_control set private_backup_checked_at=null where id;
   return jsonb_build_object('ok',false);
  end if;
  return mc_private.reset_worker_before_cancel(p_secret,p_action,p_job,p_activity,p_report);
 end if;
 if p_action='list' then
  select * into j from mc_private.reset_jobs where status='pending';
  if not found then return jsonb_build_object('pending',false);end if;
  return jsonb_build_object('pending',true,'id',j.id,'targets',j.targets,'backup',j.db_backup,'sheetBackups',j.sheet_backups,'cleared',j.cleared,'cancelRequested',j.cancel_requested_at is not null,'clearing',j.clearing_activity);
 end if;
 perform pg_advisory_xact_lock(3602027);
 select * into j from mc_private.reset_jobs where id=p_job and status='pending' for update;
 if not found then raise exception using errcode='PT409',message='El borrado ya no está pendiente.';end if;
 if p_action='cancel_ack' then
  if j.cancel_requested_at is null or j.clearing_activity is not null then raise exception using errcode='PT409',message='La cancelación espera la confirmación del vaciado en curso.';end if;
  -- Force a fresh source read after cancellation; previous previews cannot be applied.
  delete from mc_private.padron_parts where j.activity is null or activity=j.activity;
  update mc_private.staging set ready=false,batch_id=null,expected_rows=null,source_hash=null,pending_hash=null,snapshot_revision=snapshot_revision+1,updated_at=now() where j.activity is null or activity=j.activity;
  update mc_private.reset_jobs set status='cancelled',finished_at=now(),result=jsonb_build_object('canceladoPor',j.uid) where id=j.id;
  return jsonb_build_object('ok',true);
 end if;
 if j.cancel_requested_at is not null and p_action not in('sheet_cleared','failed') then
  raise exception using errcode='PT409',message='Cancelación solicitada. No se autorizan más vaciados.';
 end if;
 if p_action='begin_clear' then
  if j.db_backup is null or not(j.sheet_backups?p_activity) or j.cleared?p_activity or (j.clearing_activity is not null and j.clearing_activity is distinct from p_activity) then
   raise exception using errcode='PT409',message='No se autorizó el vaciado de esta planilla.';
  end if;
  update mc_private.reset_jobs set clearing_activity=p_activity where id=j.id;
  return jsonb_build_object('ok',true);
 end if;
 if p_action='sheet_cleared' then
  if j.cancel_requested_at is not null and j.clearing_activity is distinct from p_activity then
   raise exception using errcode='PT409',message='Cancelación solicitada. No hay vaciado autorizado para esta planilla.';
  end if;
  if j.clearing_activity is not null and j.clearing_activity is distinct from p_activity then raise exception using errcode='PT409',message='Hay otro vaciado en curso.';end if;
  r:=mc_private.reset_worker_before_cancel(p_secret,p_action,p_job,p_activity,p_report);
  update mc_private.reset_jobs set clearing_activity=null where id=j.id;
  return r;
 end if;
 if p_action='finish' and j.clearing_activity is not null then raise exception using errcode='PT409',message='Hay un vaciado sin confirmar.';end if;
 return mc_private.reset_worker_before_cancel(p_secret,p_action,p_job,p_activity,p_report);
end$$;
revoke all on function mc_private.reset_worker(text,text,uuid,text,jsonb) from public;
grant execute on function mc_private.reset_worker(text,text,uuid,text,jsonb) to anon,authenticated;
create or replace function public.mc_reset_worker(p_secret text,p_action text,p_job uuid default null,p_activity text default null,p_report jsonb default null)
returns jsonb language sql security invoker set search_path='' as $$select mc_private.reset_worker(p_secret,p_action,p_job,p_activity,p_report);$$;
commit;
