import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {randomUUID} from 'node:crypto';
import {db,rpc,call,areas} from './browser-fixture.mjs';
import {sha} from '../functions/muni360/domain.mjs';
// Rutas de Dirección para el estado, el retiro y la reconexión de planillas. Datos ficticios, base local.
const sql=name=>fs.readFileSync(new URL('../sql/'+name,import.meta.url),'utf8');
for(const name of ['005_maintenance.sql','006_staging.sql','014_inteligencia.sql','015_surveys.sql','021_staging_padron.sql','022_padron_full_read.sql','023_padron_snapshot.sql','024_personas_inscripciones.sql','025_evaluation_id_load.sql','026_padron_single_source_backup.sql','027_reset_pruebas.sql','028_reset_pruebas_seguro.sql','029_reset_cancelar.sql','030_reset_cancelacion_coordinada.sql','031_grupos.sql','032_equipos_habilitados.sql','033_sheet_projection_request.sql','034_sheet_lifecycle.sql'])await db.exec(sql(name));
const [A]=areas,SHEET='SHEET_RUTAS_PRUEBA_1234567890',secret='mci_'+'a'.repeat(64);
await db.query('insert into mc_private.maintenance(id,source_hash) values(true,$1)',[sha(secret)]);
const worker=(name,args)=>rpc(name,{p_secret:secret,...args},'anon');
const key=()=>randomUUID().replace(/-/g,'');
const status=()=>call('owner',{deporte:A},'/api/sheets/status');
// El padrón de la actividad (fixture): Juan (DNI), Pedro y Otro. CargaPadron los repite igual.
const fila=(i,jugador,categoria,equipo,dni='')=>({fila:i+2,filaId:randomUUID(),apellido:jugador.split(' ')[0],nombre:jugador.split(' ').slice(1).join(' '),dni,categoria,equipo});
const igual=[fila(0,'Juan ficticio','Mini','A','12345678'),fila(1,'Pedro ficticio','Mini','A'),fila(2,'Otro ficticio','Mini','B')];
const leer=async(rows)=>{
  await db.query("insert into mc_private.staging(activity,rows,ready,updated_at,snapshot_revision,source_hash) values($1,$2,true,now(),1,$3) on conflict(activity) do update set rows=excluded.rows,ready=true,batch_id=null,updated_at=now(),snapshot_revision=mc_private.staging.snapshot_revision+1,source_hash=excluded.source_hash",[A,JSON.stringify(rows),sha(JSON.stringify(rows))]);
  return (await db.query('select snapshot_revision::text r from mc_private.staging where activity=$1',[A])).rows[0].r;
};
await db.query('delete from mc_private.outbox');
await db.query("insert into mc_private.sheet_targets(activity,sheet_id) values($1,$2)",[A,SHEET]);
await db.query('update mc_private.activities set projected_version=version,sheet_confirmed_version=version,sheet_confirmed_at=now() where name=$1',[A]);

await test('estado y solicitudes: sólo Dirección UGI, con la actividad habilitada',async()=>{
  assert.equal((await status()).estado,'sincronizado');
  // Coordinación con acceso total a la actividad tampoco administra planillas.
  await db.query(`insert into mc_private.users(uid,record) select 'coord',record||'{"uid":"coord","rol":"Coordinación","nombre":"coord"}'::jsonb from mc_private.users where uid='teacher'`);
  for(const uid of ['coord','teacher','reader'])for(const path of ['/api/sheets/status','/api/sheets/retire','/api/sheets/retire/cancel','/api/sheets/reconnect'])
    await assert.rejects(()=>call(uid,{deporte:A,requestId:key()},path),/Dirección UGI/,uid+' '+path);
  await assert.rejects(()=>call('owner',{deporte:'Actividad inexistente'},'/api/sheets/status'));
  await assert.rejects(()=>call('owner',{deporte:A,requestId:'corto'},'/api/sheets/retire'),/inválido/);
});

await test('«Actualizar vistas» no confirma mientras una regeneración de la misma versión sigue en cola',async()=>{
  assert.equal((await call('owner',{deporte:A},'/api/sheets/sync')).verified,true);
  await call('owner',{deporte:A},'/api/sheets/projection');
  assert.equal((await status()).estado,'solicitada');
  await assert.rejects(()=>call('owner',{deporte:A},'/api/sheets/sync'),/solicitada y todavía no empezó/);
  const [job]=await worker('mc_worker_jobs',{p_limit:5});
  assert.equal((await status()).estado,'procesando');
  await assert.rejects(()=>call('owner',{deporte:A},'/api/sheets/sync'),/todavía no se confirmó tras leer Google/);
  await worker('mc_worker_projection_failure',{p_activity:A,p_version:job.version,p_error:'Google no respondió'});
  await assert.rejects(()=>call('owner',{deporte:A},'/api/sheets/sync'),/falló.*Google no respondió/);
  await worker('mc_worker_jobs',{p_limit:5});
  await worker('mc_worker_projection_ack',{p_activity:A,p_version:job.version,p_sheet:SHEET});
  const ok=await call('owner',{deporte:A},'/api/sheets/sync');
  assert.equal(ok.verified,true);assert.ok(ok.confirmadaEn);
  assert.equal((await status()).estado,'sincronizado');
});

await test('preparación: la primera revisión vincula las filas y deja el padrón al día',async()=>{
  await leer(igual);
  const decisiones={[igual[1].filaId]:{action:'vincular',id:'p2'},[igual[2].filaId]:{action:'vincular',id:'p3'}};
  const pv=await call('owner',{deporte:A,decisiones},'/api/padron/preview');
  assert.equal(pv.errores.length,0);
  const profile=(await call('owner',{},'/api/me')).profile;
  await call('owner',{tipo:'PADRON_SYNC',deporte:A,requestId:randomUUID(),accessVersion:profile.version,revision:pv.revision,temporada:pv.temporada,hash:pv.hash,decisiones});
  const [job]=await worker('mc_worker_jobs',{p_limit:5});
  await worker('mc_worker_projection_ack',{p_activity:A,p_version:job.version,p_sheet:SHEET});
  await leer(igual);
  assert.equal((await status()).estado,'sincronizado');
});
await test('retiro: con cargas pendientes de aplicar no se retira y la planilla sigue sincronizando',async()=>{
  const nueva=fila(3,'Nueva ficticia','Mini','A');
  await leer([...igual,nueva]);
  await assert.rejects(()=>call('owner',{deporte:A,requestId:key()+key()},'/api/sheets/retire'),e=>e.status===409&&/sin aplicar \(1 altas\)/.test(e.message));
  await leer(igual.slice(1));
  await assert.rejects(()=>call('owner',{deporte:A,requestId:key()+key()},'/api/sheets/retire'),/bajas propuestas/);
  assert.equal((await db.query('select state from mc_private.sheet_targets where activity=$1',[A])).rows[0].state,'active');
  assert.equal((await db.query('select count(*)::int n from mc_private.sheet_retirements')).rows[0].n,0);
  await db.query("update mc_private.staging set updated_at=now()-interval '30 minutes' where activity=$1",[A]);
  await assert.rejects(()=>call('owner',{deporte:A,requestId:key()+key()},'/api/sheets/retire'),/lectura completa y reciente/);
});

await test('retiro y reconexión de punta a punta con un respaldo registrado',async()=>{
  await leer(igual);
  const request=key()+key();
  const first=await call('owner',{deporte:A,requestId:request},'/api/sheets/retire');
  assert.equal(first.retiring,true);
  assert.equal((await call('owner',{deporte:A,requestId:request},'/api/sheets/retire')).id,first.id,'doble clic');
  assert.equal((await status()).estado,'retirando');
  const job=await worker('mc_retire_worker',{p_action:'list'});
  assert.equal(job.activity,A);assert.equal(job.sourceRows,3);
  await worker('mc_retire_worker',{p_action:'backup_saved',p_job:job.id,p_report:{fileId:'archivo-ficticio',sha256:'c'.repeat(64)}});
  await worker('mc_retire_worker',{p_action:'confirm',p_job:job.id,p_report:{sourceHash:job.sourceHash,sourceRows:job.sourceRows}});
  const retired=await status();
  assert.equal(retired.estado,'retirada');assert.equal(retired.planilla,'retired');
  await assert.rejects(()=>call('owner',{deporte:A},'/api/padron/preview'),/retirada/);
  await assert.rejects(()=>call('owner',{deporte:A},'/api/sheets/sync'),/retirada/);
  // El padrón, las asistencias y los permisos siguen intactos y editables en Muni360.
  const lectura=await call('teacher',{tipo:'LECTURA',deporte:A});
  assert.equal(lectura.padron.length,3);
  const reconnect=key()+key();
  assert.deepEqual((await call('owner',{deporte:A,requestId:reconnect},'/api/sheets/reconnect')).reconnected,true);
  assert.equal((await call('owner',{deporte:A,requestId:reconnect},'/api/sheets/reconnect')).repeat,true);
  assert.equal((await status()).estado,'solicitada');
  assert.equal((await db.query('select sheet_id from mc_private.sheet_targets where activity=$1',[A])).rows[0].sheet_id,SHEET);
});
await db.close();
