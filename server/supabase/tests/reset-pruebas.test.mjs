import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import {createRequire} from 'node:module';
import {createHandler} from '../functions/muni360/core.mjs';import {sha,empty} from '../functions/muni360/domain.mjs';
const require=createRequire(import.meta.url),{PGlite}=require(process.env.MUNI_PGLITE_MODULE||'@electric-sql/pglite');
const db=new PGlite();await db.waitReady;
await db.exec("create role anon;create role authenticated;create role service_role;create schema auth;create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;grant usage on schema auth to anon,authenticated,service_role;grant execute on function auth.jwt() to anon,authenticated,service_role;");
for(const name of ['001_core.sql','002_import.sql','003_projection.sql','004_import_checksums.sql','007_permission_contract.sql','013_fast_load_and_dashboard.sql','019_team_access.sql'])await db.exec(fs.readFileSync(new URL('../sql/'+name,import.meta.url),'utf8'));
await db.exec("create schema mp_private;create function mp_private.mp_worker_auth(p_secret text) returns void language plpgsql as $$begin if p_secret is distinct from 'worker-test' then raise exception using errcode='42501',message='Invalid worker';end if;end$$;revoke all on function mp_private.mp_worker_auth(text) from public;");
const areas=['Actividad de prueba','Colonia'],secret='mci_'+'a'.repeat(64),idSecret='b'.repeat(64);
const users=[['owner','Dirección UGI'],['coord','Coordinación']].map(([uid,rol])=>({uid,email:uid+'@example.invalid',nombre:uid,rol,status:'activo',areas,capabilities:{},version:'11111111-2222-4333-8444-555555555555',revision:0,expiresAt:null}));
await db.query("insert into mc_private.settings values(true,'muni360-ugi-ensayo','owner',$1,$2,'preparing',$3,now()+interval '1 day')",[idSecret,JSON.stringify(areas),sha(secret)]);
async function rpc(name,args,role='service_role'){
 await db.exec('begin');try{await db.exec('set local role '+role);const entries=Object.entries(args),params=entries.map((_,i)=>'$'+(i+1)).join(',');const r=await db.query('select public.'+name+'('+params+') as value',entries.map(([k,v])=>v&&typeof v==='object'?JSON.stringify(v):v));await db.exec('commit');return r.rows[0].value;}catch(e){await db.exec('rollback');if(e.code==='PT409'){e.code='CONFLICTO';e.status=409;}else if(e.code==='42501')e.code='PERMISOS';throw e;}
}
async function importUnit(unit,value){const body=JSON.stringify(value),hash=sha(body);await rpc('mc_import_part',{p_secret:secret,p_unit:unit,p_part:0,p_total:1,p_checksum:hash,p_body:body},'anon');return rpc('mc_import_unit',{p_unit:unit,p_checksum:hash});}
await importUnit('global',{config:{owner:'owner',project:'muni360-ugi-ensayo',idSecret,areas},users:{users,history:{}},identities:[]});
const seeded=name=>{const s=empty();s.padron=[{id:name+'-1',categoria:'Mini',equipo:'A',jugador:'Uno ficticio',dni:name==='a'?'12345678':'87654321'},{id:name+'-2',categoria:'Mini',equipo:'A',jugador:'Dos ficticio',dni:''}];s.asistencia=[{fecha:'2026-11-20',categoria:'Mini',equipo:'A',jugador:'Uno ficticio',jugadorId:name+'-1',estado:'P | Sem:N'}];s.evaluaciones=[{fecha:'2026-11-20',categoria:'Mini',equipo:'A',jugador:'Uno ficticio',jugadorId:name+'-1',notas:{Tiro:7}}];s.gestos=['Tiro'];return s;};
await importUnit(areas[0],{name:areas[0],state:seeded('a'),meta:{temporada:1,version:0},versions:{},receipts:[],audit:{},archives:{}});
await importUnit(areas[1],{name:areas[1],state:seeded('b'),meta:{temporada:1,version:0},versions:{},receipts:[],audit:{},archives:{}});
for(const name of ['005_maintenance.sql','006_staging.sql','021_staging_padron.sql','022_padron_full_read.sql','023_padron_snapshot.sql','024_personas_inscripciones.sql','025_evaluation_id_load.sql','026_padron_single_source_backup.sql','027_reset_pruebas.sql','028_reset_pruebas_seguro.sql','029_reset_cancelar.sql','031_grupos.sql','032_equipos_habilitados.sql'])await db.exec(fs.readFileSync(new URL('../sql/'+name,import.meta.url),'utf8'));
await db.exec("update mc_private.activities set enabled=true;update mc_private.settings set mode='ready',import_hash=null,import_expires=null;");
await db.query("insert into mc_private.identities values($1,'a-1','activo') on conflict do nothing",[sha(idSecret+':12345678')]);
await db.query("insert into mc_private.staging(activity,rows,ready,updated_at) values($1,'[{\"apellido\":\"Uno\",\"nombre\":\"ficticio\"}]',true,now()) on conflict(activity) do update set rows=excluded.rows,ready=true",[areas[0]]);
const call=(uid,body,path)=>createHandler({rpc,verify:async()=>({uid,email:uid+'@example.invalid',nombre:uid})})({token:'SQL_TEST_NOT_GOOGLE',path,body});
const reset=(uid,body)=>call(uid,body,'/api/admin/reset-pruebas');
const read=(activity)=>call('owner',{tipo:'LECTURA',deporte:activity},'/api/operations');
const count=async table=>Number((await db.query('select count(*) as n from mc_private.'+table)).rows[0].n);
const status=()=>call('owner',{},'/api/admin/reset-status');
for(const [i,activity] of areas.entries())await db.query('insert into mc_private.sheet_targets(activity,sheet_id) values($1,$2)',[activity,'SHEET_TEST_1234567890_'+i]);
const worker=(action,job=null,activity=null,report=null,key=secret)=>rpc('mc_reset_worker',{p_secret:key,p_action:action,p_job:job,p_activity:activity,p_report:report},'anon');
const report=(n)=>({fileId:'fake-file-'+n,sha256:String(n).repeat(64).slice(0,64)});
async function prepareReset(activity){
 await worker('preflight',null,null,{private:true});
 const r=await reset('owner',{confirmacion:'BORRAR TODO',...(activity?{deporte:activity}:{})});assert.equal(r.status,'pending');
 const j=await worker('list');assert.equal(j.pending,true);assert.equal(j.id,r.jobId);
 assert.equal((await worker('backup',j.id)).resetJob,j.id);
 await assert.rejects(()=>worker('finish',j.id),/todas las planillas/);
 await assert.rejects(()=>worker('sheet_cleared',j.id,j.targets[0].activity,{empty:true}),/respaldo/);
 await worker('database_saved',j.id,null,report(1));
 return j;
}
async function finish(j){
 for(const [i,t] of j.targets.entries()){
  await worker('sheet_saved',j.id,t.activity,report(i+2));await worker('sheet_cleared',j.id,t.activity,{empty:true});
 }
 const r=await worker('finish',j.id);assert.equal((await status()).status,'complete');return r;
}
await test('borrado de prueba: solo cuenta propietaria, frase exacta y control de etapa',async()=>{
 assert.equal(await count('personas'),4);assert.equal(await count('inscripciones'),4);
 await assert.rejects(()=>reset('coord',{confirmacion:'BORRAR TODO'}),/propietaria/);
 await assert.rejects(()=>reset('owner',{confirmacion:'borrar'}),/BORRAR TODO/);
 await assert.rejects(()=>reset('owner',{confirmacion:'BORRAR TODO',deporte:'No existe'}),/Actividad inválida/);
 await db.query('update mc_private.reset_control set enabled=false');await assert.rejects(()=>reset('owner',{confirmacion:'BORRAR TODO'}),/deshabilitado/);
 await db.query('update mc_private.reset_control set enabled=true');
 await assert.rejects(()=>worker('list',null,null,null,'worker-test'));
 assert.equal((await read(areas[0])).padron.length,2);
 const grants=(await db.query("select has_function_privilege('service_role','mc_private.reset_pruebas_execute(text,text,text)','execute') as direct,has_function_privilege('anon','public.mc_reset_pruebas(text,text,text)','execute') as browser")).rows[0];assert.equal(grants.direct,false);assert.equal(grants.browser,false);
});
await test('borrado de una actividad: la otra queda intacta y no borra identidades ajenas',async()=>{
 await db.query("insert into mc_private.identities values('residual','otro-id','activo')");
 const j=await prepareReset(areas[1]);
 assert.equal(await count('personas'),4);
 await assert.rejects(()=>reset('owner',{confirmacion:'BORRAR TODO'}),/en curso/);
 await assert.rejects(()=>rpc('mc_commit',{p:{activity:areas[1],operation:{tipo:'ASISTENCIA'}}}),/borrado/);
 const epoch=(await db.query('select epoch from mc_private.activities where name=$1',[areas[1]])).rows[0].epoch;
 const r=await finish(j);assert.equal(r.alcance,areas[1]);
 assert.equal((await db.query('select epoch from mc_private.activities where name=$1',[areas[1]])).rows[0].epoch,epoch+1);
 const b=await read(areas[1]),a=await read(areas[0]);
 assert.equal(b.padron.length,0);assert.equal(b.asistencia.length,0);assert.equal(b.evaluaciones.length,0);assert.deepEqual(b.gestos,['Tiro']);
 assert.equal(a.padron.length,2);assert.equal(a.asistencia.length,1);
 assert.equal(await count('personas'),2);assert.equal(await count('inscripciones'),2);assert.equal(await count('identities'),2);
});
await test('cancelar borrado: solo propietaria, no borra la base y libera la escritura',async()=>{
 const cancel=uid=>call(uid,{},'/api/admin/reset-cancelar');
 await assert.rejects(()=>cancel('owner'),/ningún borrado pendiente/);
 const j=await prepareReset(areas[0]);
 await worker('sheet_saved',j.id,areas[0],report(2));await worker('sheet_cleared',j.id,areas[0],{empty:true});
 await assert.rejects(()=>rpc('mc_commit',{p:{activity:areas[0],operation:{tipo:'ASISTENCIA'}}}),/borrado/);
 await assert.rejects(()=>cancel('coord'),/propietaria/);
 const r=await cancel('owner');assert.equal(r.status,'cancelled');assert.equal(r.cleared,1);assert.equal(r.alcance,areas[0]);
 assert.equal((await status()).status,'cancelled');
 assert.equal((await worker('list')).pending,false);
 await assert.rejects(()=>worker('finish',j.id),/ya no está pendiente/);
 await assert.rejects(()=>cancel('owner'),/ningún borrado pendiente/);
 await rpc('mc_commit',{p:{activity:areas[0],operation:{tipo:'ASISTENCIA'}}}).catch(e=>assert.doesNotMatch(String(e.message),/borrado/));
 assert.equal(await count('personas'),2);assert.equal((await read(areas[0])).padron.length,2);
 const grants=(await db.query("select has_function_privilege('anon','public.mc_reset_cancel(text)','execute') as anon,has_function_privilege('authenticated','mc_private.reset_cancel(text)','execute') as auth")).rows[0];assert.equal(grants.anon,false);assert.equal(grants.auth,false);
});
await test('borrado total: espera todos los respaldos, limpia ids y mantiene usuarios/configuración',async()=>{
 const j=await prepareReset();assert.equal(await count('personas'),2);
 await worker('sheet_saved',j.id,j.targets[0].activity,report(2));
 await worker('sheet_cleared',j.id,j.targets[0].activity,{empty:true});
 await assert.rejects(()=>worker('finish',j.id),/todas las planillas/);assert.equal(await count('personas'),2);
 const r=await finish(j);assert.equal(r.alcance,'Todas las actividades');
 for(const activity of areas){const s=await read(activity);assert.equal(s.padron.length,0);assert.equal(s.asistencia.length,0);assert.equal(s.evaluaciones.length,0);assert.deepEqual(s.gestos,['Tiro']);}
 for(const table of ['personas','inscripciones','movimientos_padron','identities','fichas','audit','receipts','archives'])assert.equal(await count(table),0,table);
 const staging=(await db.query("select count(*) filter(where jsonb_array_length(rows)>0 or ready) as n from mc_private.staging")).rows[0].n;assert.equal(Number(staging),0);
 assert.equal(await count('users'),2);assert.equal(await count('resets'),2);
 const outbox=(await db.query('select activity from mc_private.outbox order by activity')).rows.map(x=>x.activity);assert.deepEqual(outbox,[...areas].sort());
 assert.equal(JSON.stringify((await db.query('select conteos from mc_private.resets')).rows).includes('ficticio'),false);
});
await db.close();
