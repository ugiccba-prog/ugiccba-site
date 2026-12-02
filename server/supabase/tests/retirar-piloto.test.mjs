import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {db} from './browser-fixture.mjs';import {sha} from '../functions/muni360/domain.mjs';
const sql=f=>fs.readFileSync(new URL('../sql/'+f,import.meta.url),'utf8');
const mci='mci_'+'e'.repeat(64);
await db.exec(sql('005_maintenance.sql'));
await db.query('insert into mc_private.maintenance(id,source_hash)values(true,$1) on conflict (id) do update set source_hash=excluded.source_hash',[sha(mci)]);
await db.exec("create table mp_private.athletes(id int);insert into mp_private.athletes values(1);create function public.mp_worker_jobs(p_secret text) returns integer language sql as 'select 1';create function public.mp_profile() returns integer language sql as 'select 1';");
const auth=s=>db.query('select mc_private.worker_auth($1)',[s]);
const existe=async q=>(await db.query(q)).rows[0].n>0;

await test('antes de 035 la clave del piloto todavía pasaba por mp_private',async()=>{
 await auth(mci);await auth('worker-test');
 await assert.rejects(()=>auth('cualquier-otra'));
});

await test('035 deja sólo la clave institucional y borra el piloto sin tocar mc_private',async()=>{
 const usuarios=(await db.query('select count(*)::int n from mc_private.users')).rows[0].n;
 await db.exec(sql('035_retirar_piloto.sql'));
 await auth(mci);
 await assert.rejects(()=>auth('worker-test'),e=>e.code==='42501');
 await assert.rejects(()=>auth('mci_'+'0'.repeat(64)),e=>e.code==='42501');
 assert.equal(await existe("select count(*)::int n from pg_namespace where nspname='mp_private'"),false);
 assert.equal(await existe("select count(*)::int n from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='public' and p.proname like 'mp\\_%'"),false);
 assert.equal((await db.query('select count(*)::int n from mc_private.users')).rows[0].n,usuarios);
 assert.equal(await existe('select count(*)::int n from mc_private.maintenance'),true);
 // Repetirla no falla ni cambia nada.
 await db.exec(sql('035_retirar_piloto.sql'));await auth(mci);
});
