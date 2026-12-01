-- 031 · Identidad permanente de equipos/grupos (etapa 1).
--
-- Cada par Equipo/Grupo + Tira/Subgrupo de una actividad pasa a ser una entidad
-- con ID permanente (mc_private.grupos). El nombre es una etiqueta única dentro de
-- la actividad: renombrar cambia la etiqueta en el padrón, las asistencias y las
-- evaluaciones de la temporada vigente, pero no el ID que guardan las filas, las
-- asignaciones de profes, las inscripciones, las alertas ni los cuestionarios.
-- Los grupos nunca se borran: se archivan. Las temporadas archivadas conservan
-- el nombre de su momento y reciben el ID.
--
-- Compatibilidad: la Edge Function v30 sigue funcionando sobre esta base y la v31
-- funciona sobre una base sin 031. No hace falta modo de solo lectura.
-- Requiere 001–026 (024: personas e inscripciones). 014, 015 y 028 son opcionales.
begin;

-- Normalización: sin tildes, mayúsculas ni signos (igual que fold() en domain.mjs).
create function mc_private.grupo_fold(v text) returns text language sql immutable set search_path='' as $$
 select btrim(regexp_replace(regexp_replace(lower(normalize(coalesce(v,''),NFD)),'[̀-ͯ]','','g'),'[^[:alnum:]]+',' ','g'));
$$;
create function mc_private.grupo_etiqueta(v text) returns text language sql immutable set search_path='' as $$
 select regexp_replace(btrim(coalesce(v,'')),'\s+',' ','g');
$$;
create function mc_private.grupo_tira(v text) returns text language sql immutable set search_path='' as $$
 select coalesce(nullif(mc_private.grupo_etiqueta(v),''),'General');
$$;
create function mc_private.grupo_clave(p_grupo text,p_tira text) returns text language sql immutable set search_path='' as $$
 select mc_private.grupo_fold(p_grupo)||'|'||mc_private.grupo_fold(mc_private.grupo_tira(p_tira));
$$;
revoke all on function mc_private.grupo_fold(text),mc_private.grupo_etiqueta(text),mc_private.grupo_tira(text),mc_private.grupo_clave(text,text) from public,anon,authenticated;

create table mc_private.grupos(
 id uuid primary key default gen_random_uuid(),
 activity text not null references mc_private.activities(name),
 equipo_grupo text not null,
 tira text not null default 'General',
 name_key text not null,
 estado text not null default 'activo' check(estado in('activo','archivado')),
 unido_a uuid references mc_private.grupos(id),
 origen text not null check(origen in('migracion','padron','muni360','sheets')),
 created_at timestamptz not null default now(),
 created_by text not null,
 updated_at timestamptz not null default now(),
 archived_at timestamptz,
 archived_by text,
 check(btrim(equipo_grupo)<>'' and char_length(equipo_grupo)<=160 and btrim(tira)<>'' and char_length(tira)<=160));
-- Sin duplicados dentro de una actividad, incluidos los archivados: volver a usar
-- un nombre archivado es reactivarlo. Actividades distintas son independientes.
create unique index grupos_nombre_unico on mc_private.grupos(activity,name_key) where unido_a is null;
create index grupos_actividad on mc_private.grupos(activity,estado);
create table mc_private.grupos_historial(
 id uuid primary key default gen_random_uuid(),
 grupo_id uuid not null references mc_private.grupos(id),
 activity text not null,
 tipo text not null check(tipo in('ALTA','RENOMBRE','ARCHIVO','REACTIVACION','UNION')),
 antes jsonb,
 despues jsonb not null,
 actor_uid text not null,
 operation_id text,
 created_at timestamptz not null default now());
create index grupos_historial_grupo on mc_private.grupos_historial(grupo_id,created_at);
create index grupos_historial_operacion on mc_private.grupos_historial(activity,operation_id) where operation_id is not null;
alter table mc_private.grupos enable row level security;
alter table mc_private.grupos_historial enable row level security;
revoke all on mc_private.grupos,mc_private.grupos_historial from public,anon,authenticated;

create function mc_private.grupos_guardia() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op in('DELETE','TRUNCATE') then
  raise exception using errcode='PT409',message='Los equipos/grupos no se borran: se archivan.';
 end if;
 if tg_op='UPDATE' and (new.id is distinct from old.id or new.activity is distinct from old.activity or new.origen is distinct from old.origen or new.created_at is distinct from old.created_at) then
  raise exception using errcode='PT409',message='El identificador y la actividad de un equipo/grupo son permanentes.';
 end if;
 new.equipo_grupo:=mc_private.grupo_etiqueta(new.equipo_grupo);
 new.tira:=mc_private.grupo_tira(new.tira);
 new.name_key:=mc_private.grupo_clave(new.equipo_grupo,new.tira);
 if tg_op='UPDATE' then new.updated_at:=now();end if;
 return new;
end$$;
create trigger grupos_guardia before insert or update or delete on mc_private.grupos for each row execute function mc_private.grupos_guardia();
create trigger grupos_sin_truncate before truncate on mc_private.grupos for each statement execute function mc_private.grupos_guardia();
create function mc_private.grupos_historial_guardia() returns trigger language plpgsql set search_path='' as $$
begin raise exception using errcode='PT409',message='El historial de equipos/grupos no se modifica.';end$$;
create trigger grupos_historial_guardia before update or delete on mc_private.grupos_historial for each row execute function mc_private.grupos_historial_guardia();
create trigger grupos_historial_sin_truncate before truncate on mc_private.grupos_historial for each statement execute function mc_private.grupos_historial_guardia();
revoke all on function mc_private.grupos_guardia(),mc_private.grupos_historial_guardia() from public,anon,authenticated;

-- Las tablas con nombres de grupo guardan además el ID. El disparador lo completa
-- a partir de la etiqueta vigente, así los módulos existentes no cambian.
create function mc_private.grupo_id_por_nombre() returns trigger language plpgsql security definer set search_path='' as $$
begin
 new.grupo_id:=(select g.id from mc_private.grupos g where g.activity=new.activity and g.unido_a is null
  and nullif(btrim(coalesce(new.categoria,'')),'') is not null and g.name_key=mc_private.grupo_clave(new.categoria,new.equipo));
 return new;
end$$;
revoke all on function mc_private.grupo_id_por_nombre() from public,anon,authenticated;
alter table mc_private.inscripciones add column grupo_id uuid references mc_private.grupos(id);
create trigger inscripciones_grupo before insert or update of categoria,equipo on mc_private.inscripciones for each row execute function mc_private.grupo_id_por_nombre();
do $$begin
 if to_regclass('mc_private.inteligencia_cases') is not null then
  alter table mc_private.inteligencia_cases add column grupo_id uuid references mc_private.grupos(id);
  create trigger inteligencia_grupo before insert or update of categoria,equipo on mc_private.inteligencia_cases for each row execute function mc_private.grupo_id_por_nombre();
 end if;
 if to_regclass('mc_private.surveys') is not null then
  alter table mc_private.surveys add column grupo_id uuid references mc_private.grupos(id);
  create trigger surveys_grupo before insert or update of categoria,equipo on mc_private.surveys for each row execute function mc_private.grupo_id_por_nombre();
 end if;
 -- Mientras haya un borrado de prueba pendiente no se modifican los grupos.
 if to_regprocedure('mc_private.reset_guard_optional()') is not null then
  create trigger reset_guard_optional before insert or update or delete on mc_private.grupos for each statement execute function mc_private.reset_guard_optional();
 end if;
end$$;

-- Actualiza las asignaciones de profes que apuntan a un grupo. p_modo:
-- 'nombre' (renombre), 'archivar' (asignación en pausa) o 'reactivar'.
create function mc_private.grupos_asignaciones(p_grupo mc_private.grupos,p_modo text,p_actor text,p_autor text) returns integer language plpgsql security definer set search_path='' as $$
declare u record;next_teams jsonb;updated jsonb;event_id text;n integer:=0;
begin
 for u in select uid,record from mc_private.users
  where jsonb_typeof(record->'teams'->p_grupo.activity)='array'
    and exists(select 1 from jsonb_array_elements(record->'teams'->p_grupo.activity) t where t->>'grupoId'=p_grupo.id::text)
  for update loop
  select coalesce(jsonb_agg(case when t.value->>'grupoId'<>p_grupo.id::text then t.value
    when p_modo='archivar' then t.value||jsonb_build_object('categoria',p_grupo.equipo_grupo,'equipo',p_grupo.tira,'archivado',true)
    else (t.value-'archivado')||jsonb_build_object('categoria',p_grupo.equipo_grupo,'equipo',p_grupo.tira) end order by t.ord),'[]'::jsonb)
   into next_teams from jsonb_array_elements(u.record->'teams'->p_grupo.activity) with ordinality t(value,ord);
  if next_teams is distinct from u.record->'teams'->p_grupo.activity then
   updated:=jsonb_set(u.record,array['teams',p_grupo.activity],next_teams)||jsonb_build_object('revision',coalesce((u.record->>'revision')::bigint,0)+1);
   update mc_private.users set record=updated where uid=u.uid;
   event_id:=gen_random_uuid()::text;
   insert into mc_private.permission_history values(event_id,jsonb_build_object('id',event_id,'fecha',now(),'actor',p_actor,'autor',p_autor,
    'target',u.record->>'email','antes',u.record,'despues',updated,'actividad',p_grupo.activity,
    'motivo',case p_modo when 'archivar' then 'Equipo/grupo archivado: asignación en pausa' when 'reactivar' then 'Equipo/grupo reactivado: asignación restablecida' else 'Equipo/grupo renombrado' end));
   n:=n+1;
  end if;
 end loop;
 return n;
end$$;
revoke all on function mc_private.grupos_asignaciones(mc_private.grupos,text,text,text) from public,anon,authenticated;

-- Migración de las claves actuales. Idempotente: puede volver a ejecutarse.
create function mc_private.grupos_migrar(p_actor text) returns jsonb language plpgsql security definer set search_path='' as $$
declare par record;v_g mc_private.grupos%rowtype;doc record;newrows jsonb;newkey jsonb;pos integer;usr record;newteams jsonb;updated jsonb;event_id text;
 creados integer:=0;variantes jsonb:='[]'::jsonb;cambiadas text[]:='{}';v bigint;act text;
begin
 perform pg_advisory_xact_lock(3602027);
 -- 1. Un grupo por par normalizado. Se conserva la grafía con más personas activas.
 for par in
  with pares as (
   select d.activity,r->>'categoria' as g,r->>'equipo' as t,
    case when d.kind='padron' and coalesce((r->>'activo')::boolean,true) then 1 else 0 end as activos,false as asignado
   from mc_private.records d cross join lateral jsonb_array_elements(coalesce(d.data->'rows','[]'::jsonb)) r
   where d.kind in('padron','asistencia','evaluaciones')
   union all
   select a.activity,x.r->>'categoria',x.r->>'equipo',0,false from mc_private.archives a
    cross join lateral (select jsonb_array_elements(case when jsonb_typeof(a.value->'state'->k)='array' then a.value->'state'->k else '[]'::jsonb end) from unnest(array['padron','asistencia','evaluaciones']) k) x(r)
   union all
   select e.key,t->>'categoria',t->>'equipo',0,u.record->>'status'='activo' from mc_private.users u
    cross join lateral jsonb_each(case when jsonb_typeof(u.record->'teams')='object' then u.record->'teams' else '{}'::jsonb end) e
    cross join lateral jsonb_array_elements(case when jsonb_typeof(e.value)='array' then e.value else '[]'::jsonb end) t
   union all
   select i.activity,i.categoria,i.equipo,0,false from mc_private.inscripciones i
  ), limpios as (
   select activity,mc_private.grupo_etiqueta(g) as g,mc_private.grupo_tira(t) as t,activos,asignado from pares
   where mc_private.grupo_etiqueta(g)<>'' and activity in(select name from mc_private.activities)
  ), grafias as (
   select activity,mc_private.grupo_clave(g,t) as clave,g,t,sum(activos) as activos,count(*) as usos,bool_or(asignado) as asignado
   from limpios group by 1,2,3,4
  )
  select distinct on(activity,clave) activity,clave,g,t,
   sum(activos) over w as total_activos,bool_or(asignado) over w as con_profes,count(*) over w as n_grafias,
   jsonb_agg(jsonb_build_array(g,t)) over w as todas
  from grafias window w as (partition by activity,clave)
  order by activity,clave,activos desc,usos desc,g,t
 loop
  if par.n_grafias>1 then variantes:=variantes||jsonb_build_array(jsonb_build_object('actividad',par.activity,'nombre',jsonb_build_array(par.g,par.t),'variantes',par.todas));end if;
  if exists(select 1 from mc_private.grupos where activity=par.activity and unido_a is null and name_key=par.clave) then continue;end if;
  insert into mc_private.grupos(activity,equipo_grupo,tira,estado,origen,created_by,archived_at,archived_by)
  values(par.activity,par.g,par.t,case when par.total_activos>0 or par.con_profes then 'activo' else 'archivado' end,'migracion',p_actor,
   case when par.total_activos>0 or par.con_profes then null else now() end,case when par.total_activos>0 or par.con_profes then null else p_actor end)
  returning * into v_g;
  insert into mc_private.grupos_historial(grupo_id,activity,tipo,antes,despues,actor_uid,operation_id)
  values(v_g.id,v_g.activity,'ALTA',null,jsonb_build_object('equipoGrupo',v_g.equipo_grupo,'tira',v_g.tira,'estado',v_g.estado,'origen','migracion','variantes',par.todas),p_actor,'031');
  creados:=creados+1;
 end loop;

 -- 2. Temporada vigente: ID en cada fila, etiqueta canónica y clave del documento.
 for doc in select activity,kind,key,data from mc_private.records where kind in('padron','asistencia','evaluaciones') loop
  pos:=case when doc.kind='padron' then 0 else 1 end;
  select coalesce(jsonb_agg(case when gr.id is null then r.value
    else r.value||jsonb_build_object('categoria',gr.equipo_grupo,'equipo',gr.tira,'grupoId',gr.id::text) end order by r.ord),'[]'::jsonb)
   into newrows
   from jsonb_array_elements(coalesce(doc.data->'rows','[]'::jsonb)) with ordinality r(value,ord)
   left join mc_private.grupos gr on gr.activity=doc.activity and gr.unido_a is null
    and mc_private.grupo_etiqueta(r.value->>'categoria')<>'' and gr.name_key=mc_private.grupo_clave(r.value->>'categoria',r.value->>'equipo');
  select gr.* into v_g from mc_private.grupos gr where gr.activity=doc.activity and gr.unido_a is null
   and jsonb_typeof(doc.key)='array' and jsonb_array_length(doc.key)>pos+1
   and mc_private.grupo_etiqueta(doc.key->>pos)<>'' and gr.name_key=mc_private.grupo_clave(doc.key->>pos,doc.key->>(pos+1));
  newkey:=case when v_g.id is null then doc.key else jsonb_set(jsonb_set(doc.key,array[pos::text],to_jsonb(v_g.equipo_grupo)),array[(pos+1)::text],to_jsonb(v_g.tira)) end;
  if newkey=doc.key and newrows=coalesce(doc.data->'rows','[]'::jsonb) then continue;end if;
  if newkey<>doc.key and exists(select 1 from mc_private.records where activity=doc.activity and kind=doc.kind and key=newkey) then
   if doc.kind<>'padron' then
    raise exception using errcode='PT409',message='La migración de equipos/grupos encontró registros del mismo día con nombres que sólo difieren en mayúsculas, tildes o signos ('||doc.activity||': '||doc.key::text||' y '||newkey::text||'). Dirección debe unificarlos antes de migrar.';
   end if;
   update mc_private.records set data=jsonb_set(data,'{rows}',coalesce(data->'rows','[]'::jsonb)||newrows) where activity=doc.activity and kind=doc.kind and key=newkey;
   delete from mc_private.records where activity=doc.activity and kind=doc.kind and key=doc.key;
  else
   update mc_private.records set key=newkey,data=jsonb_set(data,'{rows}',newrows) where activity=doc.activity and kind=doc.kind and key=doc.key;
  end if;
  cambiadas:=array_append(cambiadas,doc.activity);
 end loop;

 -- 3. Temporadas archivadas: reciben el ID y conservan el nombre de su momento.
 update mc_private.archives a set value=jsonb_set(a.value,'{state}',(a.value->'state')||(
   select jsonb_object_agg(k,(select coalesce(jsonb_agg(case when gr.id is null then r.value else r.value||jsonb_build_object('grupoId',gr.id::text) end order by r.ord),'[]'::jsonb)
     from jsonb_array_elements(case when jsonb_typeof(a.value->'state'->k)='array' then a.value->'state'->k else '[]'::jsonb end) with ordinality r(value,ord)
     left join mc_private.grupos gr on gr.activity=a.activity and gr.unido_a is null
      and mc_private.grupo_etiqueta(r.value->>'categoria')<>'' and gr.name_key=mc_private.grupo_clave(r.value->>'categoria',r.value->>'equipo')))
   from unnest(array['padron','asistencia','evaluaciones']) k))
 where jsonb_typeof(a.value->'state')='object';

 -- 4. Asignaciones de profes: cada entrada guarda el ID del grupo.
 for usr in select uid,record from mc_private.users where jsonb_typeof(record->'teams')='object' loop
  select coalesce(jsonb_object_agg(e.key,(
    select coalesce(jsonb_agg(distinct q.entry),'[]'::jsonb) from (
     select case when gr.id is null then t.value
      else jsonb_build_object('categoria',gr.equipo_grupo,'equipo',gr.tira,'grupoId',gr.id::text)
       ||case when gr.estado='archivado' then jsonb_build_object('archivado',true) else '{}'::jsonb end end as entry
     from jsonb_array_elements(case when jsonb_typeof(e.value)='array' then e.value else '[]'::jsonb end) t(value)
     left join mc_private.grupos gr on gr.activity=e.key and gr.unido_a is null
      and mc_private.grupo_etiqueta(t.value->>'categoria')<>'' and gr.name_key=mc_private.grupo_clave(t.value->>'categoria',t.value->>'equipo')) q)),'{}'::jsonb)
   into newteams from jsonb_each(usr.record->'teams') e;
  if newteams is distinct from usr.record->'teams' then
   -- Sólo cambia la revisión (para el panel de asignaciones); la autorización no cambia.
   updated:=jsonb_set(usr.record,'{teams}',newteams)||jsonb_build_object('revision',coalesce((usr.record->>'revision')::bigint,0)+1);
   update mc_private.users set record=updated where uid=usr.uid;
   event_id:=gen_random_uuid()::text;
   insert into mc_private.permission_history values(event_id,jsonb_build_object('id',event_id,'fecha',now(),'actor',p_actor,'autor','Migración 031',
    'target',usr.record->>'email','antes',usr.record,'despues',updated,'motivo','Asignaciones vinculadas al identificador permanente del equipo/grupo'));
  end if;
 end loop;

 -- 5. Inscripciones, alertas y cuestionarios: el disparador completa grupo_id.
 update mc_private.inscripciones i set categoria=gr.equipo_grupo,equipo=gr.tira
  from mc_private.grupos gr where gr.activity=i.activity and gr.unido_a is null and gr.name_key=mc_private.grupo_clave(i.categoria,i.equipo)
   and (i.grupo_id is distinct from gr.id or i.categoria<>gr.equipo_grupo or i.equipo<>gr.tira);
 if to_regclass('mc_private.inteligencia_cases') is not null then
  execute 'update mc_private.inteligencia_cases set categoria=categoria where grupo_id is null and btrim(categoria)<>''''';
 end if;
 if to_regclass('mc_private.surveys') is not null then
  execute 'update mc_private.surveys set categoria=categoria where grupo_id is null and btrim(categoria)<>''''';
 end if;

 -- 6. Reproyectar en Sheets las actividades con filas actualizadas.
 for act in select distinct unnest(cambiadas) loop
  update mc_private.activities set version=version+1 where name=act returning version into v;
  insert into mc_private.outbox values(act,v,now()) on conflict(activity) do update set version=excluded.version,updated_at=excluded.updated_at;
 end loop;
 return jsonb_build_object('creados',creados,'variantes',variantes,'actividades',to_jsonb(array(select distinct unnest(cambiadas) order by 1)));
end$$;
revoke all on function mc_private.grupos_migrar(text) from public,anon,authenticated;

-- Escritura de registros: cada fila de padrón, asistencia y evaluación recibe el ID
-- del grupo de su etiqueta. Un par nuevo sólo se crea desde una carga de padrón; un
-- grupo archivado no recibe personas activas, asistencias ni evaluaciones.
alter function mc_private.commit_snapshot(jsonb) rename to commit_snapshot_before_grupos;
revoke all on function mc_private.commit_snapshot_before_grupos(jsonb) from public,anon,authenticated,service_role;
create function mc_private.commit_snapshot(p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare kind text:=p#>>'{operation,tipo}';act text:=p->>'activity';item jsonb;fila jsonb;rows jsonb;changes jsonb:='[]'::jsonb;
 gr mc_private.grupos%rowtype;nuevos jsonb:='{}'::jsonb;nuevo jsonb;clave text;etiqueta text;tira text;gid text;result jsonb;
 puede_crear boolean:=kind in('PADRON_SYNC','ALTA_PADRON','ALTA_PADRON_LOTE');
begin
 if kind in('PADRON_SYNC','ALTA_PADRON','ALTA_PADRON_LOTE','BAJA_PADRON','LEGAJO','RESET_DATOS') then perform pg_advisory_xact_lock(3602027);
 else perform pg_advisory_xact_lock_shared(3602027);end if;
 if jsonb_typeof(p->'changes')='array' then
  for item in select value from jsonb_array_elements(p->'changes') loop
   if item->>'kind' in('padron','asistencia','evaluaciones') and jsonb_typeof(item->'after')='object' then
    rows:='[]'::jsonb;
    for fila in select value from jsonb_array_elements(coalesce(item#>'{after,rows}','[]'::jsonb)) loop
     etiqueta:=mc_private.grupo_etiqueta(fila->>'categoria');tira:=mc_private.grupo_tira(fila->>'equipo');
     if etiqueta='' then rows:=rows||jsonb_build_array(fila);continue;end if;
     clave:=mc_private.grupo_clave(etiqueta,tira);
     select * into gr from mc_private.grupos g where g.activity=act and g.unido_a is null and g.name_key=clave;
     if found then
      if gr.equipo_grupo<>coalesce(fila->>'categoria','') or gr.tira<>coalesce(nullif(fila->>'equipo',''),'General') then
       raise exception using errcode='PT409',message='El equipo/grupo «'||etiqueta||' · '||tira||'» ya existe como «'||gr.equipo_grupo||' · '||gr.tira||'». Actualizá y usá ese nombre.';
      end if;
      if gr.estado='archivado' and (item->>'kind'<>'padron' or coalesce((fila->>'activo')::boolean,true)) then
       raise exception using errcode='PT409',message='El equipo/grupo «'||gr.equipo_grupo||' · '||gr.tira||'» está archivado. Reactivalo antes de cargar datos.';
      end if;
      gid:=gr.id::text;
     else
      if not puede_crear or item->>'kind'<>'padron' then
       raise exception using errcode='PT409',message='El equipo/grupo «'||etiqueta||' · '||tira||'» no existe en esta actividad. Actualizá y volvé a intentar.';
      end if;
      nuevo:=nuevos->clave;
      if nuevo is null then
       nuevo:=jsonb_build_object('id',gen_random_uuid()::text,'grupo',fila->>'categoria','tira',coalesce(nullif(fila->>'equipo',''),'General'));
       nuevos:=nuevos||jsonb_build_object(clave,nuevo);
      elsif nuevo->>'grupo'<>coalesce(fila->>'categoria','') or nuevo->>'tira'<>coalesce(nullif(fila->>'equipo',''),'General') then
       raise exception using errcode='PT409',message='Dos equipos/grupos nuevos sólo difieren en mayúsculas, tildes o signos («'||(nuevo->>'grupo')||' · '||(nuevo->>'tira')||'» y «'||etiqueta||' · '||tira||'»). Unificá el nombre.';
      end if;
      gid:=nuevo->>'id';
     end if;
     rows:=rows||jsonb_build_array(fila||jsonb_build_object('grupoId',gid));
    end loop;
    item:=jsonb_set(item,'{after,rows}',rows);
   end if;
   changes:=changes||jsonb_build_array(item);
  end loop;
  p:=jsonb_set(p,'{changes}',changes);
 end if;
 result:=mc_private.commit_snapshot_before_grupos(p);
 if coalesce((result->>'retry')::boolean,false) then return result;end if;
 for nuevo in select value from jsonb_each(nuevos) loop
  insert into mc_private.grupos(id,activity,equipo_grupo,tira,origen,created_by)
  values((nuevo->>'id')::uuid,act,nuevo->>'grupo',nuevo->>'tira','padron',p->>'uid') returning * into gr;
  insert into mc_private.grupos_historial(grupo_id,activity,tipo,antes,despues,actor_uid,operation_id)
  values(gr.id,act,'ALTA',null,jsonb_build_object('equipoGrupo',gr.equipo_grupo,'tira',gr.tira,'estado',gr.estado,'origen','padron'),p->>'uid',p#>>'{operation,requestId}');
 end loop;
 return result;
end$$;
revoke all on function mc_private.commit_snapshot(jsonb) from public,anon,authenticated;
grant execute on function mc_private.commit_snapshot(jsonb) to service_role;
create or replace function public.mc_commit(p jsonb) returns jsonb language sql security invoker set search_path='' as $$select mc_private.commit_snapshot(p);$$;
revoke all on function public.mc_commit(jsonb) from public,anon,authenticated;
grant execute on function public.mc_commit(jsonb) to service_role;

-- Consulta y administración de equipos/grupos.
-- Dirección UGI: todas las actividades. Coordinación: sus actividades.
-- Profe: sólo consulta sus grupos asignados y activos. Consulta/Reemplazante: consulta.
create function public.mc_grupos(p_action text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare config mc_private.settings%rowtype;caller jsonb;actor text:=p->>'actorUid';sport text:=p->>'activity';rol text;
 is_owner boolean;administra boolean;pendiente boolean:=false;g mc_private.grupos%rowtype;antes mc_private.grupos%rowtype;
 v_nombre text;v_tira text;clave text;v_n bigint;v_version bigint;doc record;newrows jsonb;newkey jsonb;pos integer;tipo text;hist uuid;asignaciones integer:=0;
 op text:=nullif(p->>'requestId','');result jsonb;
begin
 select * into strict config from mc_private.settings where id;
 select record into caller from mc_private.users where uid=actor for share;
 is_owner:=actor is not distinct from config.owner_uid;rol:=coalesce(caller->>'rol','');
 if caller is null or caller->>'status'<>'activo' or (caller->>'expiresAt' is not null and (caller->>'expiresAt')::timestamptz<=now())
    or sport is null or not coalesce(config.areas ? sport,false)
    or not (is_owner or rol='Dirección UGI' or coalesce((caller->'areas') ? sport,false)) then
  raise exception using errcode='42501',message='Actividad fuera de tu alcance.';
 end if;
 administra:=is_owner or rol in('Dirección UGI','Coordinación');
 if p_action='list' then
  with activos as (
   select r->>'grupoId' as gid,count(*) as cantidad from mc_private.records d cross join lateral jsonb_array_elements(coalesce(d.data->'rows','[]'::jsonb)) r
   where d.activity=sport and d.kind='padron' and coalesce((r->>'activo')::boolean,true) group by 1
  ), visibles as (
   select gr.* from mc_private.grupos gr where gr.activity=sport and gr.unido_a is null
    and (rol<>'Profe' or is_owner or gr.estado='activo' and exists(select 1 from jsonb_array_elements(case when jsonb_typeof(caller->'teams'->sport)='array' then caller->'teams'->sport else '[]'::jsonb end) t
     where t->>'grupoId'=gr.id::text and not coalesce((t->>'archivado')::boolean,false)))
  )
  select coalesce(jsonb_agg(jsonb_build_object('id',vis.id,'equipoGrupo',vis.equipo_grupo,'tira',vis.tira,'estado',vis.estado,'origen',vis.origen,
    'creado',vis.created_at,'archivado',vis.archived_at,'personasActivas',coalesce(act.cantidad,0)) order by vis.estado,vis.equipo_grupo,vis.tira),'[]'::jsonb)
   into result from visibles vis left join activos act on act.gid=vis.id::text;
  return jsonb_build_object('grupos',result,'puedeAdministrar',administra);
 end if;
 if p_action is null or p_action not in('crear','renombrar','archivar','reactivar') then
  raise exception using errcode='22023',message='Acción de equipos/grupos inválida.';
 end if;
 if not administra then raise exception using errcode='42501',message='Sólo Dirección UGI o Coordinación administran los equipos/grupos.';end if;
 if config.mode<>'ready' then raise exception using errcode='PT409',message='Muni360 está en mantenimiento.';end if;
 perform pg_advisory_xact_lock(3602027);
 if to_regclass('mc_private.reset_jobs') is not null then
  execute 'select exists(select 1 from mc_private.reset_jobs where status=''pending'' and (activity is null or activity=$1))' into pendiente using sport;
  if pendiente then raise exception using errcode='PT409',message='Hay un borrado de prueba en curso. No se guardó la operación.';end if;
 end if;
 if op is not null and (char_length(op)>100 or exists(select 1 from mc_private.grupos_historial h where h.activity=sport and h.operation_id=op)) then
  -- Reintento con el mismo identificador: devuelve el estado sin repetir la operación.
  select gr.* into g from mc_private.grupos_historial h join mc_private.grupos gr on gr.id=h.grupo_id where h.activity=sport and h.operation_id=op limit 1;
  if g.id is null then raise exception using errcode='22023',message='Identificador de operación inválido.';end if;
  return jsonb_build_object('grupo',jsonb_build_object('id',g.id,'equipoGrupo',g.equipo_grupo,'tira',g.tira,'estado',g.estado),'repetida',true);
 end if;
 if p_action in('crear','renombrar') then
  v_nombre:=mc_private.grupo_etiqueta(p->>'equipoGrupo');v_tira:=mc_private.grupo_tira(p->>'tira');
  if v_nombre='' or char_length(v_nombre)>160 or char_length(v_tira)>160 or lower(v_nombre) in('__proto__','constructor','prototype') or lower(v_tira) in('__proto__','constructor','prototype') then
   raise exception using errcode='22023',message='Escribí el nombre del equipo/grupo (hasta 160 caracteres).';
  end if;
  clave:=mc_private.grupo_clave(v_nombre,v_tira);
 end if;
 if p_action<>'crear' then
  select * into g from mc_private.grupos where id=case when coalesce(p->>'id','') ~* '^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$' then (p->>'id')::uuid end and activity=sport and unido_a is null for update;
  if not found then raise exception using errcode='22023',message='El equipo/grupo no existe en esta actividad.';end if;
  antes:=g;
 end if;
 if p_action in('crear','renombrar') then
  select * into g from mc_private.grupos where activity=sport and unido_a is null and name_key=clave and (p_action='crear' or id<>antes.id);
  if found then
   raise exception using errcode='PT409',message='Ya existe «'||g.equipo_grupo||' · '||g.tira||'» en esta actividad'||case when g.estado='archivado' then ' (archivado: reactivalo en lugar de crear otro)' else '' end||'.';
  end if;
 end if;
 if p_action='crear' then
  insert into mc_private.grupos(activity,equipo_grupo,tira,origen,created_by) values(sport,v_nombre,v_tira,'muni360',actor) returning * into g;
  tipo:='ALTA';
 elsif p_action='renombrar' then
  if antes.equipo_grupo=v_nombre and antes.tira=v_tira then
   return jsonb_build_object('grupo',jsonb_build_object('id',antes.id,'equipoGrupo',antes.equipo_grupo,'tira',antes.tira,'estado',antes.estado),'sinCambios',true);
  end if;
  update mc_private.grupos set equipo_grupo=v_nombre,tira=v_tira where id=antes.id returning * into g;
  tipo:='RENOMBRE';
  -- La temporada vigente muestra el nombre nuevo; el ID de cada fila no cambia.
  for doc in select d.kind,d.key,d.data from mc_private.records d where d.activity=sport and d.kind in('padron','asistencia','evaluaciones')
   and exists(select 1 from jsonb_array_elements(coalesce(d.data->'rows','[]'::jsonb)) r where r->>'grupoId'=g.id::text) loop
   pos:=case when doc.kind='padron' then 0 else 1 end;
   select coalesce(jsonb_agg(case when r.value->>'grupoId'=g.id::text then r.value||jsonb_build_object('categoria',g.equipo_grupo,'equipo',g.tira) else r.value end order by r.ord),'[]'::jsonb)
    into newrows from jsonb_array_elements(doc.data->'rows') with ordinality r(value,ord);
   newkey:=case when jsonb_typeof(doc.key)='array' and jsonb_array_length(doc.key)>pos+1
     and mc_private.grupo_clave(doc.key->>pos,doc.key->>(pos+1))=antes.name_key
    then jsonb_set(jsonb_set(doc.key,array[pos::text],to_jsonb(g.equipo_grupo)),array[(pos+1)::text],to_jsonb(g.tira)) else doc.key end;
   if newkey<>doc.key and exists(select 1 from mc_private.records where activity=sport and kind=doc.kind and key=newkey) then
    raise exception using errcode='PT409',message='Hay registros guardados con el nombre nuevo. Dirección debe revisarlos antes de renombrar.';
   end if;
   update mc_private.records set key=newkey,data=jsonb_set(data,'{rows}',newrows) where activity=sport and kind=doc.kind and key=doc.key;
  end loop;
  update mc_private.inscripciones set categoria=g.equipo_grupo,equipo=g.tira where activity=sport and grupo_id=g.id;
  if to_regclass('mc_private.inteligencia_cases') is not null then
   execute 'update mc_private.inteligencia_cases set categoria=$2,equipo=$3,case_key=activity||''|''||rule_code||''|''||$2||''|''||$3,updated_at=now() where grupo_id=$1' using g.id,g.equipo_grupo,g.tira;
  end if;
  if to_regclass('mc_private.surveys') is not null then
   execute 'update mc_private.surveys set categoria=$2,equipo=$3,updated_at=now() where grupo_id=$1' using g.id,g.equipo_grupo,g.tira;
  end if;
  asignaciones:=mc_private.grupos_asignaciones(g,'nombre',actor,caller->>'nombre');
 elsif p_action='archivar' then
  if antes.estado='archivado' then raise exception using errcode='PT409',message='El equipo/grupo ya está archivado.';end if;
  select count(*) into v_n from mc_private.records d cross join lateral jsonb_array_elements(coalesce(d.data->'rows','[]'::jsonb)) r
   where d.activity=sport and d.kind='padron' and r->>'grupoId'=antes.id::text and coalesce((r->>'activo')::boolean,true);
  if v_n>0 then
   raise exception using errcode='PT409',message='«'||antes.equipo_grupo||' · '||antes.tira||'» tiene '||v_n||' persona(s) activa(s). Pasalas a otro equipo/grupo o dalas de baja antes de archivarlo.';
  end if;
  update mc_private.grupos set estado='archivado',archived_at=now(),archived_by=actor where id=antes.id returning * into g;
  tipo:='ARCHIVO';
  asignaciones:=mc_private.grupos_asignaciones(g,'archivar',actor,caller->>'nombre');
 else
  if antes.estado='activo' then raise exception using errcode='PT409',message='El equipo/grupo ya está activo.';end if;
  update mc_private.grupos set estado='activo',archived_at=null,archived_by=null where id=antes.id returning * into g;
  tipo:='REACTIVACION';
  asignaciones:=mc_private.grupos_asignaciones(g,'reactivar',actor,caller->>'nombre');
 end if;
 insert into mc_private.grupos_historial(grupo_id,activity,tipo,antes,despues,actor_uid,operation_id)
 values(g.id,sport,tipo,case when antes.id is null then null else jsonb_build_object('equipoGrupo',antes.equipo_grupo,'tira',antes.tira,'estado',antes.estado) end,
  jsonb_build_object('equipoGrupo',g.equipo_grupo,'tira',g.tira,'estado',g.estado,'origen',g.origen),actor,op) returning id into hist;
 -- Registro en Cambios y nueva proyección de la actividad en Sheets.
 update mc_private.activities set version=version+1 where name=sport returning version into v_version;
 insert into mc_private.audit values(sport,'grupo_'||hist::text,jsonb_build_object('id','grupo_'||hist::text,'fecha',now(),'uid',actor,'autor',caller->>'nombre','rol',rol,
  'tipo','GRUPO_'||tipo,'deporte',sport,'categoria',g.equipo_grupo,'equipo',g.tira,'jugador','','grupoId',g.id,
  'antes',case when antes.id is null then null else jsonb_build_object('equipoGrupo',antes.equipo_grupo,'tira',antes.tira,'estado',antes.estado) end,
  'despues',jsonb_build_object('equipoGrupo',g.equipo_grupo,'tira',g.tira,'estado',g.estado),'version',v_version));
 insert into mc_private.outbox values(sport,v_version,now()) on conflict(activity) do update set version=excluded.version,updated_at=excluded.updated_at;
 return jsonb_build_object('grupo',jsonb_build_object('id',g.id,'equipoGrupo',g.equipo_grupo,'tira',g.tira,'estado',g.estado),'asignacionesActualizadas',asignaciones);
end$$;
revoke all on function public.mc_grupos(text,jsonb) from public,anon,authenticated;
grant execute on function public.mc_grupos(text,jsonb) to service_role;

-- Asignaciones a profes: la lista sale del catálogo de grupos activos (también los
-- grupos sin personas) y cada asignación guarda el ID. Las asignaciones de grupos
-- archivados quedan en pausa y se conservan al guardar.
create or replace function public.mc_team_access(p_action text,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 config mc_private.settings%rowtype;caller jsonb;teacher jsonb;updated jsonb;groups jsonb;roster jsonb;teachers jsonb;is_owner boolean;event_id text;
 actor_uid text:=p->>'actorUid';target_uid text:=p->>'targetUid';sport text:=p->>'activity';requested jsonb:=p->'teams';player_id jsonb:=p->'playerId';
 group_choice jsonb:=p->'team';changes jsonb:=p->'changes';change jsonb;next_teams jsonb;chosen jsonb;
begin
 select * into strict config from mc_private.settings where id;
 select record into caller from mc_private.users where uid=actor_uid for share;
 is_owner:=actor_uid is not distinct from config.owner_uid;
 if coalesce(caller->>'status','')<>'activo' or (caller->>'expiresAt')::timestamptz<=now()
    or not (is_owner or coalesce(caller->>'rol','')='Coordinación')
    or not coalesce(config.areas ? sport,false)
    or not (is_owner or coalesce((caller->'areas') ? sport,false)) then
  raise exception using errcode='42501',message='Actividad fuera de tu alcance.';
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('categoria',g.equipo_grupo,'equipo',g.tira,'grupoId',g.id::text) order by g.equipo_grupo,g.tira),'[]'::jsonb)
  into groups from mc_private.grupos g where g.activity=sport and g.unido_a is null and g.estado='activo';

 if p_action='list' then
  select coalesce(jsonb_agg(jsonb_build_object(
   'uid',u.uid,'nombre',u.record->>'nombre','email',u.record->>'email','revision',u.record->'revision',
   'teams',(select coalesce(jsonb_agg(t),'[]'::jsonb) from jsonb_array_elements(case when jsonb_typeof(u.record->'teams'->sport)='array' then u.record->'teams'->sport else '[]'::jsonb end) t
     where not coalesce((t->>'archivado')::boolean,false)),
   'reviewed',coalesce((u.record->'playerLinks') ? sport,false)
  ) || case when is_owner then jsonb_build_object('playerId',u.record->'playerLinks'->sport) else '{}'::jsonb end
   order by u.record->>'nombre',u.uid),'[]'::jsonb) into teachers
  from mc_private.users u
  where u.uid not like 'invite:%' and u.record->>'rol'='Profe' and u.record->>'status'='activo'
    and (u.record->'areas') ? sport
    and (u.record->>'expiresAt' is null or (u.record->>'expiresAt')::timestamptz>now());
  if is_owner then
   select coalesce(jsonb_agg(player order by player->>'nombre',player->>'categoria',player->>'equipo'),'[]'::jsonb) into roster
   from (
    select distinct jsonb_build_object('id',entry->>'id','nombre',entry->>'jugador','categoria',entry->>'categoria','equipo',entry->>'equipo') as player
    from mc_private.records r cross join lateral jsonb_array_elements(r.data->'rows') entry
    where r.activity=sport and r.kind='padron' and entry->>'id'<>''
   ) linked;
  end if;
  return jsonb_build_object('teams',groups,'teachers',teachers,'players',coalesce(roster,'[]'::jsonb),'canLinkPlayer',is_owner);
 end if;

 if config.mode<>'ready' then
  raise exception using errcode='PT409',message='Muni360 está en mantenimiento.';
 end if;
 if p_action='saveTeam' then
  select value into chosen from jsonb_array_elements(groups) g
   where jsonb_typeof(group_choice)='object' and (g.value->>'grupoId'=group_choice->>'grupoId'
     or group_choice->>'grupoId' is null and g.value->>'categoria'=group_choice->>'categoria' and g.value->>'equipo'=group_choice->>'equipo');
  if jsonb_typeof(changes) is distinct from 'array' or chosen is null then
   raise exception using errcode='22023',message='Revisá el equipo y los profesores.';
  end if;
  if jsonb_array_length(changes)>200 then
   raise exception using errcode='22023',message='Demasiados profesores para una sola asignación.';
  end if;
  -- All changes share the same SQL transaction. A conflict rolls back the whole selection.
  for change in select value from jsonb_array_elements(changes) order by value->>'uid' loop
   if jsonb_typeof(change->'assigned') is distinct from 'boolean' then
    raise exception using errcode='22023',message='Asignación inválida.';
   end if;
   target_uid:=change->>'uid';
   select record into teacher from mc_private.users where uid=target_uid for update;
   select coalesce(jsonb_agg(entry),'[]'::jsonb) into next_teams
     from jsonb_array_elements(case when jsonb_typeof(teacher->'teams'->sport)='array' then teacher->'teams'->sport else '[]'::jsonb end) entry
     where entry->>'grupoId' is distinct from chosen->>'grupoId'
       and not (entry->>'grupoId' is null and entry->>'categoria'=chosen->>'categoria' and entry->>'equipo'=chosen->>'equipo');
   if (change->>'assigned')::boolean then
    next_teams:=next_teams||jsonb_build_array(chosen);
   end if;
   perform public.mc_team_access('save',jsonb_build_object(
    'actorUid',actor_uid,'activity',sport,'targetUid',target_uid,
    'revision',change->'revision','teams',next_teams));
  end loop;
  return jsonb_build_object('updated',jsonb_array_length(changes));
 end if;
 if p_action is null or p_action not in ('save','player') or (p_action='player' and not is_owner) then
  raise exception using errcode='42501',message='Acción de asignación no autorizada.';
 end if;
 select record into teacher from mc_private.users where uid=target_uid for update;
 if target_uid like 'invite:%' or coalesce(teacher->>'rol','')<>'Profe' or coalesce(teacher->>'status','')<>'activo'
    or not coalesce((teacher->'areas') ? sport,false) or (teacher->>'expiresAt')::timestamptz<=now() then
  raise exception using errcode='42501',message='La cuenta Profe no está activa para esta actividad.';
 end if;
 if p->'revision' is distinct from teacher->'revision' then
  raise exception using errcode='PT409',message='La asignación cambió. Actualizá el listado.';
 end if;

 if p_action='save' then
  if jsonb_typeof(requested) is distinct from 'array' or jsonb_array_length(requested)>500 then
   raise exception using errcode='22023',message='Elegí los equipos del padrón.';
  end if;
  -- Cada elección es un grupo activo o una asignación que ya tenía; las asignaciones
  -- en pausa (grupo archivado) se conservan aunque no figuren en la lista.
  with previas as (
   select value as entry from jsonb_array_elements(case when jsonb_typeof(teacher->'teams'->sport)='array' then teacher->'teams'->sport else '[]'::jsonb end)
  ), elegidas as (
   select c.value as choice,
    coalesce((select g.value from jsonb_array_elements(groups) g where g.value->>'grupoId'=c.value->>'grupoId'
       or c.value->>'grupoId' is null and g.value->>'categoria'=c.value->>'categoria' and g.value->>'equipo'=c.value->>'equipo' limit 1),
     (select pr.entry from previas pr where pr.entry=c.value or pr.entry->>'grupoId'=c.value->>'grupoId'
       or c.value->>'grupoId' is null and pr.entry->>'categoria'=c.value->>'categoria' and pr.entry->>'equipo'=c.value->>'equipo' limit 1)) as entry
   from jsonb_array_elements(requested) c
  )
  select case when exists(select 1 from elegidas where entry is null) then null else
   (select coalesce(jsonb_agg(item order by item->>'categoria',item->>'equipo'),'[]'::jsonb) from (
     select distinct on(coalesce(entry->>'grupoId',entry::text)) entry as item from (
      select entry from elegidas union all select entry from previas where coalesce((entry->>'archivado')::boolean,false)) todas
     order by coalesce(entry->>'grupoId',entry::text)) unicas) end
  into requested;
  if requested is null then
   raise exception using errcode='22023',message='Elegí los equipos del padrón.';
  end if;
  updated:=jsonb_set(teacher,'{teams}',coalesce(teacher->'teams','{}'::jsonb)||jsonb_build_object(sport,requested));
 else
  if player_id is null or jsonb_typeof(player_id) not in ('null','string') then
   raise exception using errcode='22023',message='Elegí una ficha o confirmá que no juega en esta actividad.';
  end if;
  if player_id<>'null'::jsonb and not exists (
   select 1 from mc_private.records r cross join lateral jsonb_array_elements(r.data->'rows') entry
   where r.activity=sport and r.kind='padron' and entry->'id'=player_id
  ) then
   raise exception using errcode='22023',message='La ficha seleccionada no pertenece a esta actividad.';
  end if;
  updated:=jsonb_set(teacher,'{playerLinks}',coalesce(teacher->'playerLinks','{}'::jsonb)||jsonb_build_object(sport,player_id));
 end if;
 if updated=teacher then return jsonb_build_object('revision',teacher->'revision'); end if;
 updated:=updated||jsonb_build_object('revision',(teacher->>'revision')::bigint+1,'version',gen_random_uuid()::text);
 update mc_private.users set record=updated where uid=target_uid;
 event_id:=gen_random_uuid()::text;
 insert into mc_private.permission_history values(event_id,jsonb_build_object(
  'id',event_id,'fecha',now(),'actor',actor_uid,'autor',caller->>'nombre','target',teacher->>'email',
  'antes',teacher,'despues',updated,'actividad',sport,
  'motivo',case when p_action='save' then 'Asignación de equipos' else 'Verificación de ficha deportiva' end
 ));
 return jsonb_build_object('revision',updated->'revision');
end;
$$;
revoke all on function public.mc_team_access(text,jsonb) from public,anon,authenticated;
grant execute on function public.mc_team_access(text,jsonb) to service_role;

-- Respaldos: cada actividad incluye sus equipos/grupos y su historial. Al restaurar
-- en una base vacía se recrean con el mismo ID antes de completar las referencias;
-- un respaldo anterior a 031 se migra con las mismas reglas.
alter function mc_private.backup(text) rename to backup_before_grupos;
revoke all on function mc_private.backup_before_grupos(text) from public,anon,authenticated;
create function mc_private.backup(p_secret text) returns jsonb language plpgsql security definer set search_path='' as $$
declare b jsonb;i integer;activity_name text;begin
 b:=mc_private.backup_before_grupos(p_secret);
 for i in 1..jsonb_array_length(b->'units')-1 loop
  activity_name:=b#>>array['units',i::text,'unit'];
  b:=jsonb_set(b,array['units',i::text,'data','institutional'],coalesce(b#>array['units',i::text,'data','institutional'],'{}'::jsonb)||jsonb_build_object(
   'grupos',coalesce((select jsonb_agg(to_jsonb(g) order by g.created_at,g.id) from mc_private.grupos g where g.activity=activity_name),'[]'::jsonb),
   'gruposHistorial',coalesce((select jsonb_agg(to_jsonb(h) order by h.created_at,h.id) from mc_private.grupos_historial h where h.activity=activity_name),'[]'::jsonb)),true);
 end loop;
 return b;
end$$;
revoke all on function mc_private.backup(text) from public;
grant execute on function mc_private.backup(text) to anon,authenticated;
create or replace function public.mc_backup(p_secret text) returns jsonb language sql security invoker set search_path='' as $$select mc_private.backup(p_secret);$$;
alter function mc_private.import_unit(text,text) rename to import_unit_before_grupos;
revoke all on function mc_private.import_unit_before_grupos(text,text) from public,anon,authenticated,service_role;
create function mc_private.import_unit(p_unit text,p_checksum text) returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;j jsonb;begin
 result:=mc_private.import_unit_before_grupos(p_unit,p_checksum);
 if p_unit<>'global' then
  select string_agg(body,'' order by part)::jsonb into j from mc_private.import_parts where unit=p_unit;
  if jsonb_typeof(j#>'{institutional,grupos}')='array' then
   insert into mc_private.grupos select * from jsonb_populate_recordset(null::mc_private.grupos,j#>'{institutional,grupos}') where unido_a is null;
   insert into mc_private.grupos select * from jsonb_populate_recordset(null::mc_private.grupos,j#>'{institutional,grupos}') where unido_a is not null;
   insert into mc_private.grupos_historial select * from jsonb_populate_recordset(null::mc_private.grupos_historial,coalesce(j#>'{institutional,gruposHistorial}','[]'::jsonb));
   update mc_private.inscripciones set categoria=categoria where activity=p_unit;
  else
   perform mc_private.grupos_migrar('restauracion');
  end if;
 end if;
 return result;
end$$;
revoke all on function mc_private.import_unit(text,text) from public,anon,authenticated;
grant execute on function mc_private.import_unit(text,text) to service_role;
create or replace function public.mc_import_unit(p_unit text,p_checksum text) returns jsonb language sql security invoker set search_path='' as $$select mc_private.import_unit(p_unit,p_checksum);$$;

do $$declare r jsonb;begin
 r:=mc_private.grupos_migrar('migracion-031');
 raise notice 'Equipos/grupos migrados: %',r;
end$$;
commit;
