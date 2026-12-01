const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),crypto=require('node:crypto');
const source=fs.readFileSync(require('node:path').join(__dirname,'../tools/SheetsInstitucional.gs'),'utf8');
function setup(n=25){
 const owner='owner@example.invalid',files=new Map(),rows=new Map(),props=new Map(),calls=[],clears=[],logs=[];
 const user={getEmail:()=>owner},head=['Apellido','Nombre','DNI','Equipo/Grupo','Tira/Subgrupo','Estado','ID fila'];
 const job={pending:true,id:'test-job',targets:Array.from({length:n},(_,i)=>({activity:'Actividad '+i,sheet_id:'sheet-'+i})),backup:null,sheetBackups:{},cleared:{}};
 job.targets.forEach(t=>rows.set(t.sheet_id,[['Ficticio','Ana','','Mini','A','Listo','id-'+t.sheet_id]]));
 let shared=false,corrupt=false,changed=false,loseReceipt=false,clearFailure=false,cancelOnClear=false;
 const acl={getSharingAccess:()=>shared?'PUBLIC':'PRIVATE',getOwner:()=>user,getEditors:()=>[],getViewers:()=>[]};
 const folder={...acl,getId:()=> 'folder',getFilesByName(name){const match=[...files.values()].filter(f=>f.name===name);return {hasNext:()=>match.length>0,next:()=>match.shift()};},createFile(blob){const id='file-'+files.size,f={...acl,name:blob.name,getId:()=>id,getBlob:()=>({...blob,raw:corrupt?'corrupt':blob.raw})};files.set(id,f);return f;}};
 const c={console:{error:x=>logs.push(x)},Session:{getEffectiveUser:()=>user},DriveApp:{Access:{PRIVATE:'PRIVATE'},getFolderById:()=>folder,createFolder:()=>folder,getFileById:id=>files.get(id)},Utilities:{DigestAlgorithm:{SHA_256:'sha256'},Charset:{UTF_8:'utf8'},computeDigest:(_,s)=>Array.from(crypto.createHash('sha256').update(s).digest()),newBlob:(raw,type,name)=>({raw,name}),gzip:(blob,name)=>({...blob,name}),ungzip:blob=>({getDataAsString:()=>blob.raw})},Sheets:{Spreadsheets:{Values:{get(sheet,range){const target=job.targets.find(t=>t.sheet_id===sheet);if(range.includes('ControlMuni360'))return {values:[['MUNI360_SUPABASE_MIGRATION_V1'],[target.activity]]};if(range.includes('A1:G1'))return {values:[head]};return {values:structuredClone(rows.get(sheet))};},clear(_,sheet,range){assert.equal(range,"'CargaPadron'!A2:G");assert.ok(job.backup);assert.ok(job.sheetBackups[job.targets.find(t=>t.sheet_id===sheet).activity]);if(clearFailure)throw Error('simulated clear failure');clears.push(sheet);rows.set(sheet,[]);if(cancelOnClear)job.cancelRequested=true;}}}}};
 // Model Sheets atomic batches with separate active and protected capture tabs.
 const captures=new Map();
 let editAtRotation=false,loseRotation=false;
 const api=c.Sheets.Spreadsheets;
 api.Values.batchGet=(sheet,{ranges})=>({valueRanges:ranges.map(range=>api.Values.get(sheet,range))});
 const originalGet=api.Values.get;
 api.Values.get=(sheet,range)=>range.startsWith("'Muni360 reset ")?{values:structuredClone(captures.get(sheet).rows)}:originalGet(sheet,range);
 api.get=sheet=>({sheets:[{properties:{sheetId:0,title:'CargaPadron'}},...(captures.has(sheet)?[{
  properties:{sheetId:1,title:'Muni360 reset '+job.id},protectedRanges:[{description:'Muni360 reset '+job.id,range:{sheetId:1}}]
 }]:[])]});
 api.batchUpdate=({requests},sheet)=>{
  if(requests[0].duplicateSheet){
   assert.ok(requests.some(r=>r.addProtectedRange));assert.ok(requests.some(r=>r.updateCells?.fields==='userEnteredValue'));
   assert.ok(job.backup&&job.sheetBackups[job.targets.find(t=>t.sheet_id===sheet).activity]);assert.ok(!captures.has(sheet));
   assert.equal(job.clearing,job.targets.find(t=>t.sheet_id===sheet).activity);
   if(clearFailure)throw Error('simulated batch failure');
   if(editAtRotation)rows.get(sheet)[0][0]='Edición simultánea';
   captures.set(sheet,{rows:structuredClone(rows.get(sheet))});rows.set(sheet,[]);clears.push(sheet);
   if(cancelOnClear)job.cancelRequested=true;
   if(editAtRotation)rows.get(sheet).push(['Entrada posterior']);
   if(loseRotation){loseRotation=false;throw Error('respuesta del lote perdida');}
  }else{
   if(requests.some(r=>r.copyPaste)){
    assert.ok(requests.some(r=>r.insertRange));rows.set(sheet,[...captures.get(sheet).rows,...rows.get(sheet)]);
   }
   assert.ok(requests.some(r=>r.deleteSheet));captures.delete(sheet);
  }
 };
 vm.createContext(c);vm.runInContext(source,c);
 function rpc(name,p){assert.equal(name,'mc_reset_worker');calls.push(p.p_action);const a=p.p_action,t=p.p_activity;
  if(a==='list')return structuredClone(job);
  if(a==='preflight'){assert.equal(typeof p.p_report.private,'boolean');assert.equal(p.p_report.protocol,2);return {ok:true};}
  if(a==='begin_clear'){if(job.cancelRequested)throw Error('cancel requested');job.clearing=t;return {ok:true};}
  if(a==='cancel_ack'){assert.ok(job.cancelRequested&&!job.clearing);job.pending=false;return {ok:true};}
  if(a==='backup')return {format:'MUNI360_SUPABASE_BACKUP_V1',resetJob:job.id,units:[{},{}]};
  if(a==='database_saved'){job.backup=p.p_report;return {ok:true};}
  if(a==='sheet_saved'){job.sheetBackups[t]=p.p_report;if(changed){const id=job.targets.find(x=>x.activity===t).sheet_id;rows.get(id)[0][0]='Editado';}return {ok:true};}
  if(a==='sheet_cleared'){if(loseReceipt){loseReceipt=false;throw Error('lost receipt');}job.cleared[t]=true;job.clearing=null;return {ok:true};}
  if(a==='finish'){if(job.cancelRequested)throw Error('cancel requested');assert.ok(job.targets.every(x=>job.cleared[x.activity]&&rows.get(x.sheet_id).length===0));job.pending=false;return {ok:true};}
  if(a==='failed')return {ok:true};
  throw Error('unexpected '+a);
 }
 return {run:()=>c.procesarBorradoPruebasUGI(rpc,{getProperty:k=>props.get(k),setProperty:(k,v)=>props.set(k,v)}),job,rows,files,calls,clears,logs,setShared:v=>shared=v,setCorrupt:v=>corrupt=v,setChanged:v=>changed=v,setLoseReceipt:v=>loseReceipt=v,setClearFailure:v=>clearFailure=v,captures,setEditAtRotation:v=>editAtRotation=v,setLoseRotation:v=>loseRotation=v,setCancelOnClear:v=>cancelOnClear=v};
}
test('25 planillas: guarda y verifica 26 respaldos antes de terminar; procesa cinco por ciclo',()=>{const e=setup();for(let i=0;i<5;i++){assert.equal(e.run(),true);assert.equal(e.clears.length,(i+1)*5);assert.equal(e.job.pending,i<4);}assert.equal(e.files.size,26);assert.equal(e.calls.filter(x=>x==='finish').length,1);assert.equal(e.run(),false);});
test('carpeta compartida o respaldo corrupto: no limpia ni finaliza',()=>{for(const kind of ['shared','corrupt']){const e=setup(1);if(kind==='shared')e.setShared(true);else e.setCorrupt(true);e.run();assert.equal(e.clears.length,0);assert.ok(e.calls.includes('failed'));assert.ok(!e.calls.includes('finish'));}});
test('cambio de filas entre respaldo y limpieza: preserva filas nuevas',()=>{const e=setup(1);e.setChanged(true);e.run();assert.equal(e.rows.get('sheet-0')[0][0],'Editado');assert.equal(e.clears.length,0);assert.ok(e.job.pending);assert.ok(e.calls.includes('failed'));});
test('un vaciado incierto no se repite; un acuse perdido se reconcilia sin duplicar respaldo',()=>{const e=setup(1);e.setClearFailure(true);e.run();assert.equal(e.files.size,2);assert.equal(e.clears.length,0);e.setClearFailure(false);e.run();assert.equal(e.clears.length,0);assert.ok(e.job.pending);assert.equal(e.calls.filter(x=>x==='begin_clear').length,1);const f=setup(1);f.setLoseReceipt(true);f.run();assert.equal(f.clears.length,1);assert.ok(f.job.pending);f.run();assert.equal(f.files.size,2);assert.equal(f.clears.length,1);assert.equal(f.job.pending,false);});

test('cancel before first clear: no backup or clear; acknowledge from fresh run',()=>{const e=setup(2);e.job.cancelRequested=true;e.run();assert.equal(e.clears.length,0);assert.equal(e.job.pending,false);assert.ok(e.calls.includes('cancel_ack'));});
test('cancel during clear: no second clear or finish; next run acknowledges',()=>{const e=setup(2);e.setCancelOnClear(true);e.run();assert.equal(e.clears.length,1);assert.ok(e.job.pending);assert.ok(!e.calls.includes('finish'));e.run();assert.equal(e.clears.length,1);assert.equal(e.job.pending,false);});
test('uncertain clear keeps cancellation pending; lost receipt can be reconciled without a second clear',()=>{const e=setup(1);e.setClearFailure(true);e.run();e.job.cancelRequested=true;e.run();assert.ok(e.job.pending);assert.equal(e.clears.length,0);assert.ok(!e.calls.includes('cancel_ack'));const f=setup(1);f.setLoseReceipt(true);f.run();f.job.cancelRequested=true;f.run();assert.equal(f.clears.length,1);assert.equal(f.job.pending,false);});

test('cancelación sin vaciado pendiente se confirma aun con Drive no disponible',()=>{const e=setup(1);e.setShared(true);e.job.cancelRequested=true;e.run();assert.equal(e.job.pending,false);assert.equal(e.clears.length,0);});

test('una edición durante el lote y otra posterior se conservan aun si se pierde la respuesta',()=>{
 const e=setup(1);e.setEditAtRotation(true);e.setLoseRotation(true);e.run();
 assert.equal(e.captures.size,1);assert.equal(e.job.pending,true);
 e.run();assert.deepEqual(e.rows.get('sheet-0').map(r=>r[0]),['Edición simultánea','Entrada posterior']);
 assert.equal(e.captures.size,0);assert.equal(e.clears.length,1);assert.ok(!e.calls.includes('finish'));
 e.run();assert.equal(e.clears.length,1);assert.equal(e.job.pending,true);
});
