import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {randomUUID} from 'node:crypto';
import {db,rpc,areas} from './browser-fixture.mjs';
import {sha} from '../functions/muni360/domain.mjs';
// Datos ficticios. Cadena completa de migraciones hasta 034 sobre una base local.
const sql=name=>fs.readFileSync(new URL('../sql/'+name,import.meta.url),'utf8');
for(const name of ['005_maintenance.sql','006_staging.sql','014_inteligencia.sql','015_surveys.sql','021_staging_padron.sql','022_padron_full_read.sql','023_padron_snapshot.sql','024_personas_inscripciones.sql','025_evaluation_id_load.sql','026_padron_single_source_backup.sql','027_reset_pruebas.sql','028_reset_pruebas_seguro.sql','029_reset_cancelar.sql','030_reset_cancelacion_coordinada.sql','031_grupos.sql','032_equipos_habilitados.sql','033_sheet_projection_request.sql'])await db.exec(sql(name));
const secret='mci_'+'a'.repeat(64);
await db.query('insert into mc_private.maintenance(id,source_hash) values(true,$1)',[sha(secret)]);
await db.exec(sql('034_sheet_lifecycle.sql'));
const [A,B]=areas,SHEET_A='SHEET_A_ID_1234567890ABCDEF',SHEET_B='SHEET_B_ID_1234567890ABCDEF';
const owner='owner',key=()=>randomUUID().replace(/-/g,'');
const worker=(name,args)=>rpc(name,{p_secret:secret,...args},'anon');
const outbox=async a=>(await db.query('select * from mc_private.outbox where activity=$1',[a])).rows[0];
const targetState=async a=>(await db.query('select state from mc_private.sheet_targets where activity=$1',[a])).rows[0]?.state;
const status=a=>rpc('mc_sheet_status',{p_uid:owner,p_activity:a});
const fila=i=>({fila:i+2,categoria:'Mini',equipo:'A',jugador:'Persona ficticia '+i,apellido:'Ficticia',nombre:'Persona '+i,dni:'',filaId:randomUUID()});
const batchCall=(activity,sheet,p_action,extra={})=>worker('mc_worker_padron_batch',{p_activity:activity,p_sheet:sheet,p_action,p_batch:null,p_total:null,p_offset:null,p_rows:null,p_hash:null,...extra});
async function read(activity,sheet,rows=[fila(1)]){
  const batch=randomUUID(),hash=sha(JSON.stringify(rows));
  const begin=await batchCall(activity,sheet,'begin',{p_batch:batch,p_total:rows.length,p_hash:hash});
  if(begin.unchanged)return {hash,rows};
  if(rows.length)await batchCall(activity,sheet,'part',{p_batch:batch,p_offset:0,p_rows:rows});
  await batchCall(activity,sheet,'finish',{p_batch:batch});
  return {hash,rows};
}
const revision=async a=>(await db.query('select snapshot_revision::text r from mc_private.staging where activity=$1',[a])).rows[0].r;
async function confirmCopy(activity,sheet){
  const jobs=await worker('mc_worker_jobs',{p_limit:10});
  const job=jobs.find(j=>j.activity===activity);
  return worker('mc_worker_projection_ack',{p_activity:activity,p_version:job.version,p_sheet:sheet});
}
async function settled(activity,sheet,rows){
  // Vincula el destino y deja una lectura vigente y sin cola.
  await db.query("insert into mc_private.outbox(activity,version) select name,version from mc_private.activities where name=$1 on conflict(activity) do nothing",[activity]);
  await confirmCopy(activity,sheet);
  return read(activity,sheet,rows);
}

await db.query('delete from mc_private.outbox');
await test('«sincronizado» no aparece mientras una regeneración de la misma versión sigue en cola',async()=>{
  assert.equal((await status(A)).estado,'sin_planilla');
  await settled(A,SHEET_A);
  const ok=await status(A);
  assert.equal(ok.estado,'sincronizado');assert.ok(ok.confirmadaEn);
  assert.deepEqual(await rpc('mc_request_sheet_projection',{p_uid:owner,p_activity:A}),{queued:true,creating:false});
  const [pending]=(await db.query('select a.projected_version>=a.version as ya_proyectada from mc_private.activities a where name=$1',[A])).rows;
  assert.equal(pending.ya_proyectada,true,'la versión ya figuraba como proyectada: el indicador anterior habría dicho «verificado»');
  assert.equal((await status(A)).estado,'solicitada');
  const jobs=await worker('mc_worker_jobs',{p_limit:5});
  assert.equal(jobs.length,1);
  assert.equal((await status(A)).estado,'procesando');
  await worker('mc_worker_projection_failure',{p_activity:A,p_version:jobs[0].version,p_error:'Google no respondió'});
  const failed=await status(A);assert.equal(failed.estado,'error');assert.match(failed.error,/Google/);
  await rpc('mc_request_sheet_projection',{p_uid:owner,p_activity:A});
  assert.equal((await status(A)).estado,'solicitada','una solicitud nueva reemplaza el error anterior');
  await confirmCopy(A,SHEET_A);
  assert.equal((await status(A)).estado,'sincronizado');
});

await test('solo el propietario con rol Dirección UGI consulta o solicita; Coordinación y Profe no',async()=>{
  for(const uid of ['teacher','reader','nadie'])for(const fn of ['mc_sheet_status','mc_request_sheet_projection'])await assert.rejects(()=>rpc(fn,{p_uid:uid,p_activity:A}),/Dirección UGI/);
  await assert.rejects(()=>rpc('mc_sheet_status',{p_uid:owner,p_activity:A},'anon'));
});

await test('una planilla con error pasa al final de la cola y no frena a las demás',async()=>{
  await settled(B,SHEET_B);
  for(const a of [A,B])await rpc('mc_request_sheet_projection',{p_uid:owner,p_activity:a});
  await db.query("update mc_private.outbox set updated_at=now()-interval '1 hour' where activity=$1",[A]);
  const first=await worker('mc_worker_jobs',{p_limit:1});
  assert.equal(first[0].activity,A);
  await worker('mc_worker_projection_failure',{p_activity:A,p_version:first[0].version,p_error:'Destino rechazado'});
  const next=await worker('mc_worker_jobs',{p_limit:1});
  assert.equal(next[0].activity,B,'la planilla caída ya no ocupa el primer lugar');
  assert.equal((await status(A)).estado,'error');
  await confirmCopy(B,SHEET_B);
  assert.equal((await status(B)).estado,'sincronizado');
  await rpc('mc_request_sheet_projection',{p_uid:owner,p_activity:A});
  await confirmCopy(A,SHEET_A);
});

await test('el retiro se bloquea con copia pendiente, lectura incompleta, borrado en curso o padrón que cambió',async()=>{
  const req=(a=A,rev)=>rpc('mc_request_sheet_retirement',{p_uid:owner,p_activity:a,p_request:key()+key(),p_revision:rev});
  const rev=await revision(A);
  await assert.rejects(()=>rpc('mc_request_sheet_retirement',{p_uid:'teacher',p_activity:A,p_request:key()+key(),p_revision:rev}),/Dirección UGI/);
  await assert.rejects(()=>rpc('mc_request_sheet_retirement',{p_uid:owner,p_activity:A,p_request:'corta',p_revision:rev}),/inválido/);
  await assert.rejects(()=>req(A,'999'),/cambió mientras se revisaba/);
  // proyección en curso o en cola
  await rpc('mc_request_sheet_projection',{p_uid:owner,p_activity:A});
  await assert.rejects(()=>req(A,rev),/copia a Sheets está solicitada/);
  await confirmCopy(A,SHEET_A);
  // cambios de la base sin confirmar
  await db.query('update mc_private.activities set version=version+1 where name=$1',[A]);
  await assert.rejects(()=>req(A,rev),/todavía no llegaron a Sheets/);
  await db.query('update mc_private.activities set projected_version=version where name=$1',[A]);
  // lectura de CargaPadron en curso (lote sin terminar) y lectura vieja
  const batch=randomUUID();
  await batchCall(A,SHEET_A,'begin',{p_batch:batch,p_total:3,p_hash:'h'.repeat(40)});
  await assert.rejects(()=>req(A,rev),/incompleta o desactualizada/);
  await read(A,SHEET_A);
  await db.query("update mc_private.staging set updated_at=now()-interval '20 minutes' where activity=$1",[A]);
  await assert.rejects(()=>req(A,rev),/incompleta o desactualizada/);
  await read(A,SHEET_A,[fila(1)]);
  await db.query("update mc_private.staging set updated_at=now() where activity=$1",[A]);
  // borrado de prueba pendiente
  await db.query("insert into mc_private.reset_jobs(uid,activity,targets,status) values('owner',$1,'[]'::jsonb,'pending')",[A]);
  const rev2=await revision(A);
  await assert.rejects(()=>req(A,rev2),/borrado de prueba en curso/);
  await db.query("update mc_private.reset_jobs set status='complete'");
  assert.equal(await targetState(A),'active','ningún bloqueo dejó el destino a medio retirar');
  assert.equal((await db.query("select count(*)::int n from mc_private.sheet_retirements")).rows[0].n,0);
});

await test('retiro: doble clic idempotente, fallas entre pasos recuperables y confirmación con respaldo',async()=>{
  const request=key()+key(),rev=await revision(A);
  const first=await rpc('mc_request_sheet_retirement',{p_uid:owner,p_activity:A,p_request:request,p_revision:rev});
  assert.equal(first.retiring,true);
  const again=await rpc('mc_request_sheet_retirement',{p_uid:owner,p_activity:A,p_request:request,p_revision:rev});
  assert.equal(again.id,first.id);assert.equal(again.repeat,true);
  const other=await rpc('mc_request_sheet_retirement',{p_uid:owner,p_activity:A,p_request:key()+key(),p_revision:rev});
  assert.equal(other.id,first.id,'una segunda solicitud no abre otro retiro');
  assert.equal((await db.query("select count(*)::int n from mc_private.sheet_retirements where activity=$1",[A])).rows[0].n,1);
  assert.equal(await targetState(A),'retiring');
  assert.equal((await status(A)).estado,'retirando');
  // Mientras se retira: no hay trabajos, ni lecturas, ni confirmaciones, ni solicitudes de copia.
  assert.deepEqual((await worker('mc_worker_targets',{})).map(t=>t.activity),[B]);
  await assert.rejects(()=>rpc('mc_request_sheet_projection',{p_uid:owner,p_activity:A}),/retirada o en retiro/);
  await assert.rejects(()=>read(A,SHEET_A,[fila(9)]),/retirada o en retiro/);
  await assert.rejects(()=>worker('mc_worker_equipos',{p_activity:A,p_sheet:SHEET_A,p_rows:[]}),/retirada o en retiro/);
  await assert.rejects(()=>rpc('mc_staging_snapshot',{p_uid:owner,p_activity:A}),/retirada/);
  await db.query('update mc_private.activities set version=version+1 where name=$1',[A]);
  assert.equal(await outbox(A),undefined,'los cambios de la base no se encolan hacia un destino suspendido');
  await db.query('update mc_private.activities set version=version-1 where name=$1',[A]);
  // El puente ve el retiro y confirma sin respaldo: se rechaza.
  const listed=await worker('mc_retire_worker',{p_action:'list'});
  assert.equal(listed.pending,true);assert.equal(listed.activity,A);assert.equal(listed.sheetId,SHEET_A);
  const report={sourceHash:listed.sourceHash,sourceRows:listed.sourceRows};
  await assert.rejects(()=>worker('mc_retire_worker',{p_action:'confirm',p_job:listed.id,p_report:report}),/respaldo verificado/);
  // Falla entre pasos: el respaldo quedó guardado pero la confirmación se perdió; se reintenta.
  const backup={fileId:'archivo-ficticio',sha256:'a'.repeat(64)};
  await worker('mc_retire_worker',{p_action:'backup_saved',p_job:listed.id,p_report:backup});
  await worker('mc_retire_worker',{p_action:'backup_saved',p_job:listed.id,p_report:backup});
  await assert.rejects(()=>worker('mc_retire_worker',{p_action:'backup_saved',p_job:listed.id,p_report:{...backup,sha256:'b'.repeat(64)}}),/otro respaldo/);
  await assert.rejects(()=>worker('mc_retire_worker',{p_action:'confirm',p_job:listed.id,p_report:{...report,sourceHash:'otra-lectura'}}),/cambió durante el retiro/);
  assert.equal(await targetState(A),'retiring','una lectura distinta no confirma ni suelta el destino');
  assert.equal((await worker('mc_retire_worker',{p_action:'fail',p_job:listed.id,p_report:{error:'Drive sin respuesta'}})).closed,false);
  assert.equal((await worker('mc_retire_worker',{p_action:'list'})).attempts,1);
  assert.deepEqual(await worker('mc_retire_worker',{p_action:'confirm',p_job:listed.id,p_report:report}),{ok:true});
  assert.deepEqual(await worker('mc_retire_worker',{p_action:'confirm',p_job:listed.id,p_report:report}),{ok:true,repeat:true});
  assert.equal(await targetState(A),'retired');
  assert.equal((await status(A)).estado,'retirada');
  assert.equal((await worker('mc_retire_worker',{p_action:'list'})).pending,false);
  // El vínculo y los datos se conservan.
  const kept=(await db.query('select sheet_id,retire_backup from mc_private.sheet_targets where activity=$1',[A])).rows[0];
  assert.equal(kept.sheet_id,SHEET_A);assert.equal(kept.retire_backup.fileId,'archivo-ficticio');
  assert.equal((await rpc('mc_sheet_link',{p_uid:owner,p_activity:A})).sheetId,SHEET_A);
  // Repetir el retiro ya hecho no abre otro.
  assert.equal((await rpc('mc_request_sheet_retirement',{p_uid:owner,p_activity:A,p_request:key()+key(),p_revision:rev})).already,true);
  // Una confirmación tardía del puente no puede revivir una copia.
  await assert.rejects(()=>worker('mc_worker_projection_ack',{p_activity:A,p_version:0,p_sheet:SHEET_A}),/retirada/);
  // Sigue sincronizando la otra planilla.
  await rpc('mc_request_sheet_projection',{p_uid:owner,p_activity:B});
  await confirmCopy(B,SHEET_B);
  assert.equal((await status(B)).estado,'sincronizado');
});

await test('reconexión: mismo archivo, lectura nueva obligatoria y regeneración confirmada',async()=>{
  const request=key()+key();
  await assert.rejects(()=>rpc('mc_reconnect_sheet',{p_uid:'teacher',p_activity:A,p_request:request}),/Dirección UGI/);
  assert.deepEqual(await rpc('mc_reconnect_sheet',{p_uid:owner,p_activity:A,p_request:request}),{reconnected:true});
  assert.deepEqual(await rpc('mc_reconnect_sheet',{p_uid:owner,p_activity:A,p_request:request}),{reconnected:true,repeat:true});
  assert.equal((await rpc('mc_reconnect_sheet',{p_uid:owner,p_activity:A,p_request:key()+key()})).already,true);
  assert.equal(await targetState(A),'active');
  assert.equal((await db.query('select sheet_id from mc_private.sheet_targets where activity=$1',[A])).rows[0].sheet_id,SHEET_A);
  assert.equal((await status(A)).estado,'solicitada');
  await assert.rejects(()=>rpc('mc_staging_snapshot',{p_uid:owner,p_activity:A}),/lectura completa/,'no se reutiliza la lectura anterior al retiro');
  assert.deepEqual((await worker('mc_worker_targets',{})).map(t=>t.activity).sort(),[A,B].sort());
  await confirmCopy(A,SHEET_A);await read(A,SHEET_A);
  assert.equal((await status(A)).estado,'sincronizado');
  assert.equal((await rpc('mc_staging_snapshot',{p_uid:owner,p_activity:A})).rows.length,1);
});

await test('cancelar o agotar un retiro devuelve el destino a la sincronización',async()=>{
  let rev=await revision(A);
  await rpc('mc_request_sheet_retirement',{p_uid:owner,p_activity:A,p_request:key()+key(),p_revision:rev});
  await assert.rejects(()=>rpc('mc_reconnect_sheet',{p_uid:owner,p_activity:A,p_request:key()+key()}),/todavía no terminó/);
  assert.deepEqual(await rpc('mc_cancel_sheet_retirement',{p_uid:owner,p_activity:A}),{cancelled:true});
  assert.deepEqual(await rpc('mc_cancel_sheet_retirement',{p_uid:owner,p_activity:A}),{cancelled:false});
  assert.equal(await targetState(A),'active');
  // Una confirmación del puente después de cancelar no retira nada.
  const old=(await db.query("select id,source_hash,source_rows from mc_private.sheet_retirements where status='cancelled'")).rows[0];
  await assert.rejects(()=>worker('mc_retire_worker',{p_action:'confirm',p_job:old.id,p_report:{sourceHash:old.source_hash,sourceRows:old.source_rows}}),/ya no está vigente/);
  assert.equal(await targetState(A),'active');
  // Tres fallas, o una definitiva, cierran el retiro.
  rev=await revision(A);
  await rpc('mc_request_sheet_retirement',{p_uid:owner,p_activity:A,p_request:key()+key(),p_revision:rev});
  const job=await worker('mc_retire_worker',{p_action:'list'});
  assert.deepEqual(await worker('mc_retire_worker',{p_action:'fail',p_job:job.id,p_report:{error:'La planilla cambió',final:true}}),{ok:true,closed:true});
  assert.equal(await targetState(A),'active');
  await rpc('mc_request_sheet_retirement',{p_uid:owner,p_activity:A,p_request:key()+key(),p_revision:rev});
  await db.query("update mc_private.sheet_retirements set requested_at=now()-interval '2 hours' where status='requested'");
  assert.equal((await worker('mc_retire_worker',{p_action:'list'})).pending,false);
  assert.equal(await targetState(A),'active');
  assert.equal((await db.query("select count(*)::int n from mc_private.sheet_retirements where status='failed'")).rows[0].n,2);
});

await test('las migraciones no tocaron registros, permisos ni destinos',async()=>{
  assert.equal((await db.query('select count(*)::int n from mc_private.sheet_targets')).rows[0].n,2);
  assert.equal((await db.query("select count(*)::int n from mc_private.users")).rows[0].n,3);
  for(const t of ['sheet_retirements'])await assert.rejects(()=>db.exec(`set role anon; select * from mc_private.${t}`));
  await db.exec('reset role');
});
await db.close();
