import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
const {PGlite}=createRequire(import.meta.url)(process.env.MUNI_PGLITE_MODULE||'@electric-sql/pglite');
// Minimal synthetic schema. No purge implementation and no production connection.
const db=new PGlite();await db.waitReady;
await db.exec(`
create role anon;create role authenticated;create role service_role;
create schema mc_private;
grant usage on schema mc_private to anon,authenticated,service_role;
create table mc_private.reset_jobs(id uuid primary key,uid text,activity text,targets jsonb,status text default 'pending',created_at timestamptz default now(),finished_at timestamptz,last_error_at timestamptz,db_backup jsonb,sheet_backups jsonb default '{}',cleared jsonb default '{}',result jsonb);
create table mc_private.reset_control(id boolean primary key,enabled boolean,private_backup_checked_at timestamptz);
insert into mc_private.reset_control values(true,true,now());
create table mc_private.outbox(activity text);
create table mc_private.padron_parts(activity text);
create table mc_private.staging(activity text,ready boolean,batch_id text,expected_rows integer,source_hash text,pending_hash text,snapshot_revision bigint,updated_at timestamptz);
create function mc_private.reset_assert_owner(p_uid text) returns void language plpgsql as $$begin if p_uid<>'owner' then raise exception using errcode='42501',message='No autorizado';end if;end$$;
create function mc_private.source_auth(p_secret text) returns void language plpgsql as $$begin if p_secret<>'fixture' then raise exception using errcode='42501',message='No autorizado';end if;end$$;
create function mc_private.reset_worker(p_secret text,p_action text,p_job uuid default null,p_activity text default null,p_report jsonb default null) returns jsonb language plpgsql security definer as $$
begin
 if p_action='sheet_cleared' then update mc_private.reset_jobs set cleared=cleared||jsonb_build_object(p_activity,true) where id=p_job;
 elsif p_action='preflight' then update mc_private.reset_control set private_backup_checked_at=case when p_report->>'private'='true' then now() else null end;
 elsif p_action='finish' then raise exception 'Unexpected finish in non-destructive fixture';
 end if;return '{"ok":true}'::jsonb;
end$$;
create function mc_private.reset_status(p_uid text) returns jsonb language sql as $$select '{}'::jsonb$$;
create function mc_private.reset_cancel(p_uid text) returns jsonb language sql as $$select '{}'::jsonb$$;
revoke all on function mc_private.reset_cancel(text) from public,anon,authenticated;
grant execute on function mc_private.reset_cancel(text) to service_role;
`);
await db.exec(fs.readFileSync(new URL('../sql/030_reset_cancelacion_coordinada.sql',import.meta.url),'utf8'));
const id='11111111-1111-4111-8111-111111111111';
const q=async(sql,args=[]) => (await db.query(sql,args)).rows[0]?.value;
const worker=(action,activity=null,report=null,key='fixture')=>q('select public.mc_reset_worker($1,$2,$3,$4,$5) as value',[key,action,id,activity,report===null?null:JSON.stringify(report)]);
const cancel=(uid='owner')=>q('select mc_private.reset_cancel($1) as value',[uid]);
const status=()=>q("select mc_private.reset_status('owner') as value");
await test('protocol readiness, authorization and cancellation during in-flight clear',async()=>{
 await worker('preflight',null,{private:true});assert.equal((await status()).backupReady,false);
 await worker('preflight',null,{private:true,protocol:2});assert.equal((await status()).backupReady,true);
 await db.query("insert into mc_private.reset_jobs(id,uid,activity,targets,db_backup,sheet_backups) values($1,'owner','A','[{\"activity\":\"A\"}]','{}','{\"A\":{}}')",[id]);
 await db.exec("insert into mc_private.staging values('A',true,'batch',1,'hash','hash',1,now()),('B',true,null,null,null,null,1,now());");
 await assert.rejects(()=>cancel('other'),/No autorizado/);
 await assert.rejects(()=>worker('begin_clear','A',null,'wrong'),/No autorizado/);
 assert.equal((await worker('begin_clear','A')).ok,true);
 let r=await cancel();assert.equal(r.status,'pending');assert.equal(r.cancelRequested,true);assert.equal(r.clearing,'A');
 assert.equal((await cancel()).status,'pending');
 await assert.rejects(()=>worker('cancel_ack'),/vaciado en curso/);
 await assert.rejects(()=>worker('finish'),/Cancelación solicitada/);
 await assert.rejects(()=>worker('begin_clear','A'),/Cancelación solicitada/);
 await worker('sheet_cleared','A',{empty:true});
 assert.equal((await status()).status,'pending');
 await worker('cancel_ack');
 r=await status();assert.equal(r.status,'cancelled');assert.equal(r.cleared,1);
 const rows=(await db.query('select activity,ready,snapshot_revision from mc_private.staging order by activity')).rows;
 assert.equal(rows[0].ready,false);assert.equal(Number(rows[0].snapshot_revision),2);assert.equal(rows[1].ready,true);
 await assert.rejects(()=>worker('begin_clear','A'),/ya no está pendiente/);
});
await db.close();
