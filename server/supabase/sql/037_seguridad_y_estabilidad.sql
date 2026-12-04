-- Migración 037: endurecimiento de seguridad, privacidad, estabilidad y RLS.
begin;

-- 1. Comunidad: restringir 'General' a Dirección UGI / owner, topar dispositivos/suscripciones,
-- validar longitudes y depurar tokens inválidos.
create index if not exists idx_comunidad_dispositivos_uid on comunidad.dispositivos(uid);

create or replace function comunidad.service(p_action text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare
  v_catalog text[] := comunidad.catalogo_actividades();
  v_uid text := nullif(btrim(coalesce(p->>'uid', '')), '');
  v_email text := btrim(coalesce(p->>'email', ''));
  v_nombre text := btrim(coalesce(p->>'nombre', v_email, ''));
  v_settings mc_private.settings%rowtype;
  v_user jsonb;
  v_is_active boolean := false;
  v_is_dir boolean := false;
  v_is_coord boolean := false;
  v_publish_areas jsonb := '[]'::jsonb;
  v_act text;
  v_cat text;
  v_eq text;
  v_tipo text;
  v_titulo text;
  v_detalle text;
  v_fecha date;
  v_hora text;
  v_lugar text;
  v_urgente boolean;
  v_enviar boolean;
  v_row comunidad.novedades%rowtype;
  v_targets jsonb := '[]'::jsonb;
  v_subs jsonb := '[]'::jsonb;
  v_dev_count integer := 0;
  v_sub_count integer := 0;
  v_token text;
begin
  if p_action = 'feed' then
    return jsonb_build_object(
      'avisos',
      coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', x.id,
          'creado_at', x.creado_at,
          'autor_nombre', x.autor_nombre,
          'actividad', x.actividad,
          'categoria', x.categoria,
          'equipo', x.equipo,
          'tipo', x.tipo,
          'urgente', x.urgente,
          'titulo', x.titulo,
          'detalle', x.detalle,
          'fecha_evento', x.fecha_evento,
          'hora_evento', x.hora_evento,
          'lugar', x.lugar,
          'enviar_notificacion', x.enviar_notificacion
        ))
        from (
          select * from comunidad.novedades
          where activa = true
          order by urgente desc, creado_at desc, id desc
          limit 100
        ) x
      ), '[]'::jsonb)
    );
  end if;

  if v_uid is null then
    raise exception using errcode = '42501', message = 'Ingresá con Google para continuar.';
  end if;

  select * into v_settings from mc_private.settings where id;
  select record into v_user from mc_private.users where uid = v_uid;

  v_is_active := v_user is not null
    and v_user->>'status' = 'activo'
    and (v_user->>'expiresAt' is null or (v_user->>'expiresAt')::timestamptz > now());

  v_is_dir := v_is_active and (
    v_uid = v_settings.owner_uid
    or v_user->>'rol' = 'Dirección UGI'
  );

  v_is_coord := v_is_active and (
    v_is_dir
    or coalesce((v_user#>>'{capabilities,publicarComunidad}')::boolean, v_user->>'rol' = 'Coordinación')
  );

  if v_is_coord then
    v_publish_areas := coalesce((
      select jsonb_agg(a) from (
        select 'General'::text as a where v_is_dir
        union all
        select val from jsonb_array_elements_text(
          case
            when v_uid = v_settings.owner_uid then coalesce(v_settings.areas, '[]'::jsonb)
            else coalesce(v_user->'areas', '[]'::jsonb)
          end
        ) as val
        where val = any(v_catalog)
      ) s
    ), '[]'::jsonb);
  end if;

  if p_action = 'session' then
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', s.id,
      'actividad', s.actividad,
      'categoria', s.categoria,
      'equipo', s.equipo,
      'canal_push', s.canal_push,
      'creado_at', s.creado_at
    ) order by s.creado_at desc, s.actividad, s.categoria, s.equipo), '[]'::jsonb)
    into v_subs
    from comunidad.suscripciones s
    where s.uid = v_uid;

    select count(*)::integer into v_dev_count
    from comunidad.dispositivos d
    where d.uid = v_uid;

    return jsonb_build_object(
      'profile', jsonb_build_object(
        'uid', v_uid,
        'email', v_email,
        'nombre', v_nombre,
        'canPublish', v_is_coord,
        'publishAreas', v_publish_areas,
        'dispositivosCount', v_dev_count
      ),
      'suscripciones', v_subs
    );
  end if;

  if p_action = 'subscribe' then
    v_act := btrim(coalesce(p->>'actividad', ''));
    v_cat := btrim(coalesce(p->>'categoria', ''));
    v_eq := btrim(coalesce(p->>'equipo', ''));
    if v_act = '' or not (v_act = any(v_catalog)) then
      raise exception using errcode = '22023', message = 'Elegí una actividad válida.';
    end if;
    if char_length(v_cat) > 160 or char_length(v_eq) > 160 then
      raise exception using errcode = '22023', message = 'Categoría o equipo demasiado extenso.';
    end if;
    if v_eq <> '' and v_cat = '' then
      raise exception using errcode = '22023', message = 'Indicá una categoría cuando elegís un equipo.';
    end if;

    perform pg_advisory_xact_lock(hashtextextended('comunidad:sub:' || v_uid, 0));
    if not exists (
      select 1 from comunidad.suscripciones
      where uid = v_uid and actividad = v_act and categoria = v_cat and equipo = v_eq
    ) then
      select count(*)::integer into v_sub_count from comunidad.suscripciones where uid = v_uid;
      if v_sub_count >= 30 then
        raise exception using errcode = 'PT409', message = 'Alcanzaste el límite de 30 suscripciones por cuenta.';
      end if;
    end if;

    insert into comunidad.suscripciones (uid, email, actividad, categoria, equipo, canal_push, canal_email)
    values (v_uid, v_email, v_act, v_cat, v_eq, coalesce((p->>'canal_push')::boolean, true), false)
    on conflict (uid, actividad, categoria, equipo) do update
      set email = excluded.email,
          canal_push = excluded.canal_push;

    select coalesce(jsonb_agg(jsonb_build_object(
      'id', s.id,
      'actividad', s.actividad,
      'categoria', s.categoria,
      'equipo', s.equipo,
      'canal_push', s.canal_push,
      'creado_at', s.creado_at
    ) order by s.creado_at desc, s.actividad, s.categoria, s.equipo), '[]'::jsonb)
    into v_subs
    from comunidad.suscripciones s
    where s.uid = v_uid;

    return jsonb_build_object('suscripciones', v_subs);
  end if;

  if p_action = 'unsubscribe' then
    delete from comunidad.suscripciones
    where id = nullif(btrim(coalesce(p->>'id', '')), '')::uuid
      and uid = v_uid;

    if not found then
      raise exception using errcode = '42501', message = 'No se encontró esa suscripción en tu cuenta.';
    end if;

    select coalesce(jsonb_agg(jsonb_build_object(
      'id', s.id,
      'actividad', s.actividad,
      'categoria', s.categoria,
      'equipo', s.equipo,
      'canal_push', s.canal_push,
      'creado_at', s.creado_at
    ) order by s.creado_at desc, s.actividad, s.categoria, s.equipo), '[]'::jsonb)
    into v_subs
    from comunidad.suscripciones s
    where s.uid = v_uid;

    return jsonb_build_object('suscripciones', v_subs);
  end if;

  if p_action = 'register_device' then
    v_token := btrim(coalesce(p->>'token', ''));
    if char_length(v_token) < 16 or char_length(v_token) > 4096 then
      raise exception using errcode = '22023', message = 'Token de dispositivo inválido.';
    end if;

    perform pg_advisory_xact_lock(hashtextextended('comunidad:dev:' || v_uid, 0));
    select count(*)::integer into v_dev_count
    from comunidad.dispositivos
    where uid = v_uid and token <> v_token;
    if v_dev_count >= 10 then
      raise exception using errcode = 'PT409', message = 'Alcanzaste el límite de 10 dispositivos vinculados.';
    end if;

    insert into comunidad.dispositivos (token, uid, plataforma, actualizado_at)
    values (v_token, v_uid, left(coalesce(nullif(btrim(p->>'plataforma'), ''), 'web'), 40), now())
    on conflict (token) do update
      set uid = excluded.uid,
          plataforma = excluded.plataforma,
          actualizado_at = now();

    select count(*)::integer into v_dev_count from comunidad.dispositivos where uid = v_uid;
    return jsonb_build_object('registered', true, 'dispositivosCount', v_dev_count);
  end if;

  if p_action = 'publish' then
    if not v_is_coord then
      raise exception using errcode = '42501', message = 'Sólo coordinación autorizada puede publicar avisos.';
    end if;

    v_act := btrim(coalesce(p->>'actividad', ''));
    v_cat := btrim(coalesce(p->>'categoria', ''));
    v_eq := btrim(coalesce(p->>'equipo', ''));
    v_tipo := btrim(coalesce(p->>'tipo', 'Aviso'));
    v_titulo := btrim(coalesce(p->>'titulo', ''));
    v_detalle := btrim(coalesce(p->>'detalle', ''));
    v_fecha := nullif(btrim(coalesce(p->>'fecha_evento', '')), '')::date;
    v_hora := left(btrim(coalesce(p->>'hora_evento', '')), 40);
    v_lugar := left(btrim(coalesce(p->>'lugar', '')), 120);
    v_urgente := coalesce((p->>'urgente')::boolean, false);
    v_enviar := coalesce((p->>'enviar_notificacion')::boolean, false);

    if v_act <> 'General' and not (v_act = any(v_catalog)) then
      raise exception using errcode = '22023', message = 'Actividad inválida.';
    end if;
    if not (v_publish_areas ? v_act) then
      raise exception using errcode = '42501', message = 'No tenés permiso para publicar avisos en esa actividad.';
    end if;
    if v_act = 'General' then
      v_cat := '';
      v_eq := '';
    end if;
    if char_length(v_cat) > 160 or char_length(v_eq) > 160 then
      raise exception using errcode = '22023', message = 'Categoría o equipo demasiado extenso.';
    end if;
    if v_eq <> '' and v_cat = '' then
      raise exception using errcode = '22023', message = 'Indicá la categoría antes de filtrar por equipo.';
    end if;
    if not (v_tipo = any(array['Partido', 'Cambio', 'Suspension', 'Aviso']::text[])) then
      raise exception using errcode = '22023', message = 'Tipo de aviso inválido.';
    end if;
    if char_length(v_titulo) < 3 or char_length(v_titulo) > 160 then
      raise exception using errcode = '22023', message = 'El título debe tener entre 3 y 160 caracteres.';
    end if;
    if char_length(v_detalle) < 3 or char_length(v_detalle) > 2000 then
      raise exception using errcode = '22023', message = 'El detalle debe tener entre 3 y 2000 caracteres.';
    end if;

    insert into comunidad.novedades (
      autor_uid, autor_nombre, actividad, categoria, equipo,
      tipo, urgente, titulo, detalle, fecha_evento, hora_evento, lugar,
      activa, enviar_notificacion
    ) values (
      v_uid, v_nombre, v_act, v_cat, v_eq,
      v_tipo, v_urgente, v_titulo, v_detalle, v_fecha, v_hora, v_lugar,
      true, v_enviar
    )
    returning * into v_row;

    if v_enviar then
      select coalesce(jsonb_agg(jsonb_build_object(
        'token', t.token,
        'uid', t.uid,
        'plataforma', t.plataforma
      )), '[]'::jsonb)
      into v_targets
      from (
        select distinct d.token, d.uid, d.plataforma
        from comunidad.suscripciones s
        join comunidad.dispositivos d on d.uid = s.uid
        where s.canal_push = true
          and (v_act = 'General' or s.actividad = v_act)
          and (v_cat = '' or s.categoria = '' or lower(btrim(s.categoria)) = lower(v_cat))
          and (v_eq = '' or s.equipo = '' or lower(btrim(s.equipo)) = lower(v_eq))
        order by d.token
      ) t;
    end if;

    return jsonb_build_object(
      'aviso', jsonb_build_object(
        'id', v_row.id,
        'creado_at', v_row.creado_at,
        'autor_nombre', v_row.autor_nombre,
        'actividad', v_row.actividad,
        'categoria', v_row.categoria,
        'equipo', v_row.equipo,
        'tipo', v_row.tipo,
        'urgente', v_row.urgente,
        'titulo', v_row.titulo,
        'detalle', v_row.detalle,
        'fecha_evento', v_row.fecha_evento,
        'hora_evento', v_row.hora_evento,
        'lugar', v_row.lugar,
        'enviar_notificacion', v_row.enviar_notificacion
      ),
      'destinatarios', v_targets
    );
  end if;

  if p_action = 'record_notifications' then
    if not v_is_coord then
      raise exception using errcode = '42501', message = 'Sin permiso para registrar notificaciones.';
    end if;

    if jsonb_typeof(p->'invalidTokens') = 'array' and jsonb_array_length(p->'invalidTokens') > 0 then
      delete from comunidad.dispositivos
      where token in (select jsonb_array_elements_text(p->'invalidTokens'));
    end if;

    update comunidad.novedades
    set notificacion_estado = jsonb_build_object(
      'enviados', coalesce((
        select jsonb_agg(distinct val)
        from jsonb_array_elements_text(
          coalesce(notificacion_estado->'enviados', '[]'::jsonb) || coalesce(p->'enviados', '[]'::jsonb)
        ) as val
      ), '[]'::jsonb),
      'errores', coalesce(notificacion_estado->'errores', '[]'::jsonb) || coalesce(p->'errores', '[]'::jsonb)
    )
    where id = nullif(btrim(coalesce(p->>'id', '')), '')::uuid
      and autor_uid = v_uid;

    return jsonb_build_object('recorded', true);
  end if;

  if p_action = 'deactivate' then
    if not v_is_coord then
      raise exception using errcode = '42501', message = 'Sólo coordinación autorizada puede archivar avisos.';
    end if;

    select * into v_row from comunidad.novedades where id = nullif(btrim(coalesce(p->>'id', '')), '')::uuid;
    if v_row.id is null then
      raise exception using errcode = 'PT409', message = 'No se encontró el aviso.';
    end if;
    if not (v_publish_areas ? v_row.actividad) then
      raise exception using errcode = '42501', message = 'No tenés permiso para modificar avisos de esa actividad.';
    end if;

    update comunidad.novedades set activa = false where id = v_row.id;
    return jsonb_build_object('deactivated', true, 'id', v_row.id);
  end if;

  raise exception using errcode = '22023', message = 'Acción de comunidad desconocida.';
end$$;

-- 2. Reset de pruebas: respetar ciclo de vida de planillas (034) y limpiar staging.equipos (031).
create or replace function mc_private.reset_pruebas_execute(p_uid text,p_confirm text,p_activity text default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare c mc_private.settings%rowtype; a record; n bigint; counts jsonb:='{}'::jsonb; total jsonb:='{}'::jsonb; newver bigint;
 keep_ids text[]; affected_ids text[];
begin
 select * into strict c from mc_private.settings where id;
 if p_uid is distinct from c.owner_uid then raise exception using errcode='42501',message='Solo la cuenta propietaria puede borrar los datos de prueba.';end if;
 if p_confirm is distinct from 'BORRAR TODO' then raise exception using errcode='22023',message='Escribí BORRAR TODO para confirmar.';end if;
 if p_activity is not null and not exists(select 1 from mc_private.activities where name=p_activity) then raise exception using errcode='22023',message='Actividad inexistente.';end if;
 perform pg_advisory_xact_lock(3602027);
 select coalesce(array_agg(distinct id),'{}') into affected_ids from (
   select person_id as id from mc_private.inscripciones where p_activity is null or activity=p_activity
   union select r->>'id' from mc_private.records d cross join lateral jsonb_array_elements(d.data->'rows') r where d.kind='padron' and (p_activity is null or d.activity=p_activity)
 ) ids where id is not null;
 for a in select name from mc_private.activities where p_activity is null or name=p_activity order by name loop
  counts:='{}'::jsonb;
  delete from mc_private.records where activity=a.name and kind in('padron','asistencia','evaluaciones','sesiones');get diagnostics n=row_count;counts:=counts||jsonb_build_object('registros',n);
  delete from mc_private.fichas where activity=a.name;get diagnostics n=row_count;counts:=counts||jsonb_build_object('fichas',n);
  delete from mc_private.versions where activity=a.name;
  delete from mc_private.receipts where activity=a.name;
  delete from mc_private.audit where activity=a.name;get diagnostics n=row_count;counts:=counts||jsonb_build_object('auditoria',n);
  delete from mc_private.archives where activity=a.name;get diagnostics n=row_count;counts:=counts||jsonb_build_object('temporadas_archivadas',n);
  delete from mc_private.movimientos_padron m using mc_private.inscripciones i where i.id=m.inscription_id and i.activity=a.name;
  delete from mc_private.inscripciones where activity=a.name;get diagnostics n=row_count;counts:=counts||jsonb_build_object('inscripciones',n);
  delete from mc_private.padron_parts where activity=a.name;
  update mc_private.staging set rows='[]'::jsonb,equipos=null,ready=false,batch_id=null,expected_rows=null,source_hash=null,pending_hash=null,snapshot_revision=snapshot_revision+1,updated_at=now() where activity=a.name;
  if to_regclass('mc_private.inteligencia_cases') is not null then
   execute 'delete from mc_private.inteligencia_cases where activity=$1' using a.name;get diagnostics n=row_count;counts:=counts||jsonb_build_object('alertas',n);
  end if;
  if to_regclass('mc_private.mc_competitions') is not null then
   execute 'delete from mc_private.mc_competition_events e using mc_private.mc_competitions x where x.id=e.competition_id and x.activity_id=$1' using a.name;
   execute 'delete from mc_private.mc_competition_roster r using mc_private.mc_competitions x where x.id=r.competition_id and x.activity_id=$1' using a.name;
   execute 'delete from mc_private.mc_competitions where activity_id=$1' using a.name;get diagnostics n=row_count;counts:=counts||jsonb_build_object('competencias',n);
  end if;
  update mc_private.activities set version=version+1,epoch=epoch+1 where name=a.name returning version into newver;
  insert into mc_private.outbox values(a.name,newver,now()) on conflict(activity)do update set version=excluded.version,updated_at=excluded.updated_at;
  total:=total||jsonb_build_object(a.name,counts);
 end loop;
 select coalesce(array_agg(distinct r->>'id'),'{}') into keep_ids from mc_private.records d cross join lateral jsonb_array_elements(d.data->'rows') r where d.kind='padron';
 keep_ids:=keep_ids||coalesce((select array_agg(distinct person_id) from mc_private.inscripciones),'{}');
 delete from mc_private.personas p where not exists(select 1 from mc_private.inscripciones i where i.person_id=p.id) and not (p.id=any(keep_ids)) and (p_activity is null or p.id=any(affected_ids));get diagnostics n=row_count;total:=total||jsonb_build_object('personas',n);
 delete from mc_private.identities where not (id=any(keep_ids)) and (p_activity is null or id=any(affected_ids));get diagnostics n=row_count;total:=total||jsonb_build_object('dni',n);
 update mc_private.personas_revision set revision=revision+1 where id;
 insert into mc_private.resets(uid,alcance,conteos) values(p_uid,coalesce(p_activity,'Todas las actividades'),total);
 return jsonb_build_object('ok',true,'alcance',coalesce(p_activity,'Todas las actividades'),'conteos',total);
end$$;
revoke all on function mc_private.reset_pruebas_execute(text,text,text) from public,anon,authenticated,service_role;

create or replace function mc_private.reset_pruebas(p_uid text,p_confirm text,p_activity text default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare t jsonb;n integer;begin
 perform mc_private.reset_assert_owner(p_uid);
 if p_confirm is distinct from 'BORRAR TODO' then raise exception using errcode='22023',message='Escribí BORRAR TODO para confirmar.';end if;
 perform pg_advisory_xact_lock(3602027);
 if not (select enabled from mc_private.reset_control where id) then raise exception using errcode='42501',message='El borrado de prueba está deshabilitado.';end if;
 if exists(select 1 from mc_private.reset_jobs where status='pending') then raise exception using errcode='PT409',message='Hay un borrado en curso. Consultá su estado.';end if;
 if not coalesce((select private_backup_checked_at>now()-interval '15 minutes' from mc_private.reset_control where id),false) then raise exception using errcode='PT409',message='El puente todavía no verificó el respaldo privado.';end if;
 if not exists(select 1 from mc_private.activities where p_activity is null or name=p_activity) then
  raise exception using errcode='PT409',message='Faltan planillas oficiales registradas; no se inició el borrado.';
 end if;
 if exists(select 1 from mc_private.sheet_targets s where (p_activity is null or s.activity=p_activity) and s.state='retiring')
   or exists(select 1 from mc_private.sheet_retirements r where r.status='requested' and (p_activity is null or r.activity=p_activity)) then
  raise exception using errcode='PT409',message='Hay un retiro de planilla en curso. Esperá a que termine antes de borrar datos.';
 end if;
 select count(*) into n from mc_private.activities a left join mc_private.sheet_targets s on s.activity=a.name
 where (p_activity is null or a.name=p_activity) and coalesce(s.state,'active')<>'retired';
 select coalesce(jsonb_agg(jsonb_build_object('activity',a.name,'sheet_id',s.sheet_id) order by a.name),'[]') into t
 from mc_private.activities a join mc_private.sheet_targets s on s.activity=a.name
 where (p_activity is null or a.name=p_activity) and s.sheet_id is not null and coalesce(s.state,'active')='active';
 if n<>jsonb_array_length(t) then raise exception using errcode='PT409',message='Faltan planillas oficiales registradas; no se inició el borrado.';end if;
 insert into mc_private.reset_jobs(uid,activity,targets) values(p_uid,p_activity,t);
 return mc_private.reset_status(p_uid);
end$$;

-- 3. Grupos: renombrar en dos pasos y no corromper case_key de CUESTIONARIO_ALERTA.
create or replace function mc_private.grupos_aplicar(p_activity text,p_ops jsonb,p_actor text,p_op text) returns void language plpgsql security definer set search_path='' as $$
declare item jsonb;g mc_private.grupos%rowtype;antes jsonb:='{}'::jsonb;autor text;v_rev bigint;mapa jsonb:='[]'::jsonb;
begin
 select record->>'nombre' into autor from mc_private.users where uid=p_actor;
 for item in select value from jsonb_array_elements(coalesce(p_ops->'renombres','[]'::jsonb)) loop
  select * into g from mc_private.grupos where id=(item->>'id')::uuid and activity=p_activity and unido_a is null for update;
  if not found then raise exception using errcode='PT409',message='Cambió la lista de equipos/grupos. Volvé a revisar.';end if;
  antes:=antes||jsonb_build_object(g.id::text,jsonb_build_object('equipoGrupo',g.equipo_grupo,'tira',g.tira,'estado',g.estado));
  update mc_private.grupos set unido_a=id where id=g.id;
  if to_regclass('mc_private.inteligencia_cases') is not null then
   execute 'update mc_private.inteligencia_cases set case_key=''__swap__''||id::text where grupo_id=$1 and rule_code<>''CUESTIONARIO_ALERTA''' using g.id;
  end if;
 end loop;
 for item in select value from jsonb_array_elements(coalesce(p_ops->'renombres','[]'::jsonb)) loop
  update mc_private.grupos set unido_a=null,equipo_grupo=item->>'equipoGrupo',tira=item->>'tira' where id=(item->>'id')::uuid returning * into g;
  insert into mc_private.grupos_historial(grupo_id,activity,tipo,antes,despues,actor_uid,operation_id)
  values(g.id,p_activity,'RENOMBRE',antes->(g.id::text),jsonb_build_object('equipoGrupo',g.equipo_grupo,'tira',g.tira,'estado',g.estado),p_actor,p_op);
 end loop;
 for item in select value from jsonb_array_elements(coalesce(p_ops->'renombres','[]'::jsonb)) loop
  select * into strict g from mc_private.grupos where id=(item->>'id')::uuid;
  perform mc_private.grupos_asignaciones(g,'nombre',p_actor,autor);
  update mc_private.inscripciones set categoria=g.equipo_grupo,equipo=g.tira where activity=p_activity and grupo_id=g.id;
  if to_regclass('mc_private.inteligencia_cases') is not null then
   execute 'update mc_private.inteligencia_cases set categoria=$2,equipo=$3,case_key=case when rule_code=''CUESTIONARIO_ALERTA'' then case_key else activity||''|''||rule_code||''|''||$2||''|''||$3 end,updated_at=now() where grupo_id=$1' using g.id,g.equipo_grupo,g.tira;
  end if;
  if to_regclass('mc_private.surveys') is not null then
   execute 'update mc_private.surveys set categoria=$2,equipo=$3,updated_at=now() where grupo_id=$1' using g.id,g.equipo_grupo,g.tira;
  end if;
 end loop;
 for item in select value from jsonb_array_elements(coalesce(p_ops->'altas','[]'::jsonb)) loop
  if exists(select 1 from mc_private.grupos where id=(item->>'id')::uuid) then raise exception using errcode='PT409',message='Cambió la lista de equipos/grupos. Volvé a revisar.';end if;
  insert into mc_private.grupos(id,activity,equipo_grupo,tira,origen,created_by) values((item->>'id')::uuid,p_activity,item->>'equipoGrupo',item->>'tira','sheets',p_actor) returning * into g;
  insert into mc_private.grupos_historial(grupo_id,activity,tipo,antes,despues,actor_uid,operation_id)
  values(g.id,p_activity,'ALTA',null,jsonb_build_object('equipoGrupo',g.equipo_grupo,'tira',g.tira,'estado',g.estado,'origen','sheets'),p_actor,p_op);
 end loop;
 for item in select value from jsonb_array_elements(coalesce(p_ops->'reactivaciones','[]'::jsonb)) loop
  update mc_private.grupos set estado='activo',archived_at=null,archived_by=null where id=(item#>>'{}')::uuid and activity=p_activity and estado='archivado' and unido_a is null returning * into g;
  if not found then raise exception using errcode='PT409',message='Cambió la lista de equipos/grupos. Volvé a revisar.';end if;
  insert into mc_private.grupos_historial(grupo_id,activity,tipo,antes,despues,actor_uid,operation_id)
  values(g.id,p_activity,'REACTIVACION',jsonb_build_object('estado','archivado'),jsonb_build_object('equipoGrupo',g.equipo_grupo,'tira',g.tira,'estado',g.estado),p_actor,p_op);
  perform mc_private.grupos_asignaciones(g,'reactivar',p_actor,autor);
 end loop;
 for item in select value from jsonb_array_elements(coalesce(p_ops->'archivos','[]'::jsonb)) loop
  update mc_private.grupos set estado='archivado',archived_at=now(),archived_by=p_actor where id=(item#>>'{}')::uuid and activity=p_activity and estado='activo' and unido_a is null returning * into g;
  if not found then raise exception using errcode='PT409',message='Cambió la lista de equipos/grupos. Volvé a revisar.';end if;
  insert into mc_private.grupos_historial(grupo_id,activity,tipo,antes,despues,actor_uid,operation_id)
  values(g.id,p_activity,'ARCHIVO',jsonb_build_object('estado','activo'),jsonb_build_object('equipoGrupo',g.equipo_grupo,'tira',g.tira,'estado',g.estado),p_actor,p_op);
  perform mc_private.grupos_asignaciones(g,'archivar',p_actor,autor);
 end loop;
 for item in select value from jsonb_array_elements(coalesce(p_ops->'versiones','[]'::jsonb)) loop
  select revision into v_rev from mc_private.versions where activity=p_activity and key=item->>'de';
  if found then mapa:=mapa||jsonb_build_array(jsonb_build_object('a',item->>'a','revision',v_rev));end if;
 end loop;
 delete from mc_private.versions where activity=p_activity and key in(select jsonb_array_elements(coalesce(p_ops->'versiones','[]'::jsonb))->>'de');
 for item in select value from jsonb_array_elements(mapa) loop
  insert into mc_private.versions values(p_activity,item->>'a',(item->>'revision')::bigint)
  on conflict(activity,key) do update set revision=greatest(mc_private.versions.revision,excluded.revision);
 end loop;
exception when unique_violation then
 raise exception using errcode='PT409',message='Dos equipos/grupos quedarían con el mismo nombre. Revisá la pestaña Equipos.';
end$$;
revoke all on function mc_private.grupos_aplicar(text,jsonb,text,text) from public,anon,authenticated;

-- 4. worker_jobs_base optimizada (compatible con el wrapper de 034 y destinos activos).
create or replace function mc_private.worker_jobs_base(p_secret text,p_limit integer default 5)
returns jsonb language plpgsql security definer set search_path='' as $$
#variable_conflict use_variable
declare job record;s jsonb;out jsonb:='[]'::jsonb;hs jsonb;sv jsonb;
begin
 perform mc_private.worker_auth(p_secret);
 for job in select o.activity,o.version,a.epoch,t.sheet_id
  from mc_private.outbox o join mc_private.activities a on a.name=o.activity
  left join mc_private.sheet_targets t on t.activity=o.activity
  where coalesce(t.state,'active')='active'
  order by
   case when exists(
     select 1 from mc_private.records r
     where r.activity=o.activity and r.kind in('padron','asistencia','evaluaciones')
   ) then 0 else 1 end,
   o.updated_at,o.activity
   limit greatest(0,least(coalesce(p_limit,1),3))
  for share of o,a loop
  select jsonb_build_object(
   'padron',coalesce(jsonb_agg(x.row order by r.key,x.n) filter(where r.kind='padron'),'[]'::jsonb),
   'asistencia',coalesce(jsonb_agg(x.row order by r.key,x.n) filter(where r.kind='asistencia'),'[]'::jsonb),
   'evaluaciones',coalesce(jsonb_agg(x.row order by r.key,x.n) filter(where r.kind='evaluaciones'),'[]'::jsonb),
   'gestos',coalesce((select data->'gestos' from mc_private.records where activity=job.activity and kind='config' order by key desc limit 1),'[]'::jsonb),
   'fichas',coalesce((select jsonb_object_agg(id,value) from mc_private.fichas where activity=job.activity),'{}'::jsonb))
  into s from mc_private.records r
  cross join lateral jsonb_array_elements(coalesce(r.data->'rows','[]'::jsonb)) with ordinality x(row,n)
  where r.activity=job.activity and r.kind in('padron','asistencia','evaluaciones')
   and r.data->>'kind'=r.kind;
  hs:=coalesce((select jsonb_agg(jsonb_set(value,'{state}',mc_private.sanitize(value->'state'))) from mc_private.archives where activity=job.activity),'[]'::jsonb);
  sv:='[]'::jsonb;
  if to_regclass('mc_private.surveys') is not null then
   execute $q$
    select coalesce((
     select jsonb_agg(
      jsonb_build_object(
       'id',s.id,
       'title',s.title,
       'categoria',s.categoria,
       'equipo',s.equipo,
       'status',s.status,
       'created_at',s.created_at,
       'questions',s.questions,
       'responseCount',(select count(*) from mc_private.survey_responses sr where sr.survey_id=s.id),
       'responses',coalesce((
        select jsonb_agg(sr.answers order by sr.submitted_at desc)
        from (
         select answers,submitted_at
         from mc_private.survey_responses
         where survey_id=s.id
         order by submitted_at desc
         limit 100
        ) sr
       ),'[]'::jsonb)
      )
      order by s.created_at desc
     )
     from mc_private.surveys s
     where s.activity=$1 and s.status in ('active','closed')
    ),'[]'::jsonb)
   $q$ into sv using job.activity;
  end if;
  out:=out||jsonb_build_array(jsonb_build_object(
   'activity',job.activity,'version',job.version,'sheet_id',job.sheet_id,'epoch',job.epoch,
   'state',mc_private.sanitize(s),'archives',hs,'surveys',coalesce(sv,'[]'::jsonb),
   'audit',coalesce((select jsonb_agg(event-'antes'-'despues'-'uid'-'rol') from mc_private.audit where activity=job.activity and event->>'tipo' in('ASISTENCIA','EVALUACION','RECONOCIMIENTO')),'[]'::jsonb)));
 end loop;
 return out;
end$$;
revoke all on function mc_private.worker_jobs_base(text,integer) from public,anon,authenticated;

-- 5. Encuestas públicas: FOR UPDATE en tope de 500 respuestas y filtrado estricto de claves JSONB.
create or replace function public.mc_surveys(p_action text,p jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
#variable_conflict use_variable
declare
 c mc_private.settings%rowtype;
 u jsonb;
 uid text:=p->>'uid';
 v_now timestamptz:=coalesce((p->>'now')::timestamptz,now());
 v_areas jsonb;
 v_survey mc_private.surveys%rowtype;
 v_code text;
 v_status text;
 v_q jsonb;
 v_qid text;
 v_qtype text;
 v_val jsonb;
 v_resp_count integer;
 v_clean_answers jsonb:='{}'::jsonb;
begin
 if p_action='public_get' then
  v_code:=trim(coalesce(p->>'code',''));
  select * into v_survey from mc_private.surveys where public_code=v_code;
  if v_survey.id is null or v_survey.status='draft' then
   raise exception using errcode='PT409',message='Cuestionario no disponible.';
  end if;
  if v_survey.status='closed' then
   return jsonb_build_object('ok',true,'closed',true,'survey',jsonb_build_object(
    'title',v_survey.title,'activity',v_survey.activity,'categoria',v_survey.categoria,'equipo',v_survey.equipo,'status',v_survey.status
   ));
  end if;
  return jsonb_build_object('ok',true,'closed',false,'survey',jsonb_build_object(
   'title',v_survey.title,'description',v_survey.description,'activity',v_survey.activity,
   'categoria',v_survey.categoria,'equipo',v_survey.equipo,'questions',v_survey.questions,'status',v_survey.status
  ));
 end if;

 if p_action='public_submit' then
  v_code:=trim(coalesce(p->>'code',''));
  select * into v_survey from mc_private.surveys where public_code=v_code for update;
  if v_survey.id is null or v_survey.status<>'active' then
   raise exception using errcode='PT409',message='Este cuestionario ya no recibe respuestas.';
  end if;
  select count(*) into v_resp_count from mc_private.survey_responses where survey_id=v_survey.id;
  if v_resp_count>=500 then
   raise exception using errcode='PT409',message='Este cuestionario alcanzó el límite de respuestas.';
  end if;
  for v_q in select * from jsonb_array_elements(coalesce(v_survey.questions,'[]'::jsonb)) loop
   v_qid:=v_q->>'id';
   v_qtype:=v_q->>'type';
   v_val:=coalesce(p->'answers','{}'::jsonb)->v_qid;
   if coalesce((v_q->>'required')::boolean,false) and (
    v_val is null or jsonb_typeof(v_val)='null'
    or (jsonb_typeof(v_val)='string' and btrim(v_val#>>'{}')='')
    or (jsonb_typeof(v_val)='array' and jsonb_array_length(v_val)=0)
   ) then
    raise exception using errcode='22023',message='Respondé las preguntas obligatorias.';
   end if;
   if v_val is not null and jsonb_typeof(v_val)<>'null' then
    if v_qtype='scale' then
     if jsonb_typeof(v_val)<>'number' or (v_val#>>'{}') !~ '^[1-5]$' then
      raise exception using errcode='22023',message='Valor de escala inválido.';
     end if;
    elsif v_qtype='single' then
     if jsonb_typeof(v_val)<>'string' or (btrim(v_val#>>'{}')<>'' and not (coalesce(v_q->'options','[]'::jsonb) ? (v_val#>>'{}'))) then
      raise exception using errcode='22023',message='Opción inválida.';
     end if;
    elsif v_qtype='multi' then
     if jsonb_typeof(v_val)<>'array' or exists(select 1 from jsonb_array_elements_text(v_val) as opt where not (coalesce(v_q->'options','[]'::jsonb) ? opt)) then
      raise exception using errcode='22023',message='Opción múltiple inválida.';
     end if;
    elsif v_qtype='text' then
     if jsonb_typeof(v_val)<>'string' then
      raise exception using errcode='22023',message='Respuesta de texto inválida.';
     end if;
    end if;
    v_clean_answers:=v_clean_answers||jsonb_build_object(v_qid,v_val);
   end if;
  end loop;
  insert into mc_private.survey_responses(survey_id,answers,submitted_at)
  values(v_survey.id,v_clean_answers,v_now);
  perform mc_private.surveys_enqueue_outbox(v_survey.activity,v_now);
  return jsonb_build_object('ok',true);
 end if;

 select * into strict c from mc_private.settings where id;
 select record into u from mc_private.users where mc_private.users.uid=uid for share;
 if u is null or u->>'status'<>'activo' or (u->>'expiresAt' is not null and (u->>'expiresAt')::timestamptz<=v_now) then
  raise exception using errcode='42501',message='Tu acceso está pendiente, suspendido o vencido.';
 end if;
 if uid<>c.owner_uid and u->>'rol' not in ('Coordinación','Dirección UGI') then
  raise exception using errcode='42501',message='Este módulo requiere autorización de Coordinación o Dirección.';
 end if;
 v_areas:=case when uid=c.owner_uid then c.areas else coalesce(u->'areas','[]'::jsonb) end;

 if p_action='create' then
  if not (v_areas ? (p->>'activity')) then
   raise exception using errcode='42501',message='No tenés acceso a esa actividad.';
  end if;
  v_code:=substr(replace(gen_random_uuid()::text,'-',''),1,12);
  v_status:=coalesce(nullif(p->>'status',''),'active');
  if v_status not in ('draft','active') then v_status:='active'; end if;
  insert into mc_private.surveys(public_code,activity,categoria,equipo,title,description,questions,status,created_by,created_at,updated_at)
  values(
   v_code,
   p->>'activity',
   trim(coalesce(p->>'categoria','')),
   trim(coalesce(p->>'equipo','')),
   left(trim(p->>'title'),120),
   left(trim(coalesce(p->>'description','')),400),
   coalesce(p->'questions','[]'::jsonb),
   v_status,
   uid,
   v_now,
   v_now
  ) returning * into v_survey;
  perform mc_private.surveys_enqueue_outbox(v_survey.activity,v_now);
  return jsonb_build_object('ok',true,'survey',to_jsonb(v_survey));
 end if;

 if p_action='set_status' then
  select * into v_survey from mc_private.surveys where id=p->>'surveyId' for update;
  if v_survey.id is null then raise exception using errcode='PT409',message='Cuestionario inexistente.'; end if;
  if not (v_areas ? v_survey.activity) then raise exception using errcode='42501',message='No tenés acceso a esa actividad.'; end if;
  v_status:=p->>'status';
  if v_status not in ('draft','active','closed') then raise exception using errcode='PT409',message='Estado inválido.'; end if;
  update mc_private.surveys set status=v_status,updated_at=v_now where id=v_survey.id returning * into v_survey;
  perform mc_private.surveys_enqueue_outbox(v_survey.activity,v_now);
  return jsonb_build_object('ok',true,'survey',to_jsonb(v_survey));
 end if;

 if p_action='list' then
  return jsonb_build_object(
   'ok',true,
   'surveys',coalesce((
    select jsonb_agg(
     to_jsonb(s) || jsonb_build_object(
      'responseCount',(select count(*) from mc_private.survey_responses sr where sr.survey_id=s.id),
      'responses',coalesce((
       select jsonb_agg(sr.answers order by sr.submitted_at desc)
       from mc_private.survey_responses sr
       where sr.survey_id=s.id
      ),'[]'::jsonb)
     )
     order by s.created_at desc
    )
    from mc_private.surveys s
    where v_areas ? s.activity
      and (nullif(p->>'activity','') is null or s.activity=p->>'activity')
   ),'[]'::jsonb)
  );
 end if;

 raise exception 'Acción de cuestionarios desconocida.';
end$$;

-- 6. Notices: claimed_at y recuperación automática de envíos colgados tras 15 minutos.
alter table mc_private.notices add column if not exists claimed_at timestamptz;

create or replace function mc_private.source_tasks(p_secret text,p_result jsonb default null) returns jsonb language plpgsql security definer set search_path='' as $$
#variable_conflict use_variable
declare
 c mc_private.maintenance%rowtype;
 s mc_private.settings%rowtype;
 approvals jsonb:='[]'::jsonb;
 weekly_alerts jsonb:='[]'::jsonb;
begin
 perform mc_private.source_auth(p_secret);
 select * into strict s from mc_private.settings where id;
 select * into strict c from mc_private.maintenance where id for update;
 update mc_private.notices set status='review' where status='sending' and claimed_at<now()-interval '15 minutes';
 if p_result is not null then
  if p_result->>'exportNonce'=c.export_nonce then
   update mc_private.maintenance set export_report=p_result->'export',export_ack=case when p_result#>>'{export,ok}'='true' then c.export_nonce else export_ack end where id;
  end if;
  if p_result->'backup' is not null then update mc_private.maintenance set backup_report=p_result->'backup',backup_requested=false where id;end if;
  if p_result->'approvalSent' is not null then update mc_private.access_notices set sent_at=now(),status='sent' where status='sending' and id::text in(select jsonb_array_elements_text(p_result->'approvalSent'));end if;
  if p_result->'approvalReview' is not null then update mc_private.access_notices set status='review' where status='sending' and id::text in(select jsonb_array_elements_text(p_result->'approvalReview'));end if;
  if p_result->>'approvalClaim' is not null then
   update mc_private.access_notices set status='review' where status='sending' and claimed_at<now()-interval '15 minutes';
   update mc_private.access_notices n set status='cancelled' where n.status='pending' and not exists(select 1 from mc_private.users u where u.uid=n.uid and u.record->>'status'='activo' and u.record->>'version'=n.authorization_version and (u.record->>'expiresAt' is null or (u.record->>'expiresAt')::timestamptz>now()) and jsonb_array_length(u.record->'areas')>0);
   with candidates as (
    select n.id,u.record from mc_private.access_notices n join mc_private.users u on u.uid=n.uid
    where n.status='pending' and u.record->>'status'='activo' and u.record->>'version'=n.authorization_version
     and coalesce(u.record->>'email','')~'^[^[:space:]@,;<>]+@[^[:space:]@,;<>]+[.][^[:space:]@,;<>]+$'
     and (u.record->>'expiresAt' is null or (u.record->>'expiresAt')::timestamptz>now())
     and jsonb_array_length(u.record->'areas')>0 and s.mode='ready'
    order by n.created_at,n.id limit greatest(0,least((p_result->>'approvalClaim')::integer,10)) for update of n skip locked
   ), claimed as (
    update mc_private.access_notices n set status='sending',claimed_at=now() from candidates x where n.id=x.id
    returning n.id,x.record
   ) select coalesce(jsonb_agg(jsonb_build_object('id',id,'nombre',record->>'nombre','email',record->>'email','rol',record->>'rol','areas',record->'areas','expiresAt',record->'expiresAt')),'[]'::jsonb) into approvals from claimed;
  end if;
  if p_result->'weeklySent' is not null then update mc_private.weekly_alerts set sent_at=now(),status='sent' where status='sending' and id::text in(select jsonb_array_elements_text(p_result->'weeklySent'));end if;
  if p_result->'weeklyReview' is not null then update mc_private.weekly_alerts set status='review' where status='sending' and id::text in(select jsonb_array_elements_text(p_result->'weeklyReview'));end if;
  if p_result->>'weeklyClaim' is not null then
   perform mc_private.queue_weekly_alerts();
   update mc_private.weekly_alerts set status='review' where status='sending' and claimed_at<now()-interval '15 minutes';
   update mc_private.weekly_alerts w set status='cancelled'
   where w.status='pending'
     and not exists(
      select 1 from mc_private.users u
      where u.uid=w.coordinator_uid
        and u.record->>'rol'='Coordinación'
        and u.record->>'status'='activo'
        and (u.record->>'expiresAt' is null or (u.record->>'expiresAt')::timestamptz>now())
        and u.record->'areas' ? w.activity
     );
   with candidates as (
    select w.id,w.activity,w.week_key,w.missing_groups,u.record
    from mc_private.weekly_alerts w join mc_private.users u on u.uid=w.coordinator_uid
    where w.status='pending'
      and u.record->>'rol'='Coordinación'
      and u.record->>'status'='activo'
      and (u.record->>'expiresAt' is null or (u.record->>'expiresAt')::timestamptz>now())
      and u.record->'areas' ? w.activity
      and coalesce(u.record->>'email','')~'^[^[:space:]@,;<>]+@[^[:space:]@,;<>]+[.][^[:space:]@,;<>]+$'
      and s.mode='ready'
    order by w.created_at,w.id limit greatest(0,least((p_result->>'weeklyClaim')::integer,10)) for update of w skip locked
   ), claimed as (
    update mc_private.weekly_alerts w set status='sending',claimed_at=now(),recipient_email=x.record->>'email' from candidates x where w.id=x.id
    returning w.id,x.activity,x.week_key,x.missing_groups,x.record
   ) select coalesce(jsonb_agg(jsonb_build_object('id',id,'activity',activity,'weekKey',week_key,'missingGroups',missing_groups,'nombre',record->>'nombre','email',record->>'email')),'[]'::jsonb) into weekly_alerts from claimed;
  end if;
  if p_result->'claim' is not null then update mc_private.notices set status='sending',claimed_at=now() where status='pending' and uid in(select jsonb_array_elements_text(p_result->'claim'));end if;
  if p_result->'review' is not null then update mc_private.notices set status='review' where uid in(select jsonb_array_elements_text(p_result->'review'));end if;
  if p_result->'sent' is not null then update mc_private.notices set sent_at=now(),status='sent' where uid in(select jsonb_array_elements_text(p_result->'sent'));end if;
 end if;
 return jsonb_build_object('approvals',approvals,'weeklyAlerts',weekly_alerts,'freeze',c.freeze_source,'exportNonce',c.export_nonce,'exportAck',c.export_ack,'mode',s.mode,'ownerEmail',(select record->>'email' from mc_private.users where uid=s.owner_uid),'notices',coalesce((select jsonb_agg(jsonb_build_object('uid',n.uid,'nombre',u.record->>'nombre','email',u.record->>'email')) from mc_private.notices n join mc_private.users u using(uid) where n.sent_at is null and n.status='pending'),'[]'::jsonb),'backupRequested',(select backup_requested from mc_private.maintenance where id),'backup',coalesce((select backup_report from mc_private.maintenance where id),'null'::jsonb));
end$$;

-- 7. Inteligencia: excluir personas inactivas explícitas en padrón y alinear filtro de counts.
create or replace function mc_private.inteligencia_scan(p_uid text,p_activity text,p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path='' as $$
#variable_conflict use_variable
declare
 c mc_private.settings%rowtype;
 u jsonb;
 a mc_private.activities%rowtype;
 v_today date;
 v_upserted integer:=0;
 v_survey_upserted integer:=0;
begin
 select * into strict c from mc_private.settings where id;
 select record into u from mc_private.users where uid=p_uid for share;
 if u is null or u->>'status'<>'activo' or (u->>'expiresAt' is not null and (u->>'expiresAt')::timestamptz<=p_now) then
  raise exception using errcode='42501',message='Tu acceso está pendiente, suspendido o vencido.';
 end if;
 if p_uid<>c.owner_uid and u->>'rol' not in ('Coordinación','Dirección UGI') then
  raise exception using errcode='42501',message='Este módulo requiere autorización de Coordinación o Dirección.';
 end if;
 select * into a from mc_private.activities where name=p_activity for share;
 if a.name is null or not a.enabled then
  raise exception using errcode='PT409',message='Actividad no habilitada.';
 end if;
 if p_uid<>c.owner_uid and u->>'rol'<>'Dirección UGI' and not (coalesce(u->'areas','[]'::jsonb)?p_activity) then
  raise exception using errcode='42501',message='No tenés acceso a esa actividad.';
 end if;

 perform mc_private.inteligencia_escalate(p_now);
 v_today:=(p_now at time zone 'America/Argentina/Buenos_Aires')::date;

 with inactive_players as (
  select distinct coalesce(nullif(trim(r.elem->>'id'),''),coalesce(r.elem->>'jugador','')) as jugador_id
  from mc_private.records s
  cross join lateral jsonb_array_elements(coalesce(s.data->'rows','[]'::jsonb)) as r(elem)
  where s.activity=p_activity and s.kind='padron'
    and (r.elem->>'activo')='false'
 ),
 att as (
  select
   coalesce(nullif(trim(r.elem->>'categoria'),''),'Sin categoría') as categoria,
   coalesce(nullif(trim(r.elem->>'equipo'),''),'General') as equipo,
   coalesce(nullif(trim(r.elem->>'jugadorId'),''),coalesce(r.elem->>'jugador','')) as jugador_id,
   coalesce(r.elem->>'jugador','') as jugador,
   (r.elem->>'fecha')::date as fecha,
   coalesce(r.elem->>'estado','') as estado,
   left(coalesce(r.elem->>'estado',''),1) as code
  from mc_private.records s
  cross join lateral jsonb_array_elements(coalesce(s.data->'rows','[]'::jsonb)) as r(elem)
  where s.activity=p_activity and s.kind='asistencia'
    and (r.elem->>'fecha') ~ '^\d{4}-\d{2}-\d{2}$'
    and (r.elem->>'fecha') between to_char(v_today - 45,'YYYY-MM-DD') and to_char(v_today,'YYYY-MM-DD')
 ),
 drop_alerts as (
  select
   categoria,equipo,
   count(*) filter (where code in ('P','T','A') and fecha >= v_today - 13) as recent_reg,
   count(*) filter (where code in ('P','T') and fecha >= v_today - 13) as recent_pres,
   count(*) filter (where code in ('P','T','A') and fecha < v_today - 13 and fecha >= v_today - 41) as base_reg,
   count(*) filter (where code in ('P','T') and fecha < v_today - 13 and fecha >= v_today - 41) as base_pres
  from att
  group by categoria,equipo
 ),
 drop_cases as (
  select
   p_activity||'|CAIDA_ASISTENCIA|'||categoria||'|'||equipo as case_key,
   p_activity as activity,categoria,equipo,'CAIDA_ASISTENCIA' as rule_code,
   case when (recent_pres*100.0/recent_reg) < 50 or (base_reg >= 4 and (base_pres*100.0/base_reg) - (recent_pres*100.0/recent_reg) >= 30) then 'alta' else 'media' end as severity,
   'Caída de asistencia en '||categoria||' · '||equipo as title,
   'Asistencia reciente '||round(recent_pres*100.0/recent_reg,1)||'% ('||recent_reg||' reg.)'||
   case when base_reg>=4 then ' frente a '||round(base_pres*100.0/base_reg,1)||'% en las 4 semanas previas.' else '.' end as summary,
   jsonb_build_object(
    'recentPct',round(recent_pres*100.0/recent_reg,1),
    'recentReg',recent_reg,
    'baselinePct',case when base_reg>=4 then round(base_pres*100.0/base_reg,1) else null end,
    'baselineReg',base_reg
   ) as metrics
  from drop_alerts
  where recent_reg >= 2
    and ((base_reg >= 4 and (recent_pres*100.0/recent_reg) <= (base_pres*100.0/base_reg) - 20)
         or (recent_pres*100.0/recent_reg) < 60)
 ),
 ordered_att as (
  select
   categoria,equipo,jugador_id,jugador,code,
   row_number() over (partition by categoria,equipo,jugador_id order by fecha desc) as rn
  from att
  where code in ('P','T','A') and jugador_id <> ''
    and not exists(select 1 from inactive_players ip where ip.jugador_id=att.jugador_id)
 ),
 consec_players as (
  select
   categoria,equipo,jugador_id,max(jugador) as jugador,
   coalesce(min(case when code <> 'A' then rn end) - 1, count(*)) as streak
  from ordered_att
  group by categoria,equipo,jugador_id
  having coalesce(min(case when code <> 'A' then rn end) - 1, count(*)) >= 3
 ),
 consec_cases as (
  select
   p_activity||'|AUSENCIAS_CONSECUTIVAS|'||categoria||'|'||equipo as case_key,
   p_activity as activity,categoria,equipo,'AUSENCIAS_CONSECUTIVAS' as rule_code,
   case when count(*) >= 3 or max(streak) >= 5 then 'alta' else 'media' end as severity,
   count(*)||' integrante(s) con 3+ ausencias seguidas en '||categoria||' · '||equipo as title,
   'Se detectaron '||count(*)||' integrante(s) con al menos 3 ausencias consecutivas en los últimos 45 días.' as summary,
   jsonb_build_object(
    'count',count(*),
    'maxStreak',max(streak),
    'jugadores',jsonb_agg(jsonb_build_object('nombre',jugador,'racha',streak) order by streak desc, jugador)
   ) as metrics
  from consec_players
  group by categoria,equipo
 ),
 sem_agg as (
  select
   categoria,equipo,
   count(*) filter (where estado ~ 'Sem:[VAR]') as observados,
   count(*) filter (where estado ~ 'Sem:A') as amarillo,
   count(*) filter (where estado ~ 'Sem:R') as rojo
  from att
  where fecha >= v_today - 20
  group by categoria,equipo
 ),
 sem_cases as (
  select
   p_activity||'|SEMAFORO_ALERTA|'||categoria||'|'||equipo as case_key,
   p_activity as activity,categoria,equipo,'SEMAFORO_ALERTA' as rule_code,
   case when rojo >= 2 or (rojo*100.0/observados) >= 35 then 'alta' else 'media' end as severity,
   'Alerta de semáforo en '||categoria||' · '||equipo as title,
   (amarillo+rojo)||' observaciones amarillas/rojas sobre '||observados||' en los últimos 21 días (🟡'||amarillo||' 🔴'||rojo||').' as summary,
   jsonb_build_object('observados',observados,'amarillo',amarillo,'rojo',rojo) as metrics
  from sem_agg
  where observados >= 3 and ((amarillo+rojo)*100.0/observados >= 50 or rojo >= 2)
 ),
 all_detected as (
  select * from drop_cases
  union all
  select * from consec_cases
  union all
  select * from sem_cases
 ),
 upserted as (
  insert into mc_private.inteligencia_cases(
   case_key,activity,categoria,equipo,rule_code,severity,title,summary,metrics,
   status,opened_at,due_at,updated_at
  )
  select
   d.case_key,d.activity,d.categoria,d.equipo,d.rule_code,d.severity,d.title,d.summary,d.metrics,
   'abierta',p_now,p_now + interval '48 hours',p_now
  from all_detected d
  on conflict (case_key) where status in ('abierta','en_revision','intervenida','escalada')
  do update set
   severity=excluded.severity,
   title=excluded.title,
   summary=excluded.summary,
   metrics=excluded.metrics,
   updated_at=p_now
  returning id
 )
 select count(*) into v_upserted from upserted;

 if to_regclass('mc_private.surveys') is not null then
  execute $q$
   with scale_vals as (
    select
     s.id,
     s.activity,
     trim(coalesce(s.categoria,'')) as categoria,
     trim(coalesce(s.equipo,'')) as equipo,
     s.title,
     (sr.answers->>(q.elem->>'id'))::numeric as val,
     sr.id as resp_id
    from mc_private.surveys s
    join mc_private.survey_responses sr on sr.survey_id=s.id
    cross join lateral jsonb_array_elements(coalesce(s.questions,'[]'::jsonb)) q(elem)
    where s.activity=$1
      and s.status in ('active','closed')
      and q.elem->>'type'='scale'
      and coalesce(sr.answers->>(q.elem->>'id'),'') ~ '^[1-5](?:\.0+)?$'
   ),
   survey_agg as (
    select
     id as survey_id,
     activity,
     max(categoria) as categoria,
     max(equipo) as equipo,
     max(title) as title,
     count(distinct resp_id) as resp_count,
     round(avg(val),2) as avg_scale,
     count(*) filter (where val <= 2) as low_count
    from scale_vals
    group by id, activity
    having avg(val) < 3.2 or count(*) filter (where val <= 2) >= 2
   ),
   survey_upserted as (
    insert into mc_private.inteligencia_cases(
     case_key,activity,categoria,equipo,rule_code,severity,title,summary,metrics,
     status,opened_at,due_at,updated_at
    )
    select
     sa.activity||'|CUESTIONARIO_ALERTA|'||sa.survey_id,
     sa.activity,
     sa.categoria,
     sa.equipo,
     'CUESTIONARIO_ALERTA',
     case when sa.avg_scale < 2.5 or sa.low_count >= 3 then 'alta' else 'media' end,
     'Señal en cuestionario: '||sa.title,
     'Promedio de escala '||sa.avg_scale||' / 5 en '||sa.resp_count||' respuesta(s) ('||sa.low_count||' valoración(es) baja(s) ≤ 2).',
     jsonb_build_object('surveyId',sa.survey_id,'responseCount',sa.resp_count,'avgScale',sa.avg_scale,'lowCount',sa.low_count),
     'abierta',$2,$2 + interval '48 hours',$2
    from survey_agg sa
    on conflict (case_key) where status in ('abierta','en_revision','intervenida','escalada')
    do update set
     severity=excluded.severity,
     title=excluded.title,
     summary=excluded.summary,
     metrics=excluded.metrics,
     updated_at=$2
    returning id
   )
   select count(*) from survey_upserted
  $q$ into v_survey_upserted using p_activity, p_now;
 end if;

 return jsonb_build_object(
  'ok',true,
  'activity',p_activity,
  'upserted',coalesce(v_upserted,0) + coalesce(v_survey_upserted,0),
  'cases',coalesce((
   select jsonb_agg(to_jsonb(ic) order by
    case ic.status when 'escalada' then 0 when 'abierta' then 1 when 'en_revision' then 2 when 'intervenida' then 3 else 4 end,
    ic.updated_at desc)
   from mc_private.inteligencia_cases ic
   where ic.activity=p_activity
     and ic.status in ('abierta','en_revision','intervenida','escalada')
  ),'[]'::jsonb)
 );
end$$;

create or replace function public.mc_inteligencia(p_action text,p jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
#variable_conflict use_variable
declare
 c mc_private.settings%rowtype;
 u jsonb;
 uid text:=p->>'uid';
 v_now timestamptz:=coalesce((p->>'now')::timestamptz,now());
 v_areas jsonb;
 v_case mc_private.inteligencia_cases%rowtype;
 v_cfg mc_private.inteligencia_config%rowtype;
 v_cases jsonb:='[]'::jsonb;
 v_surveys jsonb:='[]'::jsonb;
 v_case_id text;
 v_next text;
 v_note text;
 v_entry jsonb;
begin
 select * into strict c from mc_private.settings where id;
 select record into u from mc_private.users where mc_private.users.uid=uid for share;
 if u is null or u->>'status'<>'activo' or (u->>'expiresAt' is not null and (u->>'expiresAt')::timestamptz<=v_now) then
  raise exception using errcode='42501',message='Tu acceso está pendiente, suspendido o vencido.';
 end if;
 if uid<>c.owner_uid and u->>'rol' not in ('Coordinación','Dirección UGI') then
  raise exception using errcode='42501',message='Este módulo requiere autorización de Coordinación o Dirección.';
 end if;

 v_areas:=case when uid=c.owner_uid then c.areas else coalesce(u->'areas','[]'::jsonb) end;

 if p_action='scan' then
  return mc_private.inteligencia_scan(uid,p->>'activity',v_now);
 end if;

 if p_action='list' then
  perform mc_private.inteligencia_escalate(v_now);
  return jsonb_build_object(
   'ok',true,
   'generatedAt',v_now,
   'aiConfigured',exists(select 1 from mc_private.inteligencia_config where id and length(trim(api_key))>0),
   'cases',coalesce((
    select jsonb_agg(to_jsonb(ic) order by
     case ic.status when 'escalada' then 0 when 'abierta' then 1 when 'en_revision' then 2 when 'intervenida' then 3 else 4 end,
     ic.updated_at desc)
    from mc_private.inteligencia_cases ic
    where v_areas ? ic.activity
      and (coalesce(jsonb_typeof(p->'activities'),'null')='null' or p->'activities' ? ic.activity)
      and (nullif(p->>'status','') is null
           or (p->>'status'='activas' and ic.status in ('abierta','en_revision','intervenida','escalada'))
           or ic.status = p->>'status')
   ),'[]'::jsonb),
   'counts',(
    select jsonb_build_object(
     'abierta',count(*) filter (where status='abierta'),
     'en_revision',count(*) filter (where status='en_revision'),
     'intervenida',count(*) filter (where status='intervenida'),
     'escalada',count(*) filter (where status='escalada'),
     'resuelta',count(*) filter (where status='resuelta')
    )
    from mc_private.inteligencia_cases ic
    where v_areas ? ic.activity
      and (coalesce(jsonb_typeof(p->'activities'),'null')='null' or p->'activities' ? ic.activity)
   ),
   'ruleCounts',(
    select jsonb_build_object(
     'CAIDA_ASISTENCIA',count(*) filter (where rule_code='CAIDA_ASISTENCIA'),
     'AUSENCIAS_CONSECUTIVAS',count(*) filter (where rule_code='AUSENCIAS_CONSECUTIVAS'),
     'SEMAFORO_ALERTA',count(*) filter (where rule_code='SEMAFORO_ALERTA'),
     'CUESTIONARIO_ALERTA',count(*) filter (where rule_code='CUESTIONARIO_ALERTA')
    )
    from mc_private.inteligencia_cases ic
    where v_areas ? ic.activity
      and (coalesce(jsonb_typeof(p->'activities'),'null')='null' or p->'activities' ? ic.activity)
      and status in ('abierta','en_revision','intervenida','escalada')
   )
  );
 end if;

 if p_action='ai_context' then
  perform mc_private.inteligencia_escalate(v_now);
  select * into v_cfg from mc_private.inteligencia_config where id;
  v_case_id:=nullif(trim(coalesce(p->>'caseId','')),'');
  if v_case_id is not null then
   select * into v_case from mc_private.inteligencia_cases where id=v_case_id;
   if v_case.id is null then
    raise exception using errcode='PT409',message='Caso inexistente.';
   end if;
   if not (v_areas ? v_case.activity) then
    raise exception using errcode='42501',message='No tenés acceso a esa actividad.';
   end if;
   v_cases:=jsonb_build_array(to_jsonb(v_case));
  else
   v_cases:=coalesce((
    select jsonb_agg(to_jsonb(ic) order by
     case ic.status when 'escalada' then 0 when 'abierta' then 1 when 'en_revision' then 2 when 'intervenida' then 3 else 4 end,
     ic.updated_at desc)
    from mc_private.inteligencia_cases ic
    where v_areas ? ic.activity
      and (coalesce(jsonb_typeof(p->'activities'),'null')='null' or p->'activities' ? ic.activity)
      and ic.status in ('abierta','en_revision','intervenida','escalada')
   ),'[]'::jsonb);
  end if;
  if to_regclass('mc_private.surveys') is not null then
   execute $q$
    select coalesce((
     select jsonb_agg(
      to_jsonb(s) || jsonb_build_object(
       'responseCount',(select count(*) from mc_private.survey_responses sr where sr.survey_id=s.id),
       'responses',coalesce((
        select jsonb_agg(sr.answers order by sr.submitted_at desc)
        from (
         select answers, submitted_at
         from mc_private.survey_responses
         where survey_id=s.id
         order by submitted_at desc
         limit 50
        ) sr
       ),'[]'::jsonb)
      )
      order by s.created_at desc
     )
     from mc_private.surveys s
     where $1 ? s.activity
       and s.status in ('active','closed')
       and ($2 is null or s.activity=$2)
       and (coalesce(jsonb_typeof($3),'null')='null' or $3 ? s.activity)
    ),'[]'::jsonb)
   $q$ into v_surveys using v_areas, case when v_case_id is not null then v_case.activity else null end, p->'activities';
  end if;
  return jsonb_build_object(
   'ok',true,
   'apiKey',coalesce(v_cfg.api_key,''),
   'model',coalesce(nullif(v_cfg.model,''),'gemini-2.5-flash'),
   'cases',v_cases,
   'surveys',coalesce(v_surveys,'[]'::jsonb)
  );
 end if;

 if p_action='set_ai_key' then
  if uid<>c.owner_uid then
   raise exception using errcode='42501',message='Sólo el propietario configura la clave de IA.';
  end if;
  insert into mc_private.inteligencia_config(id,api_key,model,updated_at)
  values(
   true,
   trim(coalesce(p->>'apiKey','')),
   coalesce(nullif(trim(p->>'model'),''),'gemini-2.5-flash'),
   v_now
  )
  on conflict (id) do update set
   api_key=excluded.api_key,
   model=excluded.model,
   updated_at=v_now;
  return jsonb_build_object('ok',true,'aiConfigured',length(trim(coalesce(p->>'apiKey','')))>0);
 end if;

 if p_action='update' then
  select * into v_case from mc_private.inteligencia_cases where id=p->>'caseId' for update;
  if v_case.id is null then
   raise exception using errcode='PT409',message='Caso inexistente.';
  end if;
  if not (v_areas ? v_case.activity) then
   raise exception using errcode='42501',message='No tenés acceso a esa actividad.';
  end if;
  v_next:=p->>'status';
  if v_next not in ('abierta','en_revision','intervenida','resuelta') then
   raise exception using errcode='PT409',message='Estado de caso inválido.';
  end if;
  v_note:=left(trim(coalesce(p->>'note','')),500);
  v_entry:=jsonb_build_object(
   'at',v_now,
   'uid',uid,
   'autor',coalesce(u->>'nombre',''),
   'rol',coalesce(u->>'rol',''),
   'action',v_next,
   'note',v_note
  );
  update mc_private.inteligencia_cases
  set status=v_next,
      resolved_at=case when v_next='resuelta' then v_now else null end,
      updated_at=v_now,
      updated_by=uid,
      notes=coalesce(notes,'[]'::jsonb)||jsonb_build_array(v_entry)
  where id=v_case.id
  returning * into v_case;
  return jsonb_build_object('ok',true,'case',to_jsonb(v_case));
 end if;

 raise exception 'Acción de Inteligencia desconocida.';
end$$;

-- 8. Competencia: no incluir snapshot completo en list y actualizar metadatos editados en save.
create or replace function public.mc_competencia(p_action text,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
DECLARE
 c jsonb:=p->'competition'; existing mc_private.mc_competitions%rowtype; saved mc_private.mc_competitions%rowtype;
 settings mc_private.settings%rowtype; actor jsonb; cid uuid; item jsonb; result jsonb;
BEGIN
 SELECT * INTO STRICT settings FROM mc_private.settings WHERE id;
 SELECT record INTO actor FROM mc_private.users WHERE uid=p->>'uid' FOR SHARE;
 IF (p->>'uid') IS DISTINCT FROM settings.owner_uid OR (actor->>'status') IS DISTINCT FROM 'activo'
 OR (actor->>'expiresAt')::timestamptz<=now() THEN
 RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Acceso exclusivo del propietario.'; END IF;
 IF p_action='list' THEN
 RETURN jsonb_build_object('ok',true,'items',(SELECT coalesce(jsonb_agg(jsonb_build_object(
  'id',t.id,'activity_id',t.activity_id,'revision',t.revision,'category',t.category,'date_ar',t.date_ar,
  'mode',t.mode,'archetype',t.archetype,'opponent_or_event',t.opponent_or_event,'is_home',t.is_home,
  'status',t.status,'score_muni',t.score_muni,'score_rival',t.score_rival,'fair_play_ugi',t.fair_play_ugi,
  'fair_play_note',t.fair_play_note,'summary_json',t.summary_json-'snapshot','created_by',t.created_by,
  'created_at',t.created_at,'updated_at',t.updated_at
 ) ORDER BY date_ar DESC),'[]') FROM
 (SELECT * FROM mc_private.mc_competitions ORDER BY date_ar DESC LIMIT 50) t));
 ELSIF p_action='detail' THEN
 cid:=(p->>'id')::uuid;
 SELECT to_jsonb(t) INTO result FROM mc_private.mc_competitions t WHERE id=cid;
 IF result IS NULL THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Competencia inexistente.'; END IF;
 RETURN jsonb_build_object('ok',true,'competition',result,
 'roster',(SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY player_name),'[]') FROM mc_private.mc_competition_roster t WHERE competition_id=cid),
 'events',(SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY seq_order),'[]') FROM mc_private.mc_competition_events t WHERE competition_id=cid));
 ELSIF p_action IS DISTINCT FROM 'save' THEN
 RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Acción inválida.';
 END IF;
 IF settings.mode<>'ready' THEN RAISE EXCEPTION USING ERRCODE='PT409',MESSAGE='Muni360 está en mantenimiento.'; END IF;
 cid:=(c->>'id')::uuid;
 PERFORM pg_advisory_xact_lock(hashtextextended('competencia:'||cid::text,0));
 SELECT * INTO existing FROM mc_private.mc_competitions WHERE id=cid FOR UPDATE;
 IF FOUND AND existing.summary_json->'snapshot'=jsonb_build_object('competition',c,'roster',p->'roster','events',p->'events') THEN
 RETURN jsonb_build_object('ok',true,'id',cid,'revision',existing.revision); END IF;
 IF existing.id IS NOT NULL AND (existing.revision<>(c->>'revision')::bigint OR existing.status='final')
 OR existing.id IS NULL AND (c->>'revision')::bigint<>0 THEN
 RAISE EXCEPTION USING ERRCODE='PT409',MESSAGE='La competencia cambió o ya está finalizada. Recargá el historial.'; END IF;
 INSERT INTO mc_private.mc_competitions(id,activity_id,category,date_ar,mode,archetype,opponent_or_event,status,score_muni,score_rival,fair_play_ugi,summary_json,created_by,revision)
 VALUES(cid,c->>'activity_id',c->>'category',(c->>'date_ar')::timestamptz,c->>'mode',c->>'archetype',c->>'opponent_or_event',c->>'status',(c->>'score_muni')::int,(c->>'score_rival')::int,(c->>'fair_play_ugi')::boolean,
 (c->'summary_json')||jsonb_build_object('snapshot',jsonb_build_object('competition',c,'roster',p->'roster','events',p->'events')),p->>'uid',1)
 ON CONFLICT(id) DO UPDATE SET
  activity_id=excluded.activity_id,
  category=excluded.category,
  date_ar=excluded.date_ar,
  mode=excluded.mode,
  opponent_or_event=excluded.opponent_or_event,
  status=excluded.status,
  score_muni=excluded.score_muni,
  score_rival=excluded.score_rival,
  fair_play_ugi=excluded.fair_play_ugi,
  summary_json=excluded.summary_json,
  updated_at=now(),
  revision=mc_private.mc_competitions.revision+1
 RETURNING * INTO saved;
 DELETE FROM mc_private.mc_competition_events WHERE competition_id=cid;
 DELETE FROM mc_private.mc_competition_roster WHERE competition_id=cid;
 FOR item IN SELECT value FROM jsonb_array_elements(p->'roster') LOOP
 INSERT INTO mc_private.mc_competition_roster(competition_id,player_id,player_name) VALUES(cid,item->>'player_id',item->>'player_name'); END LOOP;
 INSERT INTO mc_private.mc_competition_events(competition_id,player_id,player_name,side,action_code,action_label,points_delta,period,seq_order,meta_json)
 SELECT cid,e->>'player_id',e->>'player_name',e->>'side',e->>'action_code',e->>'action_label',(e->>'points_delta')::int,e->>'period',ord::int,e->'meta_json'
 FROM jsonb_array_elements(p->'events') WITH ORDINALITY AS entries(e,ord);
 RETURN jsonb_build_object('ok',true,'id',cid,'revision',saved.revision);
END $$;

-- 9. updateUser: podar teams de actividades retiradas de areas.
create or replace function mc_private.service(p_action text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
#variable_conflict use_variable
declare c mc_private.settings%rowtype;u jsonb;a mc_private.activities%rowtype;r jsonb;state jsonb;old jsonb;k text;uid text:=p->>'uid';name text:=p->>'activity';
begin
 select * into strict c from mc_private.settings where id;
 if p_action='touch' then
  select record into u from mc_private.users where mc_private.users.uid=uid;
  if u is null then
   if c.mode='preparing' then raise exception using errcode='PT409',message='La importación todavía está en curso.';end if;
   if p->>'allowCreate'<>'true' then raise exception using errcode='42501',message='Solicitá primero el acceso.';end if;
   u:=jsonb_build_object('uid',uid,'email',p->>'email','nombre',p->>'nombre','rol',case when uid=c.owner_uid then 'Dirección UGI' else 'Profe' end,'status',case when uid=c.owner_uid then 'activo' else 'pendiente' end,'areas',case when uid=c.owner_uid then c.areas else '[]'::jsonb end,'capabilities','{}'::jsonb,'version',gen_random_uuid()::text,'revision',0,'expiresAt',null);
   insert into mc_private.users values(uid,u) on conflict do nothing;
   if found then
    insert into mc_private.notices(uid) select uid where uid<>c.owner_uid on conflict do nothing;
    k:=gen_random_uuid()::text;insert into mc_private.permission_history values(k,jsonb_build_object('id',k,'fecha',now(),'actor',uid,'autor',u->>'nombre','target',u->>'email','antes',null,'despues',u,'motivo','Solicitud de acceso sin permisos'));
   end if;
   select record into u from mc_private.users where mc_private.users.uid=uid;
  end if;
  return jsonb_build_object('user',u,'owner',c.owner_uid,'areas',c.areas,'mode',c.mode);
 end if;
 select record into u from mc_private.users where mc_private.users.uid=uid for share;
 if u is null or u->>'status'<>'activo' or (u->>'expiresAt' is not null and (u->>'expiresAt')::timestamptz<=now()) then raise exception using errcode='42501',message='Tu acceso está pendiente, suspendido o vencido.';end if;
 if p_action in('users','permissionHistory','updateUser') then
  if uid<>c.owner_uid then raise exception using errcode='42501',message='Sólo el propietario administra permisos.';end if;
  if p_action='users' then return jsonb_build_object('users',coalesce((select jsonb_agg(x.record order by x.uid) from (select * from mc_private.users order by mc_private.users.uid limit 50 offset coalesce((p->>'offset')::integer,0))x),'[]'::jsonb),'total',(select count(*) from mc_private.users));end if;
  if p_action='permissionHistory' then return jsonb_build_object('events',coalesce((select jsonb_agg(x.event) from(select event from mc_private.permission_history order by event->>'fecha' desc limit 100)x),'[]'::jsonb));end if;
  if p->>'target'=c.owner_uid then raise exception using errcode='42501',message='El propietario no se modifica desde el panel.';end if;
  select record into old from mc_private.users where mc_private.users.uid=p->>'target' for update;
  if old is null or coalesce((old->>'revision')::bigint,0)<>(p->>'revision')::bigint then raise exception using errcode='PT409',message='Los permisos cambiaron. Actualizá.';end if;
  r:=old||(p->'access')||jsonb_build_object('version',gen_random_uuid()::text,'revision',coalesce((old->>'revision')::bigint,0)+1);
  if r ? 'teams' and jsonb_typeof(r->'teams')='object' and jsonb_typeof(r->'areas')='array' then
   r:=jsonb_set(r,'{teams}',coalesce((select jsonb_object_agg(kv.key,kv.value) from jsonb_each(r->'teams') kv where (r->'areas') ? kv.key),'{}'::jsonb));
  end if;
  update mc_private.users set record=r where mc_private.users.uid=p->>'target';
  k:=gen_random_uuid()::text;insert into mc_private.permission_history values(k,jsonb_build_object('id',k,'fecha',now(),'actor',uid,'autor',u->>'nombre','target',old->>'email','antes',old,'despues',r));
  return jsonb_build_object('user',r,'authorizationUpdated',true);
 end if;
 select * into a from mc_private.activities where mc_private.activities.name=name for share;
 if a.name is null or not a.enabled then raise exception using errcode='PT409',message='Esta actividad todavía no fue migrada y verificada.';end if;
 if u->>'rol'<>'Dirección UGI' and not (coalesce(u->'areas','[]'::jsonb)?name) then raise exception using errcode='42501',message='No tenés acceso a esa actividad.';end if;
 if p_action='receipt' then
  select jsonb_build_object('actor',actor,'hash',hash,'result',result) into r from mc_private.receipts where activity=name and id=p->>'request';return coalesce(r,'null'::jsonb);
 end if;
 if p_action='audit' then
  if p->>'auditId' is not null then select event into r from mc_private.audit where activity=name and id=p->>'auditId';return coalesce(r,'null'::jsonb);end if;
  return coalesce((select jsonb_agg(x.event) from(select event from mc_private.audit where activity=name and (u->>'rol' in('Dirección UGI','Coordinación') or coalesce((u#>>'{capabilities,verLegajo}')::boolean,false) or event->>'uid'=uid) order by (event->>'version')::bigint desc,id limit 51 offset coalesce((p->>'offset')::integer,0))x),'[]'::jsonb);
 end if;
 if p_action='load' then
  if p->>'archive' is not null then
   select value->'state' into state from mc_private.archives where activity=name and id=p->>'archive';
   if state is null then raise exception 'Temporada inexistente.';end if;
  elsif p->>'scope'='dashboard' then
   with rows_by_kind as (
    select s.kind,jsonb_agg(r.elem order by s.key,r.ord) as items
    from mc_private.records s
    cross join lateral jsonb_array_elements(coalesce(s.data->'rows','[]'::jsonb)) with ordinality as r(elem,ord)
    where s.activity=name and s.kind in('padron','asistencia','evaluaciones','sesiones')
    group by s.kind
   )
   select jsonb_build_object(
    'padron',coalesce((select items from rows_by_kind where kind='padron'),'[]'::jsonb),
    'asistencia',coalesce((select items from rows_by_kind where kind='asistencia'),'[]'::jsonb),
    'evaluaciones',coalesce((select items from rows_by_kind where kind='evaluaciones'),'[]'::jsonb),
    'sesiones',coalesce((select items from rows_by_kind where kind='sesiones'),'[]'::jsonb)
   ) into state;
   return jsonb_build_object('state',state,'actor',u);
  else
   with scoped as (
    select kind,key,data
    from mc_private.records
    where activity=name and (p->>'scope' is null or kind='config' or kind='padron' and key=jsonb_build_array(p->>'category',p->>'team') or key=coalesce(p->'recordKey','null'::jsonb) or kind='evaluaciones' and key=coalesce(p->'recordKeyLegacy','null'::jsonb))
   ),
   cfg as (
    select data->'gestos' as gestos,data->>'email' as email
    from scoped where kind='config' limit 1
   ),
   rows_by_kind as (
    select s.kind,jsonb_agg(r.elem order by s.key,r.ord) as items
    from scoped s
    cross join lateral jsonb_array_elements(coalesce(s.data->'rows','[]'::jsonb)) with ordinality as r(elem,ord)
    where s.kind in('padron','asistencia','evaluaciones','sesiones')
    group by s.kind
   )
   select jsonb_build_object(
    'padron',coalesce((select items from rows_by_kind where kind='padron'),'[]'::jsonb),
    'asistencia',coalesce((select items from rows_by_kind where kind='asistencia'),'[]'::jsonb),
    'evaluaciones',coalesce((select items from rows_by_kind where kind='evaluaciones'),'[]'::jsonb),
    'sesiones',coalesce((select items from rows_by_kind where kind='sesiones'),'[]'::jsonb),
    'gestos',coalesce((select gestos from cfg),'[]'::jsonb),
    'email',coalesce((select email from cfg),''),
    'fichas','{}'::jsonb
   ) into state;
   state:=jsonb_set(state,'{fichas}',coalesce((select jsonb_object_agg(f.id,f.value) from mc_private.fichas f where activity=name and (p->>'scope' is null or f.id in(select x->>'id' from jsonb_array_elements(state->'padron')x))),'{}'::jsonb));
  end if;
  return jsonb_build_object('state',state,'meta',jsonb_build_object('temporada',a.epoch,'version',a.version,'projectedVersion',a.projected_version),'versions',coalesce((select jsonb_object_agg(key,revision) from mc_private.versions where activity=name),'{}'::jsonb),'archives',coalesce((select jsonb_agg(value-'state' order by value->>'fecha' desc) from mc_private.archives where activity=name),'[]'::jsonb),'actor',u,'idSecret',c.id_secret,'identities',coalesce((select jsonb_agg(jsonb_build_array(fingerprint,id,status)) from mc_private.identities where fingerprint in(select encode(sha256(convert_to(c.id_secret||':'||j,'UTF8')),'hex') from jsonb_array_elements_text(coalesce(p->'dnis','[]'::jsonb))j)),'[]'::jsonb));
 end if;
 raise exception 'Acción interna desconocida.';
end$$;

-- 10. Asistencia semanal: aceptar también el formato legado 'P Sem:V' sin '|'.
create or replace function mc_private.groups_without_attendance(p_activity text,p_friday date)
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
    and r->>'estado' ~ '^[PAT]([[:space:]]*[|]|[[:space:]]+Sem:[VARN][[:space:]]*$|[[:space:]]*$)'
 )
 select coalesce(jsonb_agg(g.label order by g.label),'[]'::jsonb)
 from roster g
 where not exists(
  select 1 from attendance a
  where a.group_id=g.id::text or (a.group_id is null and a.name_key=g.name_key)
 );
$$;
revoke all on function mc_private.groups_without_attendance(text,date) from public,anon,authenticated;

-- 11. Políticas RLS explícitas deny_direct en mc_private y revocación en outbox_state_guard.
revoke all on function mc_private.outbox_state_guard() from public,anon,authenticated;

do $$declare t text;begin
 foreach t in array array[
  'inteligencia_cases','inteligencia_config','surveys','survey_responses',
  'padron_parts','personas','inscripciones','movimientos_padron','personas_revision',
  'resets','reset_control','reset_jobs','grupos','grupos_historial'
 ] loop
  if to_regclass('mc_private.'||t) is not null then
   execute format('drop policy if exists deny_direct on mc_private.%I',t);
   execute format('create policy deny_direct on mc_private.%I as restrictive for all to anon,authenticated using(false) with check(false)',t);
  end if;
 end loop;
end$$;

drop policy if exists deny_direct_competitions on mc_private.mc_competitions;
create policy deny_direct_competitions on mc_private.mc_competitions as restrictive for all to anon,authenticated using(false) with check(false);
drop policy if exists deny_direct_comp_roster on mc_private.mc_competition_roster;
create policy deny_direct_comp_roster on mc_private.mc_competition_roster as restrictive for all to anon,authenticated using(false) with check(false);
drop policy if exists deny_direct_comp_events on mc_private.mc_competition_events;
create policy deny_direct_comp_events on mc_private.mc_competition_events as restrictive for all to anon,authenticated using(false) with check(false);

commit;
