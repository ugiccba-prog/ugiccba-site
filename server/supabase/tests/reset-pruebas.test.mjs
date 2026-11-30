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
await db.exec("update mc_private.activities set enabled=true;update mc_private.settings set mode='ready',import_hash=null,import_expires=null;");
for(const name of ['005_maintenance.sql','006_staging.sql','021_staging_padron.sql','022_padron_full_read.sql','023_padron_snapshot.sql','024_personas_inscripciones.sql','025_evaluation_id_load.sql','026_padron_single_source_backup.sql','027_reset_pruebas.sql'])await db.exec(fs.readFileSync(new URL('../sql/'+name,import.meta.url),'utf8'));
await db.query("insert into mc_private.identities values($1,'a-1','activo') on conflict do nothing",[sha(idSecret+':12345678')]);
await db.query("insert into mc_private.staging(activity,rows,ready,updated_at) values($1,'[{\"apellido\":\"Uno\",\"nombre\":\"ficticio\"}]',true,now()) on conflict(activity) do update set rows=excluded.rows,ready=true",[areas[0]]);
const call=(uid,body,path)=>createHandler({rpc,verify:async()=>({uid,email:uid+'@example.invalid',nombre:uid})})({token:'SQL_TEST_NOT_GOOGLE',path,body});
const reset=(uid,body)=>call(uid,body,'/api/admin/reset-pruebas');
const read=(activity)=>call('owner',{tipo:'LECTURA',deporte:activity},'/api/operations');
const count=async table=>Number((await db.query('select count(*) as n from mc_private.'+table)).rows[0].n);
await test('borrado de prueba: solo la cuenta propietaria y con la frase exacta',async()=>{
 assert.equal(await count('personas'),4);assert.equal(await count('inscripciones'),4);
 await assert.rejects(()=>reset('coord',{confirmacion:'BORRAR TODO'}),/propietaria/);
 await assert.rejects(()=>reset('owner',{confirmacion:'borrar'}),/BORRAR TODO/);
 await assert.rejects(()=>reset('owner',{confirmacion:'BORRAR TODO',deporte:'No existe'}),/Actividad inválida/);
 assert.equal((await read(areas[0])).padron.length,2);
});
await test('borrado de una actividad: la otra queda intacta',async()=>{
 const r=await reset('owner',{confirmacion:'BORRAR TODO',deporte:areas[1]});assert.equal(r.alcance,areas[1]);
 const b=await read(areas[1]),a=await read(areas[0]);
 assert.equal(b.padron.length,0);assert.equal(b.asistencia.length,0);assert.equal(b.evaluaciones.length,0);assert.deepEqual(b.gestos,['Tiro']);
 assert.equal(a.padron.length,2);assert.equal(a.asistencia.length,1);
 assert.equal(await count('personas'),2);assert.equal(await count('inscripciones'),2);assert.equal(await count('identities'),1);
});
await test('borrado total: no queda ninguna persona, identidad ni lectura de la planilla; usuarios y configuración se conservan',async()=>{
 const r=await reset('owner',{confirmacion:'BORRAR TODO'});assert.equal(r.alcance,'Todas las actividades');
 for(const activity of areas){const s=await read(activity);assert.equal(s.padron.length,0);assert.equal(s.asistencia.length,0);assert.equal(s.evaluaciones.length,0);assert.deepEqual(s.gestos,['Tiro']);}
 for(const table of ['personas','inscripciones','movimientos_padron','identities','fichas','audit','receipts','archives'])assert.equal(await count(table),0,table);
 const staging=(await db.query("select count(*) filter(where jsonb_array_length(rows)>0 or ready) as n from mc_private.staging")).rows[0].n;assert.equal(Number(staging),0);
 assert.equal(await count('users'),2);assert.equal(await count('resets'),2);
 const outbox=(await db.query('select activity from mc_private.outbox order by activity')).rows.map(x=>x.activity);assert.deepEqual(outbox,[...areas].sort());
 assert.equal(JSON.stringify((await db.query('select conteos from mc_private.resets')).rows).includes('ficticio'),false);
});
await db.close();
