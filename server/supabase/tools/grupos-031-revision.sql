-- Revisión previa a la migración 031 (sólo lectura).
-- GENERADO por node scripts/build-grupos-revision.cjs desde server/supabase/sql/031_grupos.sql. No editar a mano.
-- Crea funciones temporales de esta sesión (pg_temp) con la misma regla que la
-- migración y muestra: grupos a crear, nombres que se juntan (mayúsculas, tildes o
-- signos), asistencias/evaluaciones del mismo día que chocarían, personas repetidas
-- al unir padrones y posibles duplicados por nombre. "bloquea": true detiene la migración.
-- Correr en el editor SQL de Supabase. No crea ni cambia tablas o datos.
-- scripts/build-grupos-revision.cjs): la revisión previa y la migración usan
-- exactamente las mismas funciones.
-- Normalización: sin tildes, mayúsculas ni signos (igual que fold() en domain.mjs).
create function pg_temp.grupo_fold(v text) returns text language sql immutable set search_path='' as $$
 select btrim(regexp_replace(regexp_replace(lower(normalize(coalesce(v,''),NFD)),'[̀-ͯ]','','g'),'[^[:alnum:]]+',' ','g'));
$$;
create function pg_temp.grupo_etiqueta(v text) returns text language sql immutable set search_path='' as $$
 select regexp_replace(btrim(coalesce(v,'')),'\s+',' ','g');
$$;
create function pg_temp.grupo_tira(v text) returns text language sql immutable set search_path='' as $$
 select coalesce(nullif(pg_temp.grupo_etiqueta(v),''),'General');
$$;
create function pg_temp.grupo_clave(p_grupo text,p_tira text) returns text language sql immutable set search_path='' as $$
 select pg_temp.grupo_fold(p_grupo)||'|'||pg_temp.grupo_fold(pg_temp.grupo_tira(p_tira));
$$;
-- Pares (Equipo/Grupo, Tira) existentes, agrupados por la clave normalizada. Se
-- conserva la grafía con más personas activas y, a igualdad, la más usada.
create function pg_temp.grupos_pares() returns table(activity text,clave text,g text,t text,total_activos bigint,con_profes boolean,n_grafias bigint,todas jsonb)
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
  select p.activity,pg_temp.grupo_etiqueta(p.g) as g,pg_temp.grupo_tira(p.t) as t,p.activos,p.asignado from pares p
  where pg_temp.grupo_etiqueta(p.g)<>'' and p.activity in(select name from mc_private.activities)
 ), grafias as (
  select l.activity,pg_temp.grupo_clave(l.g,l.t) as clave,l.g,l.t,sum(l.activos) as activos,count(*) as usos,bool_or(l.asignado) as asignado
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
create function pg_temp.grupos_revision() returns jsonb language sql stable set search_path='' as $$
 with pares as (select * from pg_temp.grupos_pares()),
 docs as (
  select d.activity,d.kind,d.key,d.data,case when d.kind='padron' then 0 else 1 end as pos
  from mc_private.records d where d.kind in('padron','asistencia','evaluaciones') and jsonb_typeof(d.key)='array'
 ), canon as (
  select d.*,p.clave,case when p.clave is null then d.key
   else jsonb_set(jsonb_set(d.key,array[d.pos::text],to_jsonb(p.g)),array[(d.pos+1)::text],to_jsonb(p.t)) end as nueva
  from docs d left join pares p on p.activity=d.activity and jsonb_array_length(d.key)>d.pos+1
   and pg_temp.grupo_etiqueta(d.key->>d.pos)<>'' and p.clave=pg_temp.grupo_clave(d.key->>d.pos,d.key->>(d.pos+1))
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
select jsonb_pretty(pg_temp.grupos_revision()) as revision;
