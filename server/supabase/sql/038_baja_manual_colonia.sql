-- Conserva la entrada exclusiva por Sheets salvo la baja individual de Colonia,
-- que registra el retiro de su fila vinculada en la proyección institucional.
begin;
create or replace function mc_private.commit_snapshot_before_reset(p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare s mc_private.staging%rowtype; result jsonb; kind text:=p#>>'{operation,tipo}'; rev bigint;
 baja_colonia boolean:=kind='BAJA_PADRON' and p->>'activity'='Colonia'
   and coalesce(p#>'{operation,quitarDeSheets}'='true'::jsonb,false);
begin
 if kind in('ALTA_PADRON','ALTA_PADRON_LOTE','BAJA_PADRON') and not baja_colonia then raise exception using errcode='PT409',message='El padrón se administra exclusivamente desde la planilla oficial.';end if;
 if kind in('PADRON_SYNC','ALTA_PADRON','ALTA_PADRON_LOTE','BAJA_PADRON','LEGAJO','RESET_DATOS') then
  perform pg_advisory_xact_lock(3602027);
 end if;
 if baja_colonia then
   perform 1 from mc_private.sheet_targets
     where activity='Colonia' and state='active' and sheet_id=p->>'bajaSheetId' for share;
   if not found then raise exception using errcode='PT409',message='Cambió la planilla oficial de Colonia. Volvé a revisar la baja.';end if;
 end if;
 if kind='PADRON_SYNC' or baja_colonia then
   select * into s from mc_private.staging where activity=p->>'activity' for share;
   if not found or not s.ready or s.updated_at<clock_timestamp()-interval '15 minutes'
      or s.snapshot_revision::text is distinct from p->>'snapshotRevision' then
     raise exception using errcode='PT409',message='Cambió la lectura del padrón. Volvé a revisar antes de confirmar.';
   end if;
 end if;
 if kind='PADRON_SYNC' then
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
