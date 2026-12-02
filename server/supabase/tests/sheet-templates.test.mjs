import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {db,rpc,areas} from './browser-fixture.mjs';
import {sha} from '../functions/muni360/domain.mjs';
const secret='mci_'+'a'.repeat(64);
await db.exec(fs.readFileSync(new URL('../sql/005_maintenance.sql',import.meta.url),'utf8'));
await db.exec(fs.readFileSync(new URL('../sql/011_sheet_templates.sql',import.meta.url),'utf8'));
await db.query('insert into mc_private.maintenance(id,source_hash) values(true,$1)',[sha(secret)]);
const before=await db.query('select name,version,epoch from mc_private.activities order by name');
await test('rejects missing, invalid and projection-only secrets without queuing work',async()=>{
  for(const p_secret of [null,'wrong','worker-test'])await assert.rejects(()=>rpc('mc_prepare_sheet_templates',{p_secret},'anon'));
});
await test('preparation is resumable and preserves registered views, records and versions',async()=>{
  const first=await rpc('mc_prepare_sheet_templates',{p_secret:secret},'anon');
  assert.equal(first.pending,2);assert.equal(first.targets.length,2);
  await rpc('mc_worker_ack',{p_secret:secret,p_activity:areas[0],p_version:0,p_sheet:'EXISTING_VIEW_123456789012345',p_staging:[]},'anon');
  let next=await rpc('mc_prepare_sheet_templates',{p_secret:secret},'anon');assert.equal(next.pending,1);
  assert.equal(next.targets.find(t=>t.activity===areas[0]).sheet_id,'EXISTING_VIEW_123456789012345');
  await rpc('mc_worker_ack',{p_secret:secret,p_activity:areas[1],p_version:0,p_sheet:'SECOND_VIEW_123456789012345',p_staging:[]},'anon');
  next=await rpc('mc_prepare_sheet_templates',{p_secret:secret},'anon');assert.equal(next.pending,0);
  assert.deepEqual((await db.query('select name,version,epoch from mc_private.activities order by name')).rows,before.rows);
  assert.equal((await db.query('select count(*)::int n from mc_private.outbox')).rows[0].n,0);
});
await test('does not silently prepare an inactive catalog',async()=>{
  await db.query('update mc_private.activities set enabled=false where name=$1',[areas[0]]);
  await assert.rejects(()=>rpc('mc_prepare_sheet_templates',{p_secret:secret},'anon'));
});
await test('Dirección encola creación o regeneración conservando destinos y staging',async()=>{
  await db.query('update mc_private.activities set enabled=true where name=$1',[areas[0]]);
  // Isolate the reset dependency. The queue reads only these two fields.
  await db.exec('create table mc_private.reset_jobs(activity text,status text)');
  await db.exec(fs.readFileSync(new URL('../sql/033_sheet_projection_request.sql',import.meta.url),'utf8'));
  const owner=(await db.query('select owner_uid from mc_private.settings')).rows[0].owner_uid;
  const activity=areas[0],args={p_uid:owner,p_activity:activity};
  const pending=JSON.stringify([{jugador:"Persona ficticia",categoria:"Grupo ficticio"}]);
  await db.query("update mc_private.staging set rows=$2::jsonb where activity=$1",[activity,pending]);
  const readStaging=async()=>(await db.query("select rows::text from mc_private.staging where activity=$1",[activity])).rows[0].rows;
  const beforeStaging=await readStaging();
  assert.match(beforeStaging,/Persona ficticia/);
  const before=(await db.query('select * from mc_private.sheet_targets order by activity')).rows;
  const call=(body=args,role='service_role')=>rpc('mc_request_sheet_projection',body,role);
  await assert.rejects(()=>call(args,'anon'));
  await assert.rejects(()=>call({...args,p_uid:'other'}));
  await db.query("insert into mc_private.reset_jobs values($1,'pending')",[activity]);
  await assert.rejects(()=>call(),/borrado en curso/);
  await db.query("update mc_private.reset_jobs set status='complete'");
  assert.deepEqual(await call(),{queued:true,creating:false});
  assert.deepEqual(await call(),{queued:true,creating:false});
  assert.deepEqual((await db.query('select * from mc_private.sheet_targets order by activity')).rows,before);
  assert.equal((await db.query('select count(*)::int n from mc_private.outbox')).rows[0].n,1);
  assert.equal(await readStaging(),beforeStaging);
  await db.query('delete from mc_private.sheet_targets where activity=$1',[activity]);
  assert.deepEqual(await call(),{queued:true,creating:true});
});
await db.close();
