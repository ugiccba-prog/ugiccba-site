-- The single roster entry is Google Sheets. Preserve institutional tables in backup/restore.
begin;
create or replace function mc_private.commit_snapshot(p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare s mc_private.staging%rowtype; result jsonb; kind text:=p#>>'{operation,tipo}'; rev bigint;
begin
 if kind in('ALTA_PADRON','ALTA_PADRON_LOTE','BAJA_PADRON') then raise exception using errcode='PT409',message='El padrón se administra exclusivamente desde la planilla oficial.';end if;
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

create function mc_private.sheet_link(p_uid text,p_activity text) returns jsonb language plpgsql security definer set search_path='' as $$
declare u jsonb; target text;begin
 select record into u from mc_private.users where uid=p_uid;
 if u is null or u->>'status'<>'activo' or u->>'rol' not in('Dirección UGI','Coordinación')
  or (u->>'expiresAt' is not null and (u->>'expiresAt')::timestamptz<=now())
  or (u->>'rol'<>'Dirección UGI' and (not(coalesce(u->'areas','[]'::jsonb)?p_activity) or not coalesce((u#>>'{capabilities,administrarPadron}')::boolean,true))) then
    raise exception using errcode='42501',message='No tenés acceso a la planilla oficial.';
 end if;
 select sheet_id into target from mc_private.sheet_targets where activity=p_activity;
 if target is null or target !~ '^[a-zA-Z0-9_-]{20,150}$' then raise exception 'No hay planilla oficial registrada.';end if;
 return jsonb_build_object('sheetId',target);
end$$;
revoke all on function mc_private.sheet_link(text,text) from public,anon,authenticated;
grant execute on function mc_private.sheet_link(text,text) to service_role;
create function public.mc_sheet_link(p_uid text,p_activity text) returns jsonb language sql security invoker set search_path='' as $$select mc_private.sheet_link(p_uid,p_activity);$$;
revoke all on function public.mc_sheet_link(text,text) from public,anon,authenticated;
grant execute on function public.mc_sheet_link(text,text) to service_role;

alter function mc_private.backup(text) rename to backup_legacy;
revoke all on function mc_private.backup_legacy(text) from public,anon,authenticated;
create function mc_private.backup(p_secret text) returns jsonb language plpgsql security definer set search_path='' as $$
declare b jsonb; i integer; activity_name text;begin
 perform mc_private.source_auth(p_secret);
 perform pg_advisory_xact_lock_shared(3602027);
 b:=mc_private.backup_legacy(p_secret);
 b:=jsonb_set(b,'{units,0,data,institutional}',jsonb_build_object(
 'personas',coalesce((select jsonb_agg(to_jsonb(p) order by id) from mc_private.personas p),'[]'::jsonb),
 'revision',(select revision from mc_private.personas_revision where id)),true);
 for i in 1..jsonb_array_length(b->'units')-1 loop
  activity_name:=b#>>array['units',i::text,'unit'];
  b:=jsonb_set(b,array['units',i::text,'data','institutional'],jsonb_build_object(
   'inscripciones',coalesce((select jsonb_agg(to_jsonb(x) order by id) from mc_private.inscripciones x where activity=activity_name),'[]'::jsonb),
   'movimientos',coalesce((select jsonb_agg(to_jsonb(m) order by m.id) from mc_private.movimientos_padron m join mc_private.inscripciones x on x.id=m.inscription_id where x.activity=activity_name),'[]'::jsonb)),true);
 end loop;
 return b;
end$$;
revoke all on function mc_private.backup(text) from public;
grant execute on function mc_private.backup(text) to anon,authenticated;
create or replace function public.mc_backup(p_secret text) returns jsonb language sql security invoker set search_path='' as $$select mc_private.backup(p_secret);$$;
alter function mc_private.import_unit(text,text) rename to import_unit_legacy;
create function mc_private.import_unit(p_unit text,p_checksum text) returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb; j jsonb; e jsonb;begin
 result:=mc_private.import_unit_legacy(p_unit,p_checksum);
 select string_agg(body,'' order by part)::jsonb into j from mc_private.import_parts where unit=p_unit;
 if p_unit='global' then
  if j?'institutional' then
   insert into mc_private.personas select * from jsonb_populate_recordset(null::mc_private.personas,j#>'{institutional,personas}');
   update mc_private.personas_revision set revision=(j#>>'{institutional,revision}')::bigint where id;
  end if;
 else
  if j?'institutional' then
   insert into mc_private.inscripciones select * from jsonb_populate_recordset(null::mc_private.inscripciones,j#>'{institutional,inscripciones}');
   insert into mc_private.movimientos_padron select * from jsonb_populate_recordset(null::mc_private.movimientos_padron,j#>'{institutional,movimientos}');
  else
   perform mc_private.reconcile_inscriptions(p_unit,'restore','legacy');
  end if;
  -- Only in a verified restore into a preparing database: use modern evaluation keys.
  select coalesce(jsonb_agg(r.value),'[]'::jsonb) into e from mc_private.records d cross join lateral jsonb_array_elements(d.data->'rows') r(value) where d.activity=p_unit and d.kind='evaluaciones';
  delete from mc_private.records where activity=p_unit and kind='evaluaciones';
  insert into mc_private.records(activity,kind,key,data)
   select p_unit,'evaluaciones',key,jsonb_build_object('kind','evaluaciones','rows',jsonb_agg(value order by ord)) from
   (select value,ord,jsonb_build_array(value->>'fecha',value->>'categoria',value->>'equipo',coalesce(value->>'evalKey',value->>'jugador')) as key from jsonb_array_elements(e) with ordinality r(value,ord)) x group by key;
 end if;
 return result;
end$$;
revoke all on function mc_private.import_unit(text,text) from public,anon,authenticated;
grant execute on function mc_private.import_unit(text,text) to service_role;
create or replace function public.mc_import_unit(p_unit text,p_checksum text) returns jsonb language sql security invoker set search_path='' as $$select mc_private.import_unit(p_unit,p_checksum);$$;
commit;
