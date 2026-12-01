// Equipos/grupos con identidad permanente (migración 031). Datos ficticios.
// Circuito: revisión previa → migración → pestaña Equipos (staging) → revisión y
// aplicación del padrón en Muni360. Actividad deportiva con varias categorías y tiras.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import {createRequire} from 'node:module';import {randomUUID} from 'node:crypto';
import {createHandler} from '../functions/muni360/core.mjs';import {sha,empty,resource} from '../functions/muni360/domain.mjs';
const require=createRequire(import.meta.url),{PGlite}=require(process.env.MUNI_PGLITE_MODULE||'@electric-sql/pglite');
const db=new PGlite();await db.waitReady;
await db.exec("create role anon;create role authenticated;create role service_role;create schema auth;create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;grant usage on schema auth to anon,authenticated,service_role;grant execute on function auth.jwt() to anon,authenticated,service_role;");
const sql=name=>fs.readFileSync(new URL('../sql/'+name,import.meta.url),'utf8');
for(const name of ['001_core.sql','002_import.sql','003_projection.sql','004_import_checksums.sql','007_permission_contract.sql','013_fast_load_and_dashboard.sql','019_team_access.sql','020_team_access_colonia_coyfd.sql'])await db.exec(sql(name));
await db.exec("create schema mp_private;create function mp_private.mp_worker_auth(p_secret text) returns void language plpgsql as $$begin if p_secret is distinct from 'worker-test' then raise exception using errcode='42501',message='Invalid worker';end if;end$$;revoke all on function mp_private.mp_worker_auth(text) from public;");
const A='Básquet de prueba',COL='Colonia',areas=[A,COL],secret='mci_'+'a'.repeat(64),idSecret='b'.repeat(64),version='11111111-2222-4333-8444-555555555555';
const user=(uid,rol,extra={})=>({uid,email:uid+'@example.invalid',nombre:uid,rol,status:'activo',areas,capabilities:{},version,revision:0,expiresAt:null,...extra});
const users=[user('owner','Dirección UGI'),user('coord','Coordinación',{areas:[A]}),user('coordcol','Coordinación',{areas:[COL]}),
 user('teacher','Profe',{teams:{[A]:[{categoria:'Sub-13',equipo:'A'}]}}),user('reader','Consulta',{areas:[A]})];
await db.query("insert into mc_private.settings values(true,'muni360-ugi-ensayo','owner',$1,$2,'preparing',$3,now()+interval '1 day')",[idSecret,JSON.stringify(areas),sha(secret)]);
async function rpc(name,args,role='service_role'){
 await db.exec('begin');try{await db.exec('set local role '+role);const entries=Object.entries(args),params=entries.map((_,i)=>'$'+(i+1)).join(',');const r=await db.query('select public.'+name+'('+params+') as value',entries.map(([k,v])=>v&&typeof v==='object'?JSON.stringify(v):v));await db.exec('commit');return r.rows[0].value;}
 catch(e){await db.exec('rollback');if(e.code==='PT409'){e.code='CONFLICTO';e.status=409;}else if(e.code==='42501')e.code='PERMISOS';throw e;}
}
async function importUnit(unit,value){const body=JSON.stringify(value),hash=sha(body);await rpc('mc_import_part',{p_secret:secret,p_unit:unit,p_part:0,p_total:1,p_checksum:hash,p_body:body},'anon');return rpc('mc_import_unit',{p_unit:unit,p_checksum:hash});}
await importUnit('global',{config:{owner:'owner',project:'muni360-ugi-ensayo',idSecret,areas},users:{users,history:{}},identities:[]});
// Padrón ficticio: «sub 13 · a» es la misma tira escrita distinto (se unifica en la migración).
const persona=(id,apellido,nombre,categoria,equipo,extra={})=>({id,categoria,equipo,jugador:apellido+' '+nombre,apellido,nombre,dni:'',...extra});
const state=empty();
state.padron=[persona('p1','Ficticia','Ana','Sub-13','A'),persona('p2','Ficticio','Beto','Sub-13','A'),persona('p3','Ficticia','Caro','sub 13','a'),
 persona('p5','Ficticia','Eva','Sub-13','B'),persona('p6','Ficticio','Fede','Sub-15','A'),persona('p4','Ficticio','Dani','Sub 9','B',{activo:false,bajaFecha:'2026-10-01',bajaPor:'owner'})];
state.asistencia=[{fecha:'2026-11-20',categoria:'Sub-13',equipo:'A',jugador:'Ficticia Ana',jugadorId:'p1',estado:'P | Sem:N',clima:'N',puntosCiudad:''}];
state.evaluaciones=[{fecha:'2026-11-20',categoria:'Sub-13',equipo:'A',jugador:'Ficticia Ana',jugadorId:'p1',notas:{Tiro:7}}];state.gestos=['Tiro'];
const archives={temporada_1:{id:'temporada_1',fecha:'2025-12-20T00:00:00.000Z',modo:'TEMPORADA',autor:'owner',temporada:1,state:{...empty(),padron:[persona('p9','Ficticia','Eli','Infantiles','General')]}}};
await importUnit(A,{name:A,state,meta:{temporada:2,version:0},versions:{},receipts:[],audit:{},archives});
await importUnit(COL,{name:COL,state:empty(),meta:{temporada:1,version:0},versions:{},receipts:[],audit:{},archives:{}});
await db.exec("update mc_private.activities set enabled=true;update mc_private.settings set mode='ready',import_hash=null,import_expires=null;");
for(const name of ['005_maintenance.sql','006_staging.sql','014_inteligencia.sql','015_surveys.sql','021_staging_padron.sql','022_padron_full_read.sql','023_padron_snapshot.sql','024_personas_inscripciones.sql','025_evaluation_id_load.sql','026_padron_single_source_backup.sql','027_reset_pruebas.sql','028_reset_pruebas_seguro.sql','029_reset_cancelar.sql'])await db.exec(sql(name));
await db.query("insert into mc_private.inteligencia_cases(case_key,activity,categoria,equipo,rule_code,title,summary) values($1,$2,'Sub-13','A','CAIDA_ASISTENCIA','Caída de asistencia','Prueba')",[A+'|CAIDA_ASISTENCIA|Sub-13|A',A]);
await db.query("insert into mc_private.surveys(public_code,activity,categoria,equipo,title,created_by) values('PRUEBA1',$1,'Sub-13','A','Cuestionario ficticio','owner')",[A]);
await db.query("insert into mc_private.sheet_targets(activity,sheet_id) values($1,'SHEET_BASQUET_PRUEBA_0000000000'),($2,'SHEET_COLONIA_PRUEBA_000000000')",[A,COL]);

const handler=uid=>createHandler({rpc,verify:async()=>({uid,email:uid+'@example.invalid',nombre:uid})});
const call=(uid,body,path='/api/operations')=>handler(uid)({token:'SQL_TEST_NOT_GOOGLE',path,body});
const read=(uid,deporte=A)=>call(uid,{tipo:'LECTURA',deporte});
const q=async(text,params=[])=>(await db.query(text,params)).rows;
const sheet={[A]:'SHEET_BASQUET_PRUEBA_0000000000',[COL]:'SHEET_COLONIA_PRUEBA_000000000'};
const worker=(name,args)=>rpc(name,{p_secret:'worker-test',...args},'anon');
const catalogo=(deporte=A)=>worker('mc_worker_grupos',{p_activity:deporte,p_sheet:sheet[deporte]});
// Lo que el puente envía desde la pestaña Equipos y desde CargaPadron.
const setEquipos=(rows,deporte=A)=>worker('mc_worker_equipos',{p_activity:deporte,p_sheet:sheet[deporte],p_rows:rows.map((r,i)=>({fila:i+2,...r}))});
const setCarga=(rows,deporte=A)=>db.query('insert into mc_private.staging(activity,rows,ready,updated_at,snapshot_revision) values($1,$2,true,now(),1) on conflict(activity) do update set rows=excluded.rows,ready=true,updated_at=now(),snapshot_revision=mc_private.staging.snapshot_revision+1',[deporte,JSON.stringify(rows.map((r,i)=>({fila:i+2,dni:'',...r})))]);
const filaId=id=>'f0000000-0000-4000-8000-'+id.replace(/\D/g,'').padStart(12,'0');
const fila=(id,apellido,nombre,categoria,equipo)=>({filaId:filaId(id),apellido,nombre,categoria,equipo});
const preview=(uid,decisiones={},deporte=A)=>call(uid,{deporte,decisiones},'/api/padron/preview');
const aplicar=async(uid,pv,extra={},deporte=A)=>call(uid,{tipo:'PADRON_SYNC',deporte,requestId:randomUUID(),accessVersion:(await call(uid,{},'/api/me')).profile.version,revision:pv.revision,temporada:pv.temporada,hash:pv.hash,decisiones:{},...extra});
const grupoId=async(equipoGrupo,tira,deporte=A)=>(await q('select id from mc_private.grupos where activity=$1 and equipo_grupo=$2 and tira=$3',[deporte,equipoGrupo,tira]))[0]?.id;
const rowsOf=async(kind,deporte=A)=>(await q("select d.key,r.value from mc_private.records d cross join lateral jsonb_array_elements(d.data->'rows') r where d.activity=$1 and d.kind=$2",[deporte,kind])).map(r=>({key:r.key,...r.value}));
const persona_=async id=>(await rowsOf('padron')).find(r=>r.id===id);
const contarGrupos=async()=>(await q('select count(*)::int as n from mc_private.grupos where activity=$1',[A]))[0].n;
function operation(s,tipo,extra={}){const d={tipo,deporte:A,fecha:'2026-11-21',...extra},key=resource(d),rk=resource({tipo:'PADRON',categoria:d.categoria,equipo:d.equipo});
 return {...d,requestId:randomUUID(),accessVersion:s.accessVersion||version,revision:s.versiones[key]||0,temporada:s.temporada,rosterRevision:s.versiones[rk]||0,roster:s.padron.filter(p=>p.categoria===d.categoria&&p.equipo===d.equipo).map(p=>[p.id,p.jugador])};}
let revisionPrevia;

await test('revisión previa: misma regla que la migración; muestra uniones, choques del mismo día y personas repetidas',async()=>{
 await db.exec(fs.readFileSync(new URL('../tools/grupos-031-revision.sql',import.meta.url),'utf8'));
 revisionPrevia=(await q('select pg_temp.grupos_revision() as r'))[0].r;
 assert.equal(revisionPrevia.bloquea,false);
 assert.deepEqual(revisionPrevia.uniones.map(u=>[u.actividad,u.nombre.equipoGrupo,u.nombre.tira,u.grafias.length]),[[A,'Sub-13','A',2]]);
 assert.deepEqual(revisionPrevia.grupos.filter(g=>g.actividad===A).map(g=>[g.equipoGrupo,g.tira,g.estado]),[['Infantiles','General','archivado'],['Sub 9','B','archivado'],['Sub-13','A','activo'],['Sub-13','B','activo'],['Sub-15','A','activo']]);
 // «Sub-13 · A» y «SUB 13 · a»: la regla ignora mayúsculas, tildes y signos (no sólo espacios).
 await db.exec('begin');
 try{
  const doc=(cat,eq,rows)=>JSON.stringify({kind:'x',rows});
  await db.query("insert into mc_private.records values($1,'asistencia',$2,$3)",[A,JSON.stringify(['2026-11-20','SUB 13','a']),doc('','',[{fecha:'2026-11-20',categoria:'SUB 13',equipo:'a',jugador:'Ficticio Beto',jugadorId:'p2',estado:'A | Sem:N'}])]);
  await db.query("insert into mc_private.records values($1,'padron',$2,$3)",[A,JSON.stringify(['Sub_13','A']),doc('','',[persona('p1','Ficticia','Ana','Sub_13','A'),persona('p7','Ficticia','Ana','Sub_13','A')])]);
  const r=(await q('select pg_temp.grupos_revision() as r'))[0].r;
  assert.equal(r.bloquea,true);
  assert.deepEqual(r.conflictos.map(c=>[c.tipo,c.registros.length]),[['asistencia',2]]);
  assert.deepEqual(r.personasRepetidas.map(p=>p.id),['p1']);
  assert.deepEqual(r.posiblesDuplicados.map(p=>p.ids.sort()),[['p1','p7']]);
  await assert.rejects(()=>db.exec(sql('031_grupos.sql').replace(/^begin;$/m,'').replace(/^commit;\s*$/m,'')),/se detuvo/);
 }finally{await db.exec('rollback');}
 assert.equal((await q("select to_regclass('mc_private.grupos') as t"))[0].t,null);
});

await test('migración 031: crea exactamente lo que mostró la revisión, unifica grafías y completa las referencias',async()=>{
 await db.exec(sql('031_grupos.sql'));
 const all=await q("select equipo_grupo,tira,estado from mc_private.grupos where activity=$1 order by equipo_grupo,tira",[A]);
 assert.deepEqual(all.map(g=>[g.equipo_grupo,g.tira,g.estado]),revisionPrevia.grupos.filter(g=>g.actividad===A).map(g=>[g.equipoGrupo,g.tira,g.estado]));
 const sub13=await grupoId('Sub-13','A');
 assert.equal((await persona_('p3')).grupoId,sub13);assert.equal((await persona_('p3')).categoria,'Sub-13');
 assert.ok((await rowsOf('asistencia')).every(r=>r.grupoId===sub13));
 assert.deepEqual((await q("select record from mc_private.users where uid='teacher'"))[0].record.teams[A],[{categoria:'Sub-13',equipo:'A',grupoId:sub13}]);
 assert.equal((await q('select grupo_id from mc_private.inteligencia_cases'))[0].grupo_id,sub13);
 assert.equal((await q('select grupo_id from mc_private.surveys'))[0].grupo_id,sub13);
 assert.deepEqual((await q("select mc_private.grupos_migrar('repetida') as r"))[0].r,{creados:0,variantes:[],actividades:[]});
});

await test('032: la pestaña Equipos se habilita por actividad en la base; deshabilitada no recibe ni usa Equipos',async()=>{
 await db.exec(sql('032_equipos_habilitados.sql'));
 const config=deporte=>worker('mc_worker_grupos_config',{p_activity:deporte,p_sheet:sheet[deporte]});
 assert.deepEqual(await config(A),{habilitado:false,grupos:[]});
 assert.equal((await config(COL)).habilitado,true);
 await assert.rejects(()=>setEquipos([]),/no está habilitada/);
 // Filas de Equipos que hubieran quedado de una habilitación anterior no se usan.
 await setCarga([fila('p1','Ficticia','Ana','Sub-13','A')]);
 await q("update mc_private.staging set equipos='[]'::jsonb where activity=$1",[A]);
 assert.equal((await preview('coord',{[filaId('p1')]:{action:'vincular',id:'p1'}})).grupos,null);
 await q("update mc_private.activities set equipos_habilitado=true where name=$1",[A]);
 assert.equal((await config(A)).grupos.length,5);
 assert.deepEqual((await setEquipos([])).ok,true);
});

await test('permisos: Dirección ve todo, Coordinación sus actividades, Profe sólo lo asignado; los cambios no van por API',async()=>{
 const list=(uid,deporte=A)=>call(uid,{deporte},'/api/grupos/list');
 assert.equal((await list('owner')).grupos.length,5);assert.equal((await list('coord')).puedeAdministrar,true);
 assert.deepEqual((await list('teacher')).grupos.map(g=>g.equipoGrupo+' · '+g.tira),['Sub-13 · A']);
 assert.equal((await list('reader')).puedeAdministrar,false);
 await assert.rejects(()=>list('coordcol'),e=>e.code==='PERMISOS');
 await assert.rejects(()=>call('coord',{deporte:A,requestId:randomUUID()},'/api/grupos/renombrar'),e=>e.status===404);
 await assert.rejects(()=>rpc('mc_grupos',{p_action:'renombrar',p:{actorUid:'owner',activity:A}}),/pestaña Equipos/);
 await assert.rejects(()=>q("delete from mc_private.grupos where activity=$1",[A]),/no se borran/);
 await assert.rejects(()=>q("update mc_private.grupos_historial set tipo='ALTA'"),/no se modifica/);
 await assert.rejects(()=>setEquipos([],COL).then(()=>worker('mc_worker_equipos',{p_activity:A,p_sheet:sheet[COL],p_rows:[]})),/Destino de equipos inválido/);
});

// Equipos tal como lo deja el puente al sembrar la pestaña con el catálogo.
const equiposDesdeCatalogo=async(deporte=A)=>(await catalogo(deporte)).map(g=>({grupoId:g.id,equipoGrupo:g.equipoGrupo,tira:g.tira,estado:g.estado==='activo'?'Activo':'Archivado'}));
let equipos,carga;
await test('pestaña Equipos y CargaPadron coinciden: la revisión no propone cambios de grupos y vincula las filas',async()=>{
 equipos=await equiposDesdeCatalogo();await setEquipos(equipos);
 carga=[fila('p1','Ficticia','Ana','Sub-13','A'),fila('p2','Ficticio','Beto','Sub-13','A'),fila('p3','Ficticia','Caro','Sub-13','A'),fila('p5','Ficticia','Eva','Sub-13','B'),fila('p6','Ficticio','Fede','Sub-15','A')];
 await setCarga(carga);
 const decisiones=Object.fromEntries(['p1','p2','p3','p5','p6'].map(id=>[filaId(id),{action:'vincular',id}]));
 const pv=await preview('coord',decisiones);
 assert.deepEqual(pv.grupos,{altas:[],renombres:[],archivos:[],reactivaciones:[],errores:[],faltantes:[]});
 assert.deepEqual(pv.errores,[]);assert.deepEqual(pv.movimientos,[]);
 await aplicar('coord',pv,{decisiones});
 assert.ok((await rowsOf('padron')).filter(r=>r.activo!==false).every(r=>r.sheetRowId));
});

let offlineAsistencia,offlineEvaluacion,sub13;
await test('renombre «Sub-13 · A» → «Sub-13 · Azul» con CargaPadron todavía en el nombre anterior: mismo grupoId, sin grupos nuevos ni movimientos',async()=>{
 sub13=await grupoId('Sub-13','A');const antes=await contarGrupos();
 // Un Profe deja dos cargas sin conexión, hechas con el nombre anterior.
 const t=await read('teacher');
 offlineAsistencia=operation(t,'ASISTENCIA',{categoria:'Sub-13',equipo:'A',datos:{'Ficticia Ana':'P | Sem:V','Ficticio Beto':'A | Sem:N','Ficticia Caro':'T | Sem:N'}});
 offlineEvaluacion=operation(t,'EVALUACION',{categoria:'Sub-13',equipo:'A',jugador:'Ficticio Beto',subjectId:'p2',notas:{Tiro:8}});
 equipos=equipos.map(e=>e.grupoId===sub13?{...e,tira:'Azul'}:e);await setEquipos(equipos);
 const pv=await preview('coord');
 assert.deepEqual(pv.grupos.renombres.map(r=>[r.id,r.de.tira,r.a.tira]),[[sub13,'A','Azul']]);
 assert.deepEqual(pv.grupos.altas,[]);assert.deepEqual(pv.movimientos,[]);assert.deepEqual(pv.altas,[]);assert.deepEqual(pv.errores,[]);
 assert.deepEqual(pv.nombresAnteriores.map(n=>[n.jugador,n.de.equipo,n.a.equipo]).sort(),[['Ficticia Ana','A','Azul'],['Ficticia Caro','A','Azul'],['Ficticio Beto','A','Azul']]);
 await aplicar('coord',pv);
 assert.equal(await contarGrupos(),antes);
 const padron=(await rowsOf('padron')).filter(r=>['p1','p2','p3'].includes(r.id));
 assert.ok(padron.every(r=>r.grupoId===sub13&&r.categoria==='Sub-13'&&r.equipo==='Azul'&&r.activo!==false));
 const [asis]=await rowsOf('asistencia');
 assert.deepEqual([asis.grupoId,asis.equipo,asis.nombreRegistro],[sub13,'Azul',{categoria:'Sub-13',equipo:'A'}]);
 assert.deepEqual((await rowsOf('evaluaciones'))[0].nombreRegistro,{categoria:'Sub-13',equipo:'A'});
 const versiones=(await q('select key from mc_private.versions where activity=$1',[A])).map(r=>r.key);
 assert.ok(!versiones.some(k=>k.includes('"sub-13","a"')));
 assert.deepEqual((await q("select record from mc_private.users where uid='teacher'"))[0].record.teams[A],[{categoria:'Sub-13',equipo:'Azul',grupoId:sub13}]);
 assert.deepEqual((await q("select distinct grupo_id,equipo from mc_private.inscripciones where activity=$1 and person_id in('p1','p2','p3')",[A])),[{grupo_id:sub13,equipo:'Azul'}]);
 assert.equal((await q("select count(*)::int as n from mc_private.movimientos_padron m join mc_private.inscripciones i on i.id=m.inscription_id where i.person_id='p1' and m.tipo='MOVIMIENTO'"))[0].n,0);
 assert.equal((await q('select case_key from mc_private.inteligencia_cases'))[0].case_key,A+'|CAIDA_ASISTENCIA|Sub-13|Azul');
 assert.deepEqual((await q("select tipo,antes->>'tira' as antes,despues->>'tira' as despues from mc_private.grupos_historial where grupo_id=$1 and tipo='RENOMBRE'",[sub13])),[{tipo:'RENOMBRE',antes:'A',despues:'Azul'}]);
 // La planilla sigue con el nombre anterior: la revisión no propone cambios, sólo avisa.
 const again=await preview('coord');
 assert.equal(again.sinCambios,5);assert.deepEqual(again.grupos.renombres,[]);assert.equal(again.nombresAnteriores.length,3);
});

await test('cargas sin conexión hechas con el nombre anterior se recuperan solas y conservan el nombre con que se tomaron',async()=>{
 const r1=await call('teacher',offlineAsistencia);assert.equal(r1.ok,true);
 const r2=await call('teacher',offlineEvaluacion);assert.equal(r2.ok,true);
 assert.equal((await call('teacher',offlineAsistencia)).requestId,offlineAsistencia.requestId);
 const asis=(await rowsOf('asistencia')).filter(r=>r.fecha==='2026-11-21');
 assert.equal(asis.length,3);assert.ok(asis.every(r=>r.grupoId===sub13&&r.equipo==='Azul'&&r.nombreRegistro.equipo==='A'));
 const ev=(await rowsOf('evaluaciones')).find(r=>r.jugadorId==='p2');assert.deepEqual([ev.grupoId,ev.equipo,ev.nombreRegistro.equipo,ev.notas.Tiro],[sub13,'Azul','A',8]);
 const t=await read('teacher');assert.ok(t.padron.every(p=>p.equipo==='Azul'));
 await call('teacher',operation(t,'ASISTENCIA',{categoria:'Sub-13',equipo:'Azul',fecha:'2026-11-22',datos:{'Ficticia Ana':'P | Sem:N','Ficticio Beto':'P | Sem:N','Ficticia Caro':'P | Sem:N'}}));
 assert.ok((await rowsOf('asistencia')).filter(r=>r.fecha==='2026-11-22').every(r=>!r.nombreRegistro));
});

let sub15a,sub15b;
await test('archivar con personas: se descarta con error; pasando a la persona a una tira nueva se archiva y la asignación queda en pausa',async()=>{
 sub15a=await grupoId('Sub-15','A');
 const list=await call('coord',{deporte:A},'/api/team-access/list'),teacher=list.teachers.find(t=>t.uid==='teacher');
 await call('coord',{deporte:A,team:{categoria:'Sub-15',equipo:'A'},changes:[{uid:'teacher',revision:teacher.revision,assigned:true}]},'/api/team-access/save-team');
 equipos=equipos.map(e=>e.grupoId===sub15a?{...e,estado:'Archivado'}:e);await setEquipos(equipos);
 let pv=await preview('coord');
 assert.deepEqual(pv.grupos.archivos,[]);assert.match(pv.grupos.errores[0].motivo,/tiene 1 persona\(s\) activa\(s\)/);
 sub15b=randomUUID();
 equipos=[...equipos,{grupoId:sub15b,equipoGrupo:'Sub-15',tira:'B',estado:'Activo'}];await setEquipos(equipos);
 carga=carga.map(c=>c.filaId===filaId('p6')?{...c,equipo:'B'}:c);await setCarga(carga);
 pv=await preview('coord');
 assert.deepEqual(pv.grupos.altas.map(a=>[a.id,a.tira]),[[sub15b,'B']]);assert.deepEqual(pv.grupos.archivos.map(a=>a.id),[sub15a]);
 assert.deepEqual(pv.movimientos.map(m=>[m.jugador,m.de.equipo,m.equipo]),[['Ficticio Fede','A','B']]);
 await aplicar('coord',pv);
 assert.equal((await persona_('p6')).grupoId,sub15b);
 assert.deepEqual((await q('select estado,origen from mc_private.grupos where id=$1',[sub15b])),[{estado:'activo',origen:'sheets'}]);
 assert.equal((await q('select estado from mc_private.grupos where id=$1',[sub15a]))[0].estado,'archivado');
 const [rec]=await q("select record from mc_private.users where uid='teacher'");
 assert.equal(rec.record.teams[A].find(t=>t.grupoId===sub15a).archivado,true);
 assert.deepEqual((await call('teacher',{deporte:A},'/api/grupos/list')).grupos.map(g=>g.id),[sub13]);
});

await test('reactivar desde Equipos restablece la asignación en pausa',async()=>{
 equipos=equipos.map(e=>e.grupoId===sub15a?{...e,estado:'Activo'}:e);await setEquipos(equipos);
 const pv=await preview('coord');assert.deepEqual(pv.grupos.reactivaciones.map(r=>r.id),[sub15a]);
 await aplicar('coord',pv);
 assert.deepEqual((await call('teacher',{deporte:A},'/api/grupos/list')).grupos.map(g=>g.id).sort(),[sub13,sub15a].sort());
});

await test('archivar un grupo cuya persona sale de la planilla exige confirmar la baja',async()=>{
 const sub13b=await grupoId('Sub-13','B');
 equipos=equipos.map(e=>e.grupoId===sub13b?{...e,estado:'Archivado'}:e);await setEquipos(equipos);
 carga=carga.filter(c=>c.filaId!==filaId('p5'));await setCarga(carga);
 const pv=await preview('coord');
 assert.deepEqual(pv.grupos.archivos.map(a=>[a.id,a.requiereBajas]),[[sub13b,1]]);assert.deepEqual(pv.bajasPropuestas.map(b=>b.id),['p5']);
 await assert.rejects(()=>aplicar('coord',pv),/confirmá las bajas/);
 await aplicar('coord',pv,{bajas:['p5']});
 assert.equal((await persona_('p5')).activo,false);assert.equal((await persona_('p5')).grupoId,sub13b);
 assert.equal((await q('select estado from mc_private.grupos where id=$1',[sub13b]))[0].estado,'archivado');
});

await test('errores de Equipos y CargaPadron: nombres repetidos, filas copiadas, nombre archivado, grupo fuera de Equipos y fila borrada',async()=>{
 const base=equipos,sub13b=await grupoId('Sub-13','B');
 await setEquipos([...base.filter(e=>e.grupoId!==sub15b),
  {grupoId:randomUUID(),equipoGrupo:'Sub-17',tira:'A',estado:'Activo'},{grupoId:randomUUID(),equipoGrupo:'SUB 17',tira:'a',estado:'Activo'},
  {...base.find(e=>e.grupoId===sub13),tira:'Copia'},{grupoId:randomUUID(),equipoGrupo:'Sub-13',tira:'b',estado:'Activo'}]);
 await setCarga([...carga,fila('p8','Ficticia','Gala','Mini','Única')]);
 const pv=await preview('coord');
 const motivos=pv.grupos.errores.map(e=>e.motivo).join('\n');
 assert.match(motivos,/Nombre repetido/);assert.match(motivos,/repite el identificador/);assert.match(motivos,/Nombre repetido \(fila \d+\): ese equipo\/grupo está archivado/);
 assert.deepEqual(pv.grupos.faltantes.map(f=>f.id),[sub15b]);
 assert.match(pv.errores.map(e=>e.motivo).join('\n'),/«Mini · Única» no está en la pestaña Equipos/);
 assert.ok(!pv.grupos.renombres.length&&pv.grupos.altas.length===1);
 assert.equal(sub13b,await grupoId('Sub-13','B'));
 await setEquipos(base);await setCarga(carga);
});

await test('intercambiar dos nombres en una revisión no mueve personas por error y conserva los IDs',async()=>{
 const swap=e=>e.grupoId===sub13?{...e,equipoGrupo:'Sub-15',tira:'B'}:e.grupoId===sub15b?{...e,equipoGrupo:'Sub-13',tira:'Azul'}:e;
 equipos=equipos.map(swap);await setEquipos(equipos);
 let pv=await preview('coord');
 assert.equal(pv.grupos.renombres.length,2);assert.deepEqual(pv.movimientos,[]);
 // «Sub-15 · B» era el nombre de otro grupo hasta esta revisión: la fila pide elegir de nuevo.
 assert.deepEqual(pv.errores.map(e=>[e.jugador,/cambió de equipo\/grupo en esta revisión/.test(e.motivo)]),[['Ficticio Fede',true]]);
 // «Sub-13 · A» sólo fue nombre del grupo de Ana, Beto y Caro: siguen en su grupo.
 assert.deepEqual(pv.nombresAnteriores.map(n=>[n.jugador,n.a.categoria+' · '+n.a.equipo]).sort(),[['Ficticia Ana','Sub-15 · B'],['Ficticia Caro','Sub-15 · B'],['Ficticio Beto','Sub-15 · B']]);
 carga=carga.map(c=>['p1','p2','p3'].map(filaId).includes(c.filaId)?{...c,categoria:'Sub-15',equipo:'B'}:c.filaId===filaId('p6')?{...c,categoria:'Sub-13',equipo:'Azul'}:c);await setCarga(carga);
 pv=await preview('coord');assert.deepEqual(pv.errores,[]);assert.deepEqual(pv.movimientos,[]);
 await aplicar('coord',pv);
 for(const id of ['p1','p2','p3'])assert.deepEqual([(await persona_(id)).grupoId,(await persona_(id)).equipo],[sub13,'B']);
 assert.deepEqual([(await persona_('p6')).grupoId,(await persona_('p6')).equipo],[sub15b,'Azul']);
 assert.ok((await rowsOf('asistencia')).filter(r=>r.fecha==='2026-11-20').every(r=>r.grupoId===sub13&&r.categoria==='Sub-15'&&r.nombreRegistro.equipo==='A'));
});

await test('Colonia es independiente: puede usar el mismo nombre con otro ID',async()=>{
 const id=randomUUID();await setEquipos([{grupoId:id,equipoGrupo:'Sub-15',tira:'B',estado:'Activo'}],COL);await setCarga([fila('p20','Ficticia','Hebe','Sub-15','B')],COL);
 const pv=await preview('coordcol',{},COL);assert.deepEqual(pv.grupos.altas.map(a=>a.id),[id]);
 await aplicar('coordcol',pv,{},COL);
 assert.notEqual(id,await grupoId('Sub-15','B'));assert.equal(await grupoId('Sub-15','B',COL),id);
 await assert.rejects(()=>preview('coordcol'),e=>e.code==='PERMISOS');
});

await test('la base rechaza registros en grupos archivados o inexistentes aunque lleguen sin pasar por la revisión',async()=>{
 const base={uid:'owner',actorVersion:version,activity:A,hash:'x',resource:'r',rosterKey:'k',checkRoster:false,rosterChanged:false,baseVersion:0,fichas:[],archive:null,audit:{tipo:'ASISTENCIA'}};
 const payload=(categoria,equipo)=>({...base,operation:{tipo:'ASISTENCIA',requestId:randomUUID(),temporada:2,revision:0},changes:[{kind:'asistencia',key:['2026-11-24',categoria,equipo],before:null,after:{kind:'asistencia',rows:[{fecha:'2026-11-24',categoria,equipo,jugador:'X',estado:'P | Sem:N'}]}}]});
 await assert.rejects(()=>rpc('mc_commit',{p:payload('Sub-13','B')}),/archivado/);
 await assert.rejects(()=>rpc('mc_commit',{p:payload('Fantasma','A')}),/no existe/);
 await assert.rejects(()=>rpc('mc_commit',{p:payload('SUB 15','b')}),/ya existe como «Sub-15 · B»/);
});

await test('la revisión previa generada está al día con la migración',()=>{
 const r=require('node:child_process').spawnSync(process.execPath,['scripts/build-grupos-revision.cjs','--check'],{cwd:new URL('../../../',import.meta.url).pathname,encoding:'utf8'});
 assert.equal(r.status,0,r.stderr);
});
await db.close();
