import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {db,areas} from './browser-fixture.mjs';

const migration = name => db.exec(fs.readFileSync(new URL('../sql/'+name,import.meta.url),'utf8'));
for(const name of [
 '005_maintenance.sql','006_staging.sql','009_access_notifications.sql','012_weekly_coordinator_alerts.sql',
 '021_staging_padron.sql','022_padron_full_read.sql','023_padron_snapshot.sql','024_personas_inscripciones.sql',
 '025_evaluation_id_load.sql','026_padron_single_source_backup.sql','031_grupos.sql','036_asistencia_semanal.sql'
]) await migration(name);

test('aviso semanal: identifica grupos activos sin asistencia real por actividad y fecha',async()=>{
 const [activity,otherActivity]=areas;
 const result=async()=> (await db.query(
  "select mc_private.groups_without_attendance($1,date '2026-12-04') as groups",[activity]
 )).rows[0].groups;
 const mark=(date,category,team,status,groupId)=>({
  fecha:date,categoria:category,equipo:team,estado:status,...(groupId?{grupoId:groupId}:{})
 });
 const save=(area,key,rows)=>db.query(
  "insert into mc_private.records(activity,kind,key,data) values($1,'asistencia',$2,$3)",
  [area,JSON.stringify([key]),JSON.stringify({kind:'asistencia',rows})]
 );

 assert.deepEqual(await result(),['Mini · A','Mini · B']);
 await save(activity,'boundary',[
  mark('2026-11-26','Mini','A','P | Sem:N'),
  mark('2026-12-04','Mini','A','N | Sem:V'),
  mark('2026-12-05','Mini','B','T | Sem:N')
 ]);
 await save(otherActivity,'separate',[mark('2026-12-04','Mini','B','P | Sem:N')]);
 assert.deepEqual(await result(),['Mini · A','Mini · B']);

 const {id}= (await db.query(
  "select id from mc_private.grupos where activity=$1 and equipo_grupo='Mini' and tira='A'",[activity]
 )).rows[0];
 await db.query("update mc_private.grupos set equipo_grupo='Infantiles' where id=$1",[id]);
 await save(activity,'previous-friday',[mark('2026-11-27','Nombre anterior','A','A | Sem:N',id)]);
 assert.deepEqual(await result(),['Mini · B']);
 await save(activity,'older-format',[mark('2026-12-04',' mini ','b','T | Sem:N')]);
 assert.deepEqual(await result(),[]);
});
