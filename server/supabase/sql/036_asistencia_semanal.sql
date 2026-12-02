begin;

create function mc_private.groups_without_attendance(p_activity text,p_friday date)
returns jsonb language sql stable set search_path='' as $$
 with roster as (
  select distinct g.id,g.name_key,g.equipo_grupo || ' · ' || g.tira as label
  from mc_private.activities a
  join mc_private.inscripciones i on i.activity=a.name and i.temporada=a.epoch and i.activo
  join mc_private.grupos g on g.id=i.grupo_id and g.estado='activo' and g.unido_a is null
  where a.name=p_activity
 ), attendance as (
  select distinct nullif(r->>'grupoId','') as group_id,
         mc_private.grupo_clave(r->>'categoria',r->>'equipo') as name_key
  from mc_private.records d
  cross join lateral jsonb_array_elements(d.data->'rows') r
  where d.activity=p_activity and d.kind='asistencia'
    and r->>'fecha' between to_char(p_friday-7,'YYYY-MM-DD') and to_char(p_friday,'YYYY-MM-DD')
    and r->>'estado' ~ '^[PAT]([[:space:]]*[|]|[[:space:]]*$)'
 )
 select coalesce(jsonb_agg(g.label order by g.label),'[]'::jsonb)
 from roster g
 where not exists(
  select 1 from attendance a
  where a.group_id=g.id::text or (a.group_id is null and a.name_key=g.name_key)
 );
$$;
revoke all on function mc_private.groups_without_attendance(text,date) from public,anon,authenticated;

create or replace function mc_private.queue_weekly_alerts() returns void language plpgsql security definer set search_path='' as $$
declare
 v_ar_now timestamp;
 v_today_ar date;
 v_week_key text;
 v_areas jsonb;
 a record;
 v_missing jsonb;
begin
 v_ar_now:=now() at time zone 'America/Argentina/Buenos_Aires';
 if extract(isodow from v_ar_now)<>5 or v_ar_now::time<time '09:00' then
  return;
 end if;
 select areas into v_areas from mc_private.settings where id and mode='ready';
 if v_areas is null then return; end if;
 v_today_ar:=v_ar_now::date;
 v_week_key:=to_char(v_today_ar,'YYYY-MM-DD');
 update mc_private.weekly_alerts set status='cancelled'
 where status='pending' and week_key<v_week_key;

 for a in
  select act.name from mc_private.activities act
  where act.enabled and v_areas ? act.name
  order by act.name
 loop
  v_missing:=mc_private.groups_without_attendance(a.name,v_today_ar);

  if jsonb_array_length(v_missing)>0 then
   insert into mc_private.weekly_alerts(week_key,activity,coordinator_uid,recipient_email,missing_groups)
   select v_week_key,a.name,u.uid,u.record->>'email',v_missing
   from mc_private.users u
   where u.record->>'rol'='Coordinación'
     and u.record->>'status'='activo'
     and (u.record->>'expiresAt' is null or (u.record->>'expiresAt')::timestamptz>now())
     and u.record->'areas' ? a.name
     and coalesce(u.record->>'email','')~'^[^[:space:]@,;<>]+@[^[:space:]@,;<>]+[.][^[:space:]@,;<>]+$'
   on conflict(week_key,activity,coordinator_uid) do nothing;
  end if;
 end loop;
end$$;
revoke all on function mc_private.queue_weekly_alerts() from public,anon,authenticated;

commit;
