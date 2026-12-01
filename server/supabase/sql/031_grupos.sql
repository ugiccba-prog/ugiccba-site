-- 031 · Identidad permanente de equipos/grupos.
--
-- Cada par Equipo/Grupo + Tira/Subgrupo de una actividad pasa a ser una entidad
-- con ID permanente (mc_private.grupos). El nombre vigente es una etiqueta única
-- dentro de la actividad. Las filas de padrón, asistencia y evaluación guardan el
-- ID; también lo guardan las asignaciones de profes, inscripciones, alertas y
-- cuestionarios. Los grupos nunca se borran: se archivan.
--
-- Coordinación organiza los grupos en la pestaña Equipos de la planilla oficial.
-- El puente la envía a mc_private.staging.equipos y los cambios (altas,
-- renombres, archivos, reactivaciones) se aplican junto con el padrón, en la
-- misma revisión y la misma transacción (PADRON_SYNC).
--
-- Al renombrar, las listas de trabajo muestran el nombre nuevo y cada asistencia
-- o evaluación conserva en `nombreRegistro` el nombre con que se tomó. Las
-- versiones del nombre anterior pasan al nombre nuevo, así una carga sin conexión
-- hecha con el nombre anterior se recupera sola.
--
-- Compatibilidad: la Edge Function v30 sigue funcionando sobre esta base y la v31
-- funciona sobre una base sin 031. No hace falta modo de solo lectura.
-- Requiere 001–026 (024: personas e inscripciones). 014, 015 y 028 son opcionales.
-- Antes de aplicar: server/supabase/tools/grupos-031-revision.sql (sólo lectura).
begin;

-- <revision> Bloque compartido con tools/grupos-031-revision.sql (generado por
-- scripts/build-grupos-revision.cjs): la revisión previa y la migración usan
-- exactamente las mismas funciones.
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
-- Pares (Equipo/Grupo, Tira) existentes, agrupados por la clave normalizada. Se
-- conserva la grafía con más personas activas y, a igualdad, la más usada.
create function mc_private.grupos_pares() returns table(activity text,clave text,g text,t text,total_activos bigint,con_profes boolean,n_grafias bigint,todas jsonb)
language sql stable set search_path='' as $$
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
  select p.activity,mc_private.grupo_etiqueta(p.g) as g,mc_private.grupo_tira(p.t) as t,p.activos,p.asignado from pares p
  where mc_private.grupo_etiqueta(p.g)<>'' and p.activity in(select name from mc_private.activities)
 ), grafias as (
  select l.activity,mc_private.grupo_clave(l.g,l.t) as clave,l.g,l.t,sum(l.activos) as activos,count(*) as usos,bool_or(l.asignado) as asignado
  from limpios l group by 1,2,3,4
 )
 select distinct on(x.activity,x.clave) x.activity,x.clave,x.g,x.t,
  sum(x.activos) over w,bool_or(x.asignado) over w,count(*) over w,
  jsonb_agg(jsonb_build_object('equipoGrupo',x.g,'tira',x.t,'personasActivas',x.activos,'usos',x.usos)) over w
 from grafias x window w as (partition by x.activity,x.clave)
 order by x.activity,x.clave,x.activos desc,x.usos desc,x.g,x.t;
$$;
-- Revisión de la migración (sólo lectura): qué nombres se juntan, qué registros
-- del mismo día chocarían, qué personas quedarían repetidas al unir padrones y
-- qué grupos se van a crear. `bloquea`=true detiene la migración.
create function mc_private.grupos_revision() returns jsonb language sql stable set search_path='' as $$
 with pares as (select * from mc_private.grupos_pares()),
 docs as (
  select d.activity,d.kind,d.key,d.data,case when d.kind='padron' then 0 else 1 end as pos
  from mc_private.records d where d.kind in('padron','asistencia','evaluaciones') and jsonb_typeof(d.key)='array'
 ), canon as (
  select d.*,p.clave,case when p.clave is null then d.key
   else jsonb_set(jsonb_set(d.key,array[d.pos::text],to_jsonb(p.g)),array[(d.pos+1)::text],to_jsonb(p.t)) end as nueva
  from docs d left join pares p on p.activity=d.activity and jsonb_array_length(d.key)>d.pos+1
   and mc_private.grupo_etiqueta(d.key->>d.pos)<>'' and p.clave=mc_private.grupo_clave(d.key->>d.pos,d.key->>(d.pos+1))
 ), choques as (
  select c.activity,c.kind,c.nueva,jsonb_agg(c.key order by c.key::text) as claves from canon c group by 1,2,3 having count(*)>1
 ), unidos as (
  select c.activity,c.nueva,c.key,r.value as fila from canon c join choques ch on ch.activity=c.activity and ch.kind='padron' and ch.nueva=c.nueva
  cross join lateral jsonb_array_elements(coalesce(c.data->'rows','[]'::jsonb)) r where c.kind='padron'
 ), repetidas as (
  select u.activity,u.nueva,u.fila->>'id' as id,jsonb_agg(distinct u.fila->>'jugador') as nombres,jsonb_agg(u.key order by u.key::text) as claves
  from unidos u where coalesce(u.fila->>'id','')<>'' group by 1,2,3 having count(*)>1
 ), homonimos as (
  select u.activity,u.nueva,mc_private.person_name_key(u.fila->>'jugador') as nombre,jsonb_agg(distinct u.fila->>'jugador') as nombres,jsonb_agg(distinct u.fila->>'id') as ids
  from unidos u group by 1,2,3 having count(distinct u.fila->>'id')>1 and count(distinct u.key)>1
 )
 select jsonb_build_object(
  'bloquea',exists(select 1 from choques where kind<>'padron') or exists(select 1 from repetidas),
  'uniones',coalesce((select jsonb_agg(jsonb_build_object('actividad',p.activity,'nombre',jsonb_build_object('equipoGrupo',p.g,'tira',p.t),'grafias',p.todas) order by p.activity,p.g,p.t) from pares p where p.n_grafias>1),'[]'::jsonb),
  'conflictos',coalesce((select jsonb_agg(jsonb_build_object('actividad',c.activity,'tipo',c.kind,'clave',c.nueva,'registros',c.claves) order by c.activity,c.kind,c.nueva::text) from choques c where c.kind<>'padron'),'[]'::jsonb),
  'personasRepetidas',coalesce((select jsonb_agg(jsonb_build_object('actividad',r.activity,'grupo',r.nueva,'id',r.id,'nombres',r.nombres,'documentos',r.claves) order by r.activity,r.id) from repetidas r),'[]'::jsonb),
  'posiblesDuplicados',coalesce((select jsonb_agg(jsonb_build_object('actividad',h.activity,'grupo',h.nueva,'nombres',h.nombres,'ids',h.ids) order by h.activity,h.nombre) from homonimos h),'[]'::jsonb),
  'grupos',coalesce((select jsonb_agg(jsonb_build_object('actividad',p.activity,'equipoGrupo',p.g,'tira',p.t,
    'estado',case when p.total_activos>0 or p.con_profes then 'activo' else 'archivado' end,'personasActivas',p.total_activos) order by p.activity,p.g,p.t) from pares p),'[]'::jsonb));
$$;
-- </revision>
revoke all on function mc_private.grupo_fold(text),mc_private.grupo_etiqueta(text),mc_private.grupo_tira(text),mc_private.grupo_clave(text,text),mc_private.grupos_pares(),mc_private.grupos_revision() from public,anon,authenticated;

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
declare rev jsonb;par record;v_g mc_private.grupos%rowtype;doc record;newrows jsonb;newkey jsonb;pos integer;usr record;newteams jsonb;updated jsonb;event_id text;
 creados integer:=0;cambiadas text[]:='{}';v bigint;act text;
begin
 perform pg_advisory_xact_lock(3602027);
 rev:=mc_private.grupos_revision();
 if (rev->>'bloquea')::boolean then
  raise exception using errcode='PT409',message='La migración de equipos/grupos se detuvo: al unir nombres que sólo difieren en mayúsculas, tildes o signos habría registros del mismo día o personas repetidas. Corré tools/grupos-031-revision.sql para ver el detalle. '
   ||left(jsonb_build_object('conflictos',rev->'conflictos','personasRepetidas',rev->'personasRepetidas')::text,2000);
 end if;
 -- 1. Un grupo por par normalizado (misma regla que la revisión).
 for par in select * from mc_private.grupos_pares()
 loop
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
 return jsonb_build_object('creados',creados,'variantes',rev->'uniones','actividades',to_jsonb(array(select distinct unnest(cambiadas) order by 1)));
end$$;
revoke all on function mc_private.grupos_migrar(text) from public,anon,authenticated;

-- Catálogo de una actividad: ID, nombre vigente, estado, nombres anteriores y
-- personas activas. Lo usan Muni360 (revisión del padrón, cargas con un nombre
-- anterior) y el puente (pestaña Equipos y avisos de CargaPadron).
create function mc_private.grupos_catalogo(p_activity text) returns jsonb language sql stable set search_path='' as $$
 with activos as (
  select r->>'grupoId' as gid,count(*) as n from mc_private.records d cross join lateral jsonb_array_elements(coalesce(d.data->'rows','[]'::jsonb)) r
  where d.activity=p_activity and d.kind='padron' and coalesce((r->>'activo')::boolean,true) group by 1
 )
 select coalesce(jsonb_agg(jsonb_build_object('id',g.id,'equipoGrupo',g.equipo_grupo,'tira',g.tira,'estado',g.estado,'origen',g.origen,
   'creado',g.created_at,'archivado',g.archived_at,'personasActivas',coalesce(a.n,0),
   'anteriores',coalesce((select jsonb_agg(distinct jsonb_build_object('equipoGrupo',h.antes->>'equipoGrupo','tira',h.antes->>'tira'))
     from mc_private.grupos_historial h where h.grupo_id=g.id and h.tipo='RENOMBRE'
      and mc_private.grupo_clave(h.antes->>'equipoGrupo',h.antes->>'tira')<>g.name_key),'[]'::jsonb))
   order by g.estado,g.equipo_grupo,g.tira),'[]'::jsonb)
 from mc_private.grupos g left join activos a on a.gid=g.id::text
 where g.activity=p_activity and g.unido_a is null;
$$;
revoke all on function mc_private.grupos_catalogo(text) from public,anon,authenticated;

-- Consulta de equipos/grupos. Dirección UGI: todas las actividades. Coordinación:
-- sus actividades. Profe: sólo sus grupos asignados y activos. Consulta: consulta.
-- Los cambios no se hacen por esta función: salen de la pestaña Equipos y se
-- aplican en la revisión del padrón.
create function public.mc_grupos(p_action text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare config mc_private.settings%rowtype;caller jsonb;actor text:=p->>'actorUid';sport text:=p->>'activity';rol text;is_owner boolean;catalogo jsonb;asignados jsonb;
begin
 select * into strict config from mc_private.settings where id;
 select record into caller from mc_private.users where uid=actor for share;
 is_owner:=actor is not distinct from config.owner_uid;rol:=coalesce(caller->>'rol','');
 if caller is null or caller->>'status'<>'activo' or (caller->>'expiresAt' is not null and (caller->>'expiresAt')::timestamptz<=now())
    or sport is null or not coalesce(config.areas ? sport,false)
    or not (is_owner or rol='Dirección UGI' or coalesce((caller->'areas') ? sport,false)) then
  raise exception using errcode='42501',message='Actividad fuera de tu alcance.';
 end if;
 if p_action is distinct from 'list' then raise exception using errcode='22023',message='Los equipos/grupos se organizan en la pestaña Equipos de la planilla y se aplican al revisar el padrón.';end if;
 catalogo:=mc_private.grupos_catalogo(sport);
 if rol='Profe' and not is_owner then
  asignados:=case when jsonb_typeof(caller->'teams'->sport)='array' then caller->'teams'->sport else '[]'::jsonb end;
  select coalesce(jsonb_agg(g.value),'[]'::jsonb) into catalogo from jsonb_array_elements(catalogo) g
  where g.value->>'estado'='activo' and exists(select 1 from jsonb_array_elements(asignados) t where t->>'grupoId'=g.value->>'id' and not coalesce((t->>'archivado')::boolean,false));
 end if;
 return jsonb_build_object('grupos',catalogo,'puedeAdministrar',is_owner or rol in('Dirección UGI','Coordinación'));
end$$;
revoke all on function public.mc_grupos(text,jsonb) from public,anon,authenticated;
grant execute on function public.mc_grupos(text,jsonb) to service_role;

-- Pestaña Equipos: el puente envía sus filas (con el ID oculto de cada grupo) y
-- recibe el catálogo para escribir los avisos. Un cambio en Equipos invalida la
-- revisión del padrón que estuviera abierta (snapshot_revision).
alter table mc_private.staging add column equipos jsonb;
create function mc_private.worker_equipos(p_secret text,p_activity text,p_sheet text,p_rows jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare s mc_private.staging%rowtype;pendiente boolean:=false;
begin
 perform mc_private.worker_auth(p_secret);
 perform pg_advisory_xact_lock_shared(3602027);
 if to_regclass('mc_private.reset_jobs') is not null then
  execute 'select exists(select 1 from mc_private.reset_jobs where status=''pending'' and (activity is null or activity=$1))' into pendiente using p_activity;
  if pendiente then raise exception using errcode='PT409',message='El padrón está en proceso de borrado.';end if;
 end if;
 if not exists(select 1 from mc_private.sheet_targets where activity=p_activity and sheet_id=p_sheet) then raise exception 'Destino de equipos inválido.';end if;
 if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows)>500 or octet_length(p_rows::text)>300000 or exists(
   select 1 from jsonb_array_elements(p_rows) r where jsonb_typeof(r) is distinct from 'object'
    or exists(select 1 from jsonb_each(r) f where f.key not in('fila','grupoId','equipoGrupo','tira','estado'))
    or length(coalesce(r->>'equipoGrupo',''))>160 or length(coalesce(r->>'tira',''))>160 or length(coalesce(r->>'estado',''))>40
    or coalesce(r->>'grupoId','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    or (r?'fila' and jsonb_typeof(r->'fila') is distinct from 'number')) then
  raise exception 'Filas de Equipos inválidas.';
 end if;
 insert into mc_private.staging(activity) values(p_activity) on conflict do nothing;
 select * into strict s from mc_private.staging where activity=p_activity for update;
 if s.equipos is distinct from p_rows then
  update mc_private.staging set equipos=p_rows,snapshot_revision=snapshot_revision+1 where activity=p_activity;
 end if;
 return jsonb_build_object('ok',true,'rows',jsonb_array_length(p_rows),'unchanged',s.equipos is not distinct from p_rows);
end$$;
revoke all on function mc_private.worker_equipos(text,text,text,jsonb) from public;
grant execute on function mc_private.worker_equipos(text,text,text,jsonb) to anon,authenticated;
create function public.mc_worker_equipos(p_secret text,p_activity text,p_sheet text,p_rows jsonb) returns jsonb language sql security invoker set search_path='' as $$select mc_private.worker_equipos(p_secret,p_activity,p_sheet,p_rows);$$;
revoke all on function public.mc_worker_equipos(text,text,text,jsonb) from public;
grant execute on function public.mc_worker_equipos(text,text,text,jsonb) to anon,authenticated;
create function mc_private.worker_grupos(p_secret text,p_activity text,p_sheet text) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 perform mc_private.worker_auth(p_secret);
 if not exists(select 1 from mc_private.sheet_targets where activity=p_activity and sheet_id=p_sheet) then raise exception 'Destino de equipos inválido.';end if;
 return mc_private.grupos_catalogo(p_activity);
end$$;
revoke all on function mc_private.worker_grupos(text,text,text) from public;
grant execute on function mc_private.worker_grupos(text,text,text) to anon,authenticated;
create function public.mc_worker_grupos(p_secret text,p_activity text,p_sheet text) returns jsonb language sql security invoker set search_path='' as $$select mc_private.worker_grupos(p_secret,p_activity,p_sheet);$$;
revoke all on function public.mc_worker_grupos(text,text,text) from public;
grant execute on function public.mc_worker_grupos(text,text,text) to anon,authenticated;
create or replace function mc_private.staging_snapshot(p_uid text,p_activity text) returns jsonb language plpgsql security definer set search_path='' as $$
declare s mc_private.staging%rowtype;
begin
 perform mc_private.staging_rows(p_uid,p_activity);
 select * into s from mc_private.staging where activity=p_activity;
 if not found or not s.ready or s.updated_at<clock_timestamp()-interval '15 minutes' then
   raise exception using errcode='PT409',message='El padrón todavía no tiene una lectura completa y reciente de Google Sheets.';
 end if;
 return jsonb_build_object('rows',s.rows,'equipos',s.equipos,'revision',s.snapshot_revision::text,'updatedAt',s.updated_at);
end$$;

-- Aplica los cambios de la pestaña Equipos dentro de la transacción del padrón.
-- p_ops: {altas:[{id,equipoGrupo,tira}], renombres:[{id,equipoGrupo,tira}],
-- reactivaciones:[id], archivos:[id], versiones:[{de,a}]}. Los registros
-- (padrón, asistencias, evaluaciones) los reescribe el mismo PADRON_SYNC.
create function mc_private.grupos_aplicar(p_activity text,p_ops jsonb,p_actor text,p_op text) returns void language plpgsql security definer set search_path='' as $$
declare item jsonb;g mc_private.grupos%rowtype;antes jsonb:='{}'::jsonb;autor text;v_rev bigint;mapa jsonb:='[]'::jsonb;
begin
 select record->>'nombre' into autor from mc_private.users where uid=p_actor;
 -- Renombres en dos pasos, para permitir intercambiar nombres en la misma revisión.
 for item in select value from jsonb_array_elements(coalesce(p_ops->'renombres','[]'::jsonb)) loop
  select * into g from mc_private.grupos where id=(item->>'id')::uuid and activity=p_activity and unido_a is null for update;
  if not found then raise exception using errcode='PT409',message='Cambió la lista de equipos/grupos. Volvé a revisar.';end if;
  antes:=antes||jsonb_build_object(g.id::text,jsonb_build_object('equipoGrupo',g.equipo_grupo,'tira',g.tira,'estado',g.estado));
  update mc_private.grupos set unido_a=id where id=g.id;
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
   execute 'update mc_private.inteligencia_cases set categoria=$2,equipo=$3,case_key=activity||''|''||rule_code||''|''||$2||''|''||$3,updated_at=now() where grupo_id=$1' using g.id,g.equipo_grupo,g.tira;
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
 -- Las versiones del nombre anterior pasan al nombre nuevo: una carga hecha con
 -- el nombre anterior (por ejemplo, sin conexión) conserva su revisión.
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

-- Escritura de registros: cada fila de padrón, asistencia y evaluación recibe el ID
-- del grupo de su etiqueta. Con la pestaña Equipos, la revisión del padrón aplica
-- primero los cambios de grupos. Sin ella (puente anterior), un par nuevo sólo se
-- crea desde una carga de padrón. Un grupo archivado no recibe personas activas,
-- asistencias ni evaluaciones.
alter function mc_private.commit_snapshot(jsonb) rename to commit_snapshot_before_grupos;
revoke all on function mc_private.commit_snapshot_before_grupos(jsonb) from public,anon,authenticated,service_role;
create function mc_private.commit_snapshot(p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare v_tipo text:=p#>>'{operation,tipo}';act text:=p->>'activity';item jsonb;fila jsonb;rows jsonb;changes jsonb:='[]'::jsonb;old jsonb;
 gr mc_private.grupos%rowtype;nuevos jsonb:='{}'::jsonb;nuevo jsonb;clave text;etiqueta text;tira text;gid text;result jsonb;n bigint;
 puede_crear boolean:=v_tipo in('PADRON_SYNC','ALTA_PADRON','ALTA_PADRON_LOTE') and jsonb_typeof(p->'grupos') is distinct from 'object';
 con_ops boolean:=v_tipo='PADRON_SYNC' and jsonb_typeof(p->'grupos')='object';
begin
 if v_tipo in('PADRON_SYNC','ALTA_PADRON','ALTA_PADRON_LOTE','BAJA_PADRON','LEGAJO','RESET_DATOS') then perform pg_advisory_xact_lock(3602027);
 else perform pg_advisory_xact_lock_shared(3602027);end if;
 if con_ops and not exists(select 1 from mc_private.receipts where activity=act and id=p#>>'{operation,requestId}') then
  -- Con el bloqueo exclusivo nadie cambia los documentos entre esta comprobación y la del commit.
  for item in select value from jsonb_array_elements(coalesce(p->'changes','[]'::jsonb)) loop
   select data into old from mc_private.records where activity=act and kind=item->>'kind' and key=item->'key';
   if coalesce(old,'null'::jsonb) is distinct from item->'before' then return jsonb_build_object('retry',true);end if;
  end loop;
  for item in select value from jsonb_array_elements(coalesce(p->'fichas','[]'::jsonb)) loop
   select value into old from mc_private.fichas where activity=act and id=item->>'id';
   if coalesce(old,'null'::jsonb) is distinct from item->'before' then return jsonb_build_object('retry',true);end if;
  end loop;
  perform mc_private.grupos_aplicar(act,p->'grupos',p->>'uid',p#>>'{operation,requestId}');
 end if;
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
      -- En la revisión del padrón las asistencias y evaluaciones sólo cambian de nombre.
      if gr.estado='archivado' and (item->>'kind'='padron' and coalesce((fila->>'activo')::boolean,true) or item->>'kind'<>'padron' and v_tipo<>'PADRON_SYNC') then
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
 if con_ops then
  for gid in select jsonb_array_elements_text(coalesce(p#>'{grupos,archivos}','[]'::jsonb)) loop
   select count(*) into n from mc_private.records d cross join lateral jsonb_array_elements(coalesce(d.data->'rows','[]'::jsonb)) r
    where d.activity=act and d.kind='padron' and r->>'grupoId'=gid and coalesce((r->>'activo')::boolean,true);
   if n>0 then
    select * into gr from mc_private.grupos where id=gid::uuid;
    raise exception using errcode='PT409',message='«'||gr.equipo_grupo||' · '||gr.tira||'» todavía tiene '||n||' persona(s) activa(s). Pasalas a otro equipo/grupo o confirmá sus bajas antes de archivarlo.';
   end if;
  end loop;
 end if;
 return result;
end$$;
revoke all on function mc_private.commit_snapshot(jsonb) from public,anon,authenticated;
grant execute on function mc_private.commit_snapshot(jsonb) to service_role;
create or replace function public.mc_commit(p jsonb) returns jsonb language sql security invoker set search_path='' as $$select mc_private.commit_snapshot(p);$$;
revoke all on function public.mc_commit(jsonb) from public,anon,authenticated;
grant execute on function public.mc_commit(jsonb) to service_role;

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
