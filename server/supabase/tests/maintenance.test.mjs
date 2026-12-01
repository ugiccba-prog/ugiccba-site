import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import {createRequire} from 'node:module';
import {db,rpc,areas} from './browser-fixture.mjs';import {sha} from '../functions/muni360/domain.mjs';
const secret='mci_'+'e'.repeat(64);
await db.exec(fs.readFileSync(new URL('../sql/005_maintenance.sql',import.meta.url),'utf8'));
await db.exec(fs.readFileSync(new URL('../sql/006_staging.sql',import.meta.url),'utf8'));
await db.exec(fs.readFileSync(new URL('../sql/008_backup_status.sql',import.meta.url),'utf8'));
await db.query('insert into mc_private.maintenance(id,source_hash)values(true,$1)',[sha(secret)]);
let backup;
await test('backup rejects invalid and projection-only credentials; valid maintenance preserves private records',async()=>{await assert.rejects(()=>rpc('mc_backup',{p_secret:'wrong'},'anon'));await assert.rejects(()=>rpc('mc_backup',{p_secret:'worker-test'},'anon'));backup=await rpc('mc_backup',{p_secret:secret},'anon');assert.equal(backup.format,'MUNI360_SUPABASE_BACKUP_V1');assert.equal(backup.units.length,3);assert.equal(backup.units[1].data.state.padron.length,3);assert.ok(backup.units.some(u=>u.data.state?.padron.some(p=>p.dni==='12345678')));});
await test('source control and mail reservation survive ambiguous send without duplicate automatic delivery',async()=>{await db.query("insert into mc_private.notices(uid)values('teacher')");let tasks=await rpc('mc_source_tasks',{p_secret:secret,p_result:null},'anon');assert.equal(tasks.notices.length,1);assert.equal(tasks.freeze,false);await rpc('mc_source_tasks',{p_secret:secret,p_result:{claim:['teacher']}},'anon');tasks=await rpc('mc_source_tasks',{p_secret:secret,p_result:null},'anon');assert.equal(tasks.notices.length,0);await rpc('mc_source_tasks',{p_secret:secret,p_result:{review:['teacher']}},'anon');assert.equal((await db.query("select status from mc_private.notices where uid='teacher'")).rows[0].status,'review');});
await test('staging accepts only its registered view and authorized administrators',async()=>{
 const activity=areas[0],sheet='REGISTERED_TEST_SHEET_123456789';await rpc('mc_worker_ack',{p_secret:secret,p_activity:activity,p_version:0,p_sheet:sheet,p_staging:[]},'anon');
 const rows=[{categoria:'Mini',equipo:'A',jugador:'Desde Sheets ficticio'}];await rpc('mc_worker_staging',{p_secret:secret,p_activity:activity,p_sheet:sheet,p_rows:rows},'anon');assert.deepEqual(await rpc('mc_staging',{p_uid:'owner',p_activity:activity}),rows);await assert.rejects(()=>rpc('mc_staging',{p_uid:'teacher',p_activity:activity}));await assert.rejects(()=>rpc('mc_worker_staging',{p_secret:secret,p_activity:activity,p_sheet:'OTHER_SHEET_123456789',p_rows:[]},'anon'));assert.deepEqual(await rpc('mc_staging',{p_uid:'owner',p_activity:activity}),rows);
});
await test('backup status is restricted and never exposes private file URLs or hashes',async()=>{await rpc('mc_source_tasks',{p_secret:secret,p_result:{backup:{ok:true,fecha:'2026-11-12T00:00:00Z',url:'PRIVATE',sha256:'PRIVATE'}}},'anon');const status=await rpc('mc_backup_status',{p_uid:'owner'});assert.equal(status.ok,true);assert.equal(status.copias,1);assert.ok(!('url' in status)&&!('sha256' in status));await assert.rejects(()=>rpc('mc_backup_status',{p_uid:'teacher'}));await assert.rejects(()=>rpc('mc_backup_status',{p_uid:'owner'},'anon'));});
await test('complete backup restores into a separate empty database with IDs, users and records intact',async()=>{
 const require=createRequire(import.meta.url),{PGlite}=require(process.env.MUNI_PGLITE_MODULE||'@electric-sql/pglite'),restored=new PGlite();await restored.waitReady;
 await restored.exec("create role anon;create role authenticated;create role service_role;create schema auth;create function auth.jwt() returns jsonb language sql as $$select '{}'::jsonb$$;grant usage on schema auth to anon,authenticated,service_role;grant execute on function auth.jwt() to anon,authenticated,service_role;");
 for(const file of ['001_core.sql','002_import.sql','003_projection.sql','004_import_checksums.sql','005_maintenance.sql'])await restored.exec(fs.readFileSync(new URL('../sql/'+file,import.meta.url),'utf8'));
 await restored.query("insert into mc_private.settings values(true,'muni360-ugi-ensayo','owner',$1,$2,'preparing',$3,now()+interval '1 day')",['temporary-secret-'.repeat(4),JSON.stringify(areas),sha(secret)]);
 for(const unit of backup.units){const body=JSON.stringify(unit.data),checksum=sha(body);await restored.query('select public.mc_import_part($1,$2,0,1,$3,$4)',[secret,unit.unit,checksum,body]);await restored.query('select public.mc_import_unit($1,$2)',[unit.unit,checksum]);}
 for(const table of ['users','records','fichas','versions','audit','archives','receipts','identities']){const before=(await db.query('select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),\'[]\'::jsonb) as rows from mc_private.'+table+' t')).rows[0].rows;const after=(await restored.query('select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),\'[]\'::jsonb) as rows from mc_private.'+table+' t')).rows[0].rows;assert.deepEqual(after,before,table);}
 await restored.close();
});
await test('CargaPadron con 6 columnas: acepta apellido y nombre separados y filas incompletas; rechaza campos extra o demasiado largos',async()=>{
 await db.exec(fs.readFileSync(new URL('../sql/021_staging_padron.sql',import.meta.url),'utf8'));
 const activity=areas[0],sheet='REGISTERED_TEST_SHEET_123456789',send=rows=>rpc('mc_worker_staging',{p_secret:secret,p_activity:activity,p_sheet:sheet,p_rows:rows},'anon');
 const rows=[{fila:2,apellido:'Ficticio',nombre:'Ana',dni:'',categoria:'Mini',equipo:'A'},{fila:3,apellido:'Sin',nombre:'Grupo',dni:'',categoria:'',equipo:'General'},{categoria:'Mini',equipo:'B',jugador:'Formato viejo'}];
 assert.equal((await send(rows)).rows,3);assert.deepEqual(await rpc('mc_staging',{p_uid:'owner',p_activity:activity}),rows);
 for(const bad of [[{fila:2,apellido:'x'.repeat(161),categoria:'Mini',equipo:'A'}],[{fila:2,apellido:'Ficticio',categoria:'Mini',equipo:'A',extra:'no'}],[{fila:'2',apellido:'Ficticio',categoria:'Mini',equipo:'A'}]])await assert.rejects(()=>send(bad),/inválidas/);
 assert.equal((await rpc('mc_staging',{p_uid:'owner',p_activity:activity})).length,3);
});
await test('padrón por lotes: sólo se confirma un snapshot completo, reciente y consistente',async()=>{
 for(const name of ['022_padron_full_read.sql','023_padron_snapshot.sql'])await db.exec(fs.readFileSync(new URL('../sql/'+name,import.meta.url),'utf8'));
 const activity=areas[0],sheet='REGISTERED_TEST_SHEET_123456789',batch='f0000000-0000-4000-8000-000000000001';
 const send=(action,extra={})=>rpc('mc_worker_padron_batch',{p_secret:secret,p_activity:activity,p_sheet:sheet,p_action:action,p_batch:null,p_total:null,p_offset:null,p_rows:null,p_hash:null,...extra},'anon');
 const read=()=>rpc('mc_staging_snapshot',{p_uid:'owner',p_activity:activity});
 const rows=Array.from({length:2000},(_,i)=>({fila:i+2,filaId:'d0000000-0000-4000-8000-'+String(i+1).padStart(12,'0'),apellido:'Persona',nombre:String(i),dni:'',categoria:'Mini',equipo:'A'}));
 await assert.rejects(read,/lectura completa/);
 await send('begin',{p_batch:batch,p_total:rows.length,p_hash:'a'.repeat(64)});
 await send('part',{p_batch:batch,p_offset:0,p_rows:rows.slice(0,500)});
 await assert.rejects(()=>send('finish',{p_batch:batch}),/todas las filas/);
 await assert.rejects(read,/lectura completa/);
 await send('part',{p_batch:batch,p_offset:0,p_rows:rows.slice(0,500)});
 await assert.rejects(()=>send('part',{p_batch:batch,p_offset:0,p_rows:[rows[5]]}),/contenido distinto/);
 for(let i=500;i<rows.length;i+=500)await send('part',{p_batch:batch,p_offset:i,p_rows:rows.slice(i,i+500)});
 assert.equal((await send('finish',{p_batch:batch})).rows,2000);
 const snapshot=await read();assert.deepEqual(snapshot.rows,rows);
 assert.equal((await send('begin',{p_batch:batch,p_total:rows.length,p_hash:'a'.repeat(64)})).unchanged,true);
 assert.equal((await read()).revision,snapshot.revision);
 await assert.rejects(()=>rpc('mc_staging_snapshot',{p_uid:'teacher',p_activity:activity}));
 await assert.rejects(()=>rpc('mc_commit',{p:{activity,operation:{tipo:'PADRON_SYNC'},snapshotRevision:'-1'}}),/Cambió la lectura/);
 await db.query("update mc_private.staging set updated_at=now()-interval '16 minutes' where activity=$1",[activity]);
 await assert.rejects(read,/lectura completa/);
 await send('invalidate');await assert.rejects(read,/lectura completa/);
});
await test('backup institucional conserva personas, inscripciones, movimientos y equipos/grupos en restauración aislada',async()=>{
 for(const name of ['024_personas_inscripciones.sql','025_evaluation_id_load.sql','026_padron_single_source_backup.sql','031_grupos.sql','032_equipos_habilitados.sql'])await db.exec(fs.readFileSync(new URL('../sql/'+name,import.meta.url),'utf8'));
 const current=await rpc('mc_backup',{p_secret:secret},'anon');
 assert.ok(current.units[0].data.institutional.personas.length>0);
 assert.ok(current.units.slice(1).some(u=>u.data.institutional.inscripciones.length>0));
 assert.ok(current.units.slice(1).some(u=>u.data.institutional.movimientos.length>0));
 const {PGlite}=createRequire(import.meta.url)(process.env.MUNI_PGLITE_MODULE||'@electric-sql/pglite'),restored=new PGlite();await restored.waitReady;
 await restored.exec("create role anon;create role authenticated;create role service_role;create schema auth;create function auth.jwt() returns jsonb language sql as $$select '{}'::jsonb$$;grant usage on schema auth to anon,authenticated,service_role;grant execute on function auth.jwt() to anon,authenticated,service_role;");
 for(const file of ['001_core.sql','002_import.sql','003_projection.sql','004_import_checksums.sql','005_maintenance.sql','006_staging.sql','021_staging_padron.sql','022_padron_full_read.sql','023_padron_snapshot.sql','024_personas_inscripciones.sql','025_evaluation_id_load.sql','026_padron_single_source_backup.sql','031_grupos.sql','032_equipos_habilitados.sql'])await restored.exec(fs.readFileSync(new URL('../sql/'+file,import.meta.url),'utf8'));
 await restored.query("insert into mc_private.settings values(true,'muni360-ugi-ensayo','owner',$1,$2,'preparing',$3,now()+interval '1 day')",['temporary-secret-'.repeat(4),JSON.stringify(areas),sha(secret)]);
 for(const unit of current.units){const body=JSON.stringify(unit.data),checksum=sha(body);await restored.query('select public.mc_import_part($1,$2,0,1,$3,$4)',[secret,unit.unit,checksum,body]);await restored.query('select public.mc_import_unit($1,$2)',[unit.unit,checksum]);}
 assert.ok(current.units.slice(1).some(u=>u.data.institutional.grupos.length>0));
 for(const table of ['personas','inscripciones','movimientos_padron','personas_revision','grupos','grupos_historial']){const q='select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),\'[]\'::jsonb) as rows from mc_private.'+table+' t';assert.deepEqual((await restored.query(q)).rows[0].rows,(await db.query(q)).rows[0].rows,table);}
 const habilitadas=async base=>(await base.query('select name,equipos_habilitado from mc_private.activities order by name')).rows;
 assert.ok((await habilitadas(db)).some(r=>r.name==='Colonia'&&r.equipos_habilitado));
 assert.deepEqual(await habilitadas(restored),await habilitadas(db));
 await restored.close();
});
await db.close();
