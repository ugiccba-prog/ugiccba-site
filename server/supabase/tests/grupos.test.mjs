// Identidad permanente de equipos/grupos (migración 031). Datos ficticios.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import {createRequire} from 'node:module';import {randomUUID} from 'node:crypto';
import {createHandler} from '../functions/muni360/core.mjs';import {sha,empty,resource} from '../functions/muni360/domain.mjs';
const require=createRequire(import.meta.url),{PGlite}=require(process.env.MUNI_PGLITE_MODULE||'@electric-sql/pglite');
const db=new PGlite();await db.waitReady;
await db.exec("create role anon;create role authenticated;create role service_role;create schema auth;create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;grant usage on schema auth to anon,authenticated,service_role;grant execute on function auth.jwt() to anon,authenticated,service_role;");
const sql=name=>fs.readFileSync(new URL('../sql/'+name,import.meta.url),'utf8');
for(const name of ['001_core.sql','002_import.sql','003_projection.sql','004_import_checksums.sql','007_permission_contract.sql','013_fast_load_and_dashboard.sql','019_team_access.sql','020_team_access_colonia_coyfd.sql'])await db.exec(sql(name));
await db.exec("create schema mp_private;create function mp_private.mp_worker_auth(p_secret text) returns void language plpgsql as $$begin if p_secret is distinct from 'worker-test' then raise exception using errcode='42501',message='Invalid worker';end if;end$$;revoke all on function mp_private.mp_worker_auth(text) from public;");
const A='Actividad de prueba',COL='Colonia',areas=[A,COL],secret='mci_'+'a'.repeat(64),idSecret='b'.repeat(64),version='11111111-2222-4333-8444-555555555555';
const user=(uid,rol,extra={})=>({uid,email:uid+'@example.invalid',nombre:uid,rol,status:'activo',areas,capabilities:{},version,revision:0,expiresAt:null,...extra});
const users=[user('owner','Dirección UGI'),user('coord','Coordinación',{areas:[A]}),user('coordcol','Coordinación',{areas:[COL]}),
 user('teacher','Profe',{teams:{[A]:[{categoria:'Mini',equipo:'A'}]}}),user('reader','Consulta',{areas:[A]})];
await db.query("insert into mc_private.settings values(true,'muni360-ugi-ensayo','owner',$1,$2,'preparing',$3,now()+interval '1 day')",[idSecret,JSON.stringify(areas),sha(secret)]);
async function rpc(name,args,role='service_role'){
 await db.exec('begin');try{await db.exec('set local role '+role);const entries=Object.entries(args),params=entries.map((_,i)=>'$'+(i+1)).join(',');const r=await db.query('select public.'+name+'('+params+') as value',entries.map(([k,v])=>v&&typeof v==='object'?JSON.stringify(v):v));await db.exec('commit');return r.rows[0].value;}
 catch(e){await db.exec('rollback');if(e.code==='PT409'){e.code='CONFLICTO';e.status=409;}else if(e.code==='42501')e.code='PERMISOS';throw e;}
}
async function importUnit(unit,value){const body=JSON.stringify(value),hash=sha(body);await rpc('mc_import_part',{p_secret:secret,p_unit:unit,p_part:0,p_total:1,p_checksum:hash,p_body:body},'anon');return rpc('mc_import_unit',{p_unit:unit,p_checksum:hash});}
await importUnit('global',{config:{owner:'owner',project:'muni360-ugi-ensayo',idSecret,areas},users:{users,history:{}},identities:[]});
const state=empty();
state.padron=[{id:'p1',categoria:'Mini',equipo:'A',jugador:'Ana Ficticia',dni:''},{id:'p2',categoria:'Mini',equipo:'A',jugador:'Beto Ficticio',dni:''},
 {id:'p3',categoria:'mini',equipo:'a',jugador:'Caro Ficticia',dni:''},{id:'p4',categoria:'Sub 9',equipo:'B',jugador:'Dani Ficticio',dni:'',activo:false,bajaFecha:'2026-10-01',bajaPor:'owner'}];
state.asistencia=[{fecha:'2026-11-20',categoria:'Mini',equipo:'A',jugador:'Ana Ficticia',jugadorId:'p1',estado:'P | Sem:N',clima:'N',puntosCiudad:''}];
state.evaluaciones=[{fecha:'2026-11-20',categoria:'Mini',equipo:'A',jugador:'Ana Ficticia',jugadorId:'p1',notas:{Tiro:7}}];state.gestos=['Tiro'];
const archives={temporada_1:{id:'temporada_1',fecha:'2025-12-20T00:00:00.000Z',modo:'TEMPORADA',autor:'owner',temporada:1,state:{...empty(),padron:[{id:'p9',categoria:'Infantiles',equipo:'General',jugador:'Eli Ficticia'}]}}};
await importUnit(A,{name:A,state,meta:{temporada:2,version:0},versions:{},receipts:[],audit:{},archives});
await importUnit(COL,{name:COL,state:empty(),meta:{temporada:1,version:0},versions:{},receipts:[],audit:{},archives:{}});
await db.exec("update mc_private.activities set enabled=true;update mc_private.settings set mode='ready',import_hash=null,import_expires=null;");
for(const name of ['005_maintenance.sql','006_staging.sql','014_inteligencia.sql','015_surveys.sql','021_staging_padron.sql','022_padron_full_read.sql','023_padron_snapshot.sql','024_personas_inscripciones.sql','025_evaluation_id_load.sql','026_padron_single_source_backup.sql','027_reset_pruebas.sql','028_reset_pruebas_seguro.sql','029_reset_cancelar.sql'])await db.exec(sql(name));
await db.query("insert into mc_private.inteligencia_cases(case_key,activity,categoria,equipo,rule_code,title,summary) values($1,$2,'Mini','A','CAIDA_ASISTENCIA','Caída de asistencia en Mini · A','Prueba')",[A+'|CAIDA_ASISTENCIA|Mini|A',A]);
await db.query("insert into mc_private.surveys(public_code,activity,categoria,equipo,title,created_by) values('PRUEBA1',$1,'Mini','A','Cuestionario ficticio','owner')",[A]);
await db.exec(sql('031_grupos.sql'));

const handler=uid=>createHandler({rpc,verify:async()=>({uid,email:uid+'@example.invalid',nombre:uid})});
const call=(uid,body,path='/api/operations')=>handler(uid)({token:'SQL_TEST_NOT_GOOGLE',path,body});
const read=(uid,deporte=A)=>call(uid,{tipo:'LECTURA',deporte});
const grupos=(uid,deporte=A)=>call(uid,{deporte},'/api/grupos/list');
const grupo=(uid,action,body,deporte=A)=>call(uid,{deporte,requestId:randomUUID(),...body},'/api/grupos/'+action);
const q=async(text,params=[])=>(await db.query(text,params)).rows;
function operation(s,tipo,extra={}){const d={tipo,deporte:A,categoria:'Mini',equipo:'A',fecha:'2026-11-21',...extra},key=resource(d),rk=resource({tipo:'PADRON',categoria:d.categoria,equipo:d.equipo});
 return {...d,requestId:randomUUID(),accessVersion:version,revision:s.versiones[key]||0,temporada:s.temporada,rosterRevision:s.versiones[rk]||0,roster:s.padron.filter(p=>p.categoria===d.categoria&&p.equipo===d.equipo).map(p=>[p.id,p.jugador])};}
const rowsOf=async kind=>(await q("select d.key,r.value from mc_private.records d cross join lateral jsonb_array_elements(d.data->'rows') r where d.activity=$1 and d.kind=$2",[A,kind]));
let mini;

await test('migración 031: un ID por par, variantes unificadas, archivados y referencias completas',async()=>{
 const all=await q('select * from mc_private.grupos where activity=$1 order by equipo_grupo',[A]);
 assert.deepEqual(all.map(g=>[g.equipo_grupo,g.tira,g.estado,g.origen]),[['Infantiles','General','archivado','migracion'],['Mini','A','activo','migracion'],['Sub 9','B','archivado','migracion']]);
 mini=all.find(g=>g.equipo_grupo==='Mini').id;
 const padron=await rowsOf('padron');
 assert.deepEqual([...new Set(padron.map(r=>JSON.stringify(r.key)))].sort(),['["Mini","A"]','["Sub 9","B"]']);
 assert.ok(padron.every(r=>r.value.grupoId));assert.deepEqual(padron.filter(r=>r.value.grupoId===mini).map(r=>r.value.id).sort(),['p1','p2','p3']);
 assert.equal(padron.find(r=>r.value.id==='p3').value.categoria,'Mini');
 for(const kind of ['asistencia','evaluaciones'])assert.ok((await rowsOf(kind)).every(r=>r.value.grupoId===mini));
 const [archive]=await q("select value from mc_private.archives where activity=$1",[A]);
 assert.equal(archive.value.state.padron[0].categoria,'Infantiles');assert.ok(archive.value.state.padron[0].grupoId);
 const [teacher]=await q("select record from mc_private.users where uid='teacher'");
 assert.deepEqual(teacher.record.teams[A],[{categoria:'Mini',equipo:'A',grupoId:mini}]);assert.equal(teacher.record.version,version);
 assert.deepEqual((await q('select distinct grupo_id from mc_private.inscripciones where activity=$1 and person_id in($2,$3,$4)',[A,'p1','p2','p3'])).map(r=>r.grupo_id),[mini]);
 assert.equal((await q('select grupo_id from mc_private.inteligencia_cases'))[0].grupo_id,mini);
 assert.equal((await q('select grupo_id from mc_private.surveys'))[0].grupo_id,mini);
 assert.deepEqual((await q("select despues->'variantes' as v from mc_private.grupos_historial where grupo_id=$1",[mini]))[0].v.map(String).sort(),['Mini,A','mini,a']);
 const again=(await q("select mc_private.grupos_migrar('repetida') as r"))[0].r;
 assert.deepEqual(again,{creados:0,variantes:[],actividades:[]});
 assert.equal((await q('select count(*)::int as n from mc_private.grupos'))[0].n,3);
});

await test('permisos: Dirección y Coordinación de la actividad administran; Profe ve sólo lo asignado; actividades independientes',async()=>{
 assert.equal((await grupos('owner')).grupos.length,3);assert.equal((await grupos('coord')).puedeAdministrar,true);
 assert.deepEqual((await grupos('teacher')).grupos.map(g=>g.id),[mini]);
 assert.equal((await grupos('reader')).grupos.length,3);assert.equal((await grupos('reader')).puedeAdministrar,false);
 await assert.rejects(()=>grupos('coordcol'),e=>e.code==='PERMISOS');
 await assert.rejects(()=>grupo('coordcol','renombrar',{id:mini,equipoGrupo:'Otro',tira:'A'}),e=>e.code==='PERMISOS');
 await assert.rejects(()=>grupo('teacher','crear',{equipoGrupo:'Nuevo',tira:'A'}),/Sólo Dirección UGI o Coordinación/);
 await assert.rejects(()=>grupo('reader','crear',{equipoGrupo:'Nuevo',tira:'A'}),/Sólo Dirección UGI o Coordinación/);
 const col=await grupo('coordcol','crear',{equipoGrupo:'Mini',tira:'A'},COL);
 assert.notEqual(col.grupo.id,mini);
 await assert.rejects(()=>grupo('coordcol','crear',{equipoGrupo:'  míni ',tira:'a'},COL),/Ya existe «Mini · A»/);
 await assert.rejects(()=>grupo('owner','crear',{equipoGrupo:'sub-9',tira:'b'}),/archivado: reactivalo/);
 await assert.rejects(()=>q("delete from mc_private.grupos where id=$1",[mini]),/no se borran/);
 await assert.rejects(()=>q("update mc_private.grupos_historial set tipo='ALTA'"),/no se modifica/);
});

await test('las cargas guardan el ID del grupo',async()=>{
 const r=await call('teacher',operation(await read('teacher'),'ASISTENCIA',{datos:{'Ana Ficticia':'P | Sem:V','Beto Ficticio':'A | Sem:N','Caro Ficticia':'T | Sem:N'}}));
 assert.equal(r.ok,true);
 const rows=(await rowsOf('asistencia')).filter(r=>r.value.fecha==='2026-11-21');
 assert.equal(rows.length,3);assert.ok(rows.every(r=>r.value.grupoId===mini));
});

await test('renombrar conserva el ID, el historial, las asignaciones y las alertas',async()=>{
 const before=await read('owner');
 const body={id:mini,equipoGrupo:'Mini Mixto',tira:'A1',requestId:randomUUID()};
 const r=await call('coord',{deporte:A,...body},'/api/grupos/renombrar');
 assert.equal(r.grupo.id,mini);assert.equal(r.asignacionesActualizadas,1);
 assert.equal((await call('coord',{deporte:A,...body},'/api/grupos/renombrar')).repetida,true);
 const after=await read('owner');
 assert.deepEqual(after.padron.map(p=>[p.id,p.categoria,p.equipo,p.grupoId]).sort(),before.padron.map(p=>[p.id,'Mini Mixto','A1',mini]).sort());
 assert.equal(after.asistencia.length,before.asistencia.length);assert.ok(after.asistencia.every(r=>r.grupoId===mini&&r.categoria==='Mini Mixto'));
 assert.deepEqual(after.evaluaciones.map(e=>[e.jugadorId,e.notas.Tiro,e.grupoId]),[['p1',7,mini]]);
 const [archive]=await q("select value from mc_private.archives where activity=$1",[A]);assert.equal(archive.value.state.padron[0].categoria,'Infantiles');
 const [teacher]=await q("select record from mc_private.users where uid='teacher'");
 assert.deepEqual(teacher.record.teams[A],[{categoria:'Mini Mixto',equipo:'A1',grupoId:mini}]);
 const t=await read('teacher');assert.equal(t.padron.length,3);assert.equal(t.asistencia.length,4);
 await call('teacher',operation(t,'ASISTENCIA',{categoria:'Mini Mixto',equipo:'A1',fecha:'2026-11-22',datos:{'Ana Ficticia':'P | Sem:N','Beto Ficticio':'P | Sem:N','Caro Ficticia':'P | Sem:N'}}));
 await assert.rejects(async()=>call('teacher',operation(await read('teacher'),'ASISTENCIA',{fecha:'2026-11-23',datos:{'Ana Ficticia':'P | Sem:N'}})),/asignados|plantel|inexistente/i);
 assert.deepEqual((await q('select distinct grupo_id,categoria,equipo from mc_private.inscripciones where activity=$1 and person_id=$2',[A,'p1'])),[{grupo_id:mini,categoria:'Mini Mixto',equipo:'A1'}]);
 const [alert]=await q('select case_key,categoria,grupo_id from mc_private.inteligencia_cases');assert.deepEqual(alert,{case_key:A+'|CAIDA_ASISTENCIA|Mini Mixto|A1',categoria:'Mini Mixto',grupo_id:mini});
 assert.equal((await q('select categoria from mc_private.surveys'))[0].categoria,'Mini Mixto');
 assert.deepEqual((await q("select tipo,antes->>'equipoGrupo' as antes,despues->>'equipoGrupo' as despues from mc_private.grupos_historial where grupo_id=$1 order by created_at",[mini])).map(h=>[h.tipo,h.antes,h.despues]),[['ALTA',null,'Mini'],['RENOMBRE','Mini','Mini Mixto']]);
 assert.equal((await q("select count(*)::int as n from mc_private.audit where activity=$1 and event->>'tipo'='GRUPO_RENOMBRE'",[A]))[0].n,1);
 await assert.rejects(()=>grupo('coord','renombrar',{id:mini,equipoGrupo:'SUB 9',tira:'b'}),/Sub 9 · B/);
});

let vacio;
await test('archivar: con personas activas no se puede; la asignación queda en pausa y vuelve al reactivar',async()=>{
 await assert.rejects(()=>grupo('coord','archivar',{id:mini}),/3 persona\(s\) activa\(s\)/);
 vacio=(await grupo('coord','crear',{equipoGrupo:'Sin personas',tira:''})).grupo;assert.equal(vacio.tira,'General');
 let list=await call('coord',{deporte:A},'/api/team-access/list');
 assert.ok(list.teams.some(t=>t.grupoId===vacio.id&&t.categoria==='Sin personas'));
 const teacher=list.teachers.find(t=>t.uid==='teacher');
 await call('coord',{deporte:A,team:{categoria:'Sin personas',equipo:'General'},changes:[{uid:'teacher',revision:teacher.revision,assigned:true}]},'/api/team-access/save-team');
 assert.ok((await grupos('teacher')).grupos.some(g=>g.id===vacio.id));
 await grupo('coord','archivar',{id:vacio.id});
 const [record]=await q("select record from mc_private.users where uid='teacher'");
 assert.equal(record.record.teams[A].find(t=>t.grupoId===vacio.id).archivado,true);
 assert.ok(!(await grupos('teacher')).grupos.some(g=>g.id===vacio.id));
 list=await call('coord',{deporte:A},'/api/team-access/list');
 assert.ok(!list.teams.some(t=>t.grupoId===vacio.id));assert.deepEqual(list.teachers.find(t=>t.uid==='teacher').teams.map(t=>t.grupoId),[mini]);
 // Guardar las asignaciones visibles no borra la asignación en pausa.
 await call('coord',{deporte:A,uid:'teacher',revision:list.teachers.find(t=>t.uid==='teacher').revision,teams:[{categoria:'Mini Mixto',equipo:'A1'}]},'/api/team-access/save');
 const [kept]=await q("select record from mc_private.users where uid='teacher'");assert.equal(kept.record.teams[A].length,2);
 await grupo('owner','reactivar',{id:vacio.id});
 assert.ok((await grupos('teacher')).grupos.some(g=>g.id===vacio.id));
 assert.equal((await q("select estado from mc_private.grupos where id=$1",[vacio.id]))[0].estado,'activo');
 await grupo('coord','archivar',{id:vacio.id});
});

const setStaging=rows=>db.query('insert into mc_private.staging(activity,rows,ready,updated_at,snapshot_revision) values($1,$2,true,now(),1) on conflict(activity) do update set rows=excluded.rows,ready=true,updated_at=now(),snapshot_revision=mc_private.staging.snapshot_revision+1',[A,JSON.stringify(rows)]);
const fila=(n,apellido,nombre,categoria,equipo)=>({fila:n,filaId:'d0000000-0000-4000-8000-00000000000'+n,apellido,nombre,dni:'',categoria,equipo});
await test('padrón desde Sheets: usa el nombre registrado, crea grupos nuevos y rechaza grupos archivados',async()=>{
 await setStaging([fila(2,'Ficticia','Ana','mini mixto','a1'),fila(3,'Ficticio','Beto','Mini Mixto','A1'),fila(4,'Ficticia','Caro','Mini Mixto','A1'),fila(5,'Ficticia','Fede','Grupo Nuevo',''),fila(6,'Ficticio','Gus','sin personas','')]);
 const decisiones=Object.fromEntries([['p1',2],['p2',3],['p3',4]].map(([id,n])=>[fila(n).filaId,{action:'vincular',id}]));
 let pv=await call('owner',{deporte:A,decisiones},'/api/padron/preview');
 assert.deepEqual(pv.errores.map(e=>[e.fila,/archivado/.test(e.motivo)]),[[6,true]]);
 await setStaging([fila(2,'Ficticia','Ana','mini mixto','a1'),fila(3,'Ficticio','Beto','Mini Mixto','A1'),fila(4,'Ficticia','Caro','Mini Mixto','A1'),fila(5,'Ficticia','Fede','Grupo Nuevo','')]);
 pv=await call('owner',{deporte:A,decisiones},'/api/padron/preview');
 assert.deepEqual(pv.gruposNuevos,[{categoria:'Grupo Nuevo',equipo:'General'}]);assert.deepEqual(pv.altas.map(a=>a.categoria),['Grupo Nuevo']);
 assert.deepEqual(pv.movimientos,[]);
 const me=(await call('owner',{},'/api/me')).profile.version;
 await call('owner',{tipo:'PADRON_SYNC',deporte:A,requestId:randomUUID(),accessVersion:me,revision:pv.revision,temporada:pv.temporada,hash:pv.hash,decisiones});
 const [nuevo]=await q("select * from mc_private.grupos where activity=$1 and equipo_grupo='Grupo Nuevo'",[A]);
 assert.equal(nuevo.origen,'padron');assert.equal(nuevo.created_by,'owner');
 const padron=await rowsOf('padron');
 assert.equal(padron.find(r=>r.value.jugador==='Ficticia Fede').value.grupoId,nuevo.id);
 assert.ok(padron.filter(r=>['p1','p2','p3'].includes(r.value.id)).every(r=>r.value.grupoId===mini&&r.value.categoria==='Mini Mixto'));
 assert.equal((await q("select count(*)::int as n from mc_private.grupos_historial where grupo_id=$1 and tipo='ALTA'",[nuevo.id]))[0].n,1);
});

await test('la base rechaza registros en grupos archivados o inexistentes aunque lleguen sin pasar por el catálogo',async()=>{
 const base={uid:'owner',actorVersion:version,activity:A,hash:'x',resource:'r',rosterKey:'k',checkRoster:false,rosterChanged:false,baseVersion:0,fichas:[],archive:null,audit:{tipo:'ASISTENCIA'}};
 const payload=(categoria,equipo)=>({...base,operation:{tipo:'ASISTENCIA',requestId:randomUUID(),temporada:2,revision:0},changes:[{kind:'asistencia',key:['2026-11-24',categoria,equipo],before:null,after:{kind:'asistencia',rows:[{fecha:'2026-11-24',categoria,equipo,jugador:'X',estado:'P | Sem:N'}]}}]});
 await assert.rejects(()=>rpc('mc_commit',{p:payload('Sin personas','General')}),/archivado/);
 await assert.rejects(()=>rpc('mc_commit',{p:payload('Fantasma','A')}),/no existe/);
 await assert.rejects(()=>rpc('mc_commit',{p:payload('MINI MIXTO','a1')}),/ya existe como «Mini Mixto · A1»/);
});
await test('migración: asistencias del mismo día con dos grafías del grupo frenan la migración sin cambiar nada',async()=>{
 await db.exec('begin');
 try{
  const doc=(cat,eq)=>JSON.stringify({kind:'asistencia',rows:[{fecha:'2026-01-05',categoria:cat,equipo:eq,jugador:'Dani Ficticio',jugadorId:'p4',estado:'P | Sem:N'}]});
  await db.query("insert into mc_private.records values($1,'asistencia',$2,$3),($1,'asistencia',$4,$5)",[A,JSON.stringify(['2026-01-05','Sub 9','B']),doc('Sub 9','B'),JSON.stringify(['2026-01-05','SUB 9','b']),doc('SUB 9','b')]);
  await assert.rejects(()=>db.query("select mc_private.grupos_migrar('prueba')"),/Dirección debe unificarlos/);
 }finally{await db.exec('rollback');}
 assert.equal((await q("select count(*)::int as n from mc_private.records where activity=$1 and kind='asistencia' and key->>0='2026-01-05'",[A]))[0].n,0);
});
await db.close();
