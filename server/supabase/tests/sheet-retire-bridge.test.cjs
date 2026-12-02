const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),crypto=require('node:crypto'),zlib=require('node:zlib');
const source=fs.readFileSync(require('node:path').join(__dirname,'../tools/SheetsInstitucional.gs'),'utf8');
// Retiro seguro de una planilla con Google simulado y datos ficticios. Modela el servidor con el mismo contrato que 034.
const HEAD=['Apellido','Nombre','DNI','Equipo/Grupo','Tira/Subgrupo','Estado','ID fila'];
function setup({equipos=null}={}){
 const owner='owner@example.invalid',user={getEmail:()=>owner},logs=[],calls=[],props=new Map(),files=new Map();
 let shared=false,writes=0,hook=null,loseConfirm=false;
 const sheet={control:[['MUNI360_SUPABASE_MIGRATION_V1'],['Actividad ficticia']],carga:[['Ficticia','Ana','','Mini','A','Listo para revisar en Muni360','11111111-1111-4111-8111-111111111111'],['Ficticia','Eva','','Mini','B','Listo para revisar en Muni360','22222222-2222-4222-8222-222222222222']],equipos:equipos&&equipos.map(e=>[...e])};
 const acl={getSharingAccess:()=>shared?'ANYONE':'PRIVATE',getOwner:()=>user,getEditors:()=>[],getViewers:()=>[]};
 const folder={...acl,getId:()=>'carpeta',
  getFilesByName(name){const m=[...files.values()].filter(f=>f.name===name);return {hasNext:()=>m.length>0,next:()=>m.shift()};},
  createFile(blob){const id='archivo-'+files.size,f={...acl,name:blob.name,blob,getId:()=>id,getBlob:()=>blob};files.set(id,f);return f;}};
 const serverJob={id:'11111111-aaaa-4aaa-8aaa-111111111111',activity:'Actividad ficticia',sheetId:'PLANILLA_FICTICIA_ID_1234567890',backup:null,attempts:0};
 const server={job:{...serverJob},open:true,state:'retiring',confirmed:0,failures:[],backup:null};
 const c={console:{error:x=>logs.push(String(x)),log(){}},Session:{getEffectiveUser:()=>user},
  DriveApp:{Access:{PRIVATE:'PRIVATE'},getFolderById:()=>folder,createFolder:()=>folder,getFilesByName:()=>({hasNext:()=>false})},
  PropertiesService:{getScriptProperties:()=>({getProperty:k=>props.get(k),setProperty:(k,v)=>props.set(k,v)})},
  Utilities:{DigestAlgorithm:{SHA_256:'sha256'},Charset:{UTF_8:'utf8'},getUuid:()=>crypto.randomUUID(),
   computeDigest:(_,s)=>Array.from(crypto.createHash('sha256').update(s).digest(),b=>b>127?b-256:b),
   base64EncodeWebSafe:b=>Buffer.from(Array.from(b,x=>x&255)).toString('base64url'),
   gzip:(b,n)=>({name:n||b.name,data:zlib.gzipSync(b.data)}),ungzip:b=>({getDataAsString:()=>zlib.gunzipSync(b.data).toString('utf8')}),
   newBlob:(data,type,name)=>({data:Buffer.from(data),type,name})},
  Sheets:{Spreadsheets:{Values:{
   get(id,range,opt){
    assert.equal(id,serverJob.sheetId);
    if(range.includes('ControlMuni360'))return {values:sheet.control};
    if(range==="'CargaPadron'!A1:G")return {values:[HEAD,...sheet.carga]};
    if(range==="'Equipos'!A2:C")return {values:sheet.equipos.map(r=>r.slice(0,3))};
    if(range==="'Equipos'!A1:E")return {values:[['Equipo/Grupo','Tira/Subgrupo','Estado','Avisos','ID'],...sheet.equipos]};
    throw Error('Lectura inesperada '+range);},
   batchGet(id,{ranges}){return {valueRanges:ranges.map(r=>({values:r==="'CargaPadron'!A1:G1"?[HEAD]:sheet.carga}))};},
   update(){writes++;throw Error('El retiro no debe escribir en la planilla.');}},
   batchUpdate(){writes++;throw Error('El retiro no debe modificar la planilla.');}}},
  UrlFetchApp:{fetch(url,opt){
   const name=url.split('/').at(-1),p=JSON.parse(opt.payload);calls.push([name,p.p_action]);
   let result;
   if(name==='mc_retire_worker'){
    if(p.p_action==='list')result=server.open?{pending:true,...server.job,backup:server.backup}:{pending:false};
    else if(p.p_action==='backup_saved'){server.backup=p.p_report;result={ok:true};}
    else if(p.p_action==='confirm'){if(loseConfirm){loseConfirm=false;return {getResponseCode:()=>500,getContentText:()=>'{}'};}server.confirmed++;server.state='retired';server.open=false;server.report=p.p_report;result={ok:true};}
    else if(p.p_action==='fail'){server.failures.push(p.p_report);server.job.attempts++;if(p.p_report.final||server.job.attempts>=3){server.open=false;server.state='active';}result={ok:true};}
   }else throw Error('RPC inesperado '+name);
   return {getResponseCode:()=>200,getContentText:()=>JSON.stringify(result)};}}};
 vm.createContext(c);vm.runInContext(source,c);
 // Lo que el servidor guardó en la última lectura: mismas filas y misma huella que usa el puente.
 const staging=()=>c.filasCargaPadronUGI(sheet.carga,null).staging;
 const sourceHash=()=>Buffer.from(crypto.createHash('sha256').update(JSON.stringify(staging())).digest()).toString('base64url');
 server.job.sourceHash=sourceHash();server.job.sourceRows=staging().length;
 if(equipos)server.job.equipos=equipos.map(e=>({equipoGrupo:e[0],tira:e[1],estado:e[2]}));
 return {c,sheet,server,files,logs,calls,props,get writes(){return writes;},setShared:v=>shared=v,loseConfirm:()=>loseConfirm=true,
  run:()=>c.procesarRetirosUGI((n,a)=>{const r=c.UrlFetchApp.fetch('https://x/rpc/'+n,{payload:JSON.stringify(a)});if(r.getResponseCode()!==200)throw Error('HTTP '+r.getResponseCode());return JSON.parse(r.getContentText());},c.PropertiesService.getScriptProperties()),
  sourceHash,staging,restore:()=>{}};
}
const backups=e=>[...e.files.values()];
const read=f=>JSON.parse(zlib.gunzipSync(f.blob.data).toString('utf8'));

test('retiro: respalda en una carpeta privada, no escribe en la planilla y confirma con la lectura verificada',()=>{
 const e=setup();
 assert.equal(e.run(),true);
 assert.equal(e.server.state,'retired');assert.equal(e.server.confirmed,1);
 assert.equal(e.writes,0,'el archivo no se modifica');
 assert.deepEqual(e.server.report,{sourceHash:e.sourceHash(),sourceRows:2});
 const [file]=backups(e);assert.equal(backups(e).length,1);
 const body=read(file);assert.equal(body.formato,'MUNI360_RETIRO_PLANILLA_V1');assert.equal(body.cargaPadron.length,3);
 assert.equal(e.server.backup.sha256,crypto.createHash('sha256').update(JSON.stringify(body)).digest('hex'));
 assert.deepEqual(e.calls.map(x=>x.join(':')),['mc_retire_worker:list','mc_retire_worker:backup_saved','mc_retire_worker:confirm']);
});

test('retiro: sin retiro abierto no hace nada',()=>{const e=setup();e.server.open=false;assert.equal(e.run(),false);assert.equal(backups(e).length,0);});

test('retiro: filas nuevas o editadas sin leer cancelan el retiro y no guardan ni confirman nada',()=>{
 for(const edit of [
  s=>s.carga.push(['Nueva','Persona','','Mini','A','','']),      // fila agregada sin ID: carga pendiente
  s=>{s.carga[0][0]='Otro apellido';},                          // dato editado después de la última lectura
  s=>{s.carga.pop();}                                           // fila borrada
 ]){
  const e=setup();edit(e.sheet);
  assert.equal(e.run(),true);
  assert.equal(e.server.confirmed,0);assert.equal(backups(e).length,0);
  assert.equal(e.server.failures.at(-1).final,true);assert.match(e.server.failures.at(-1).error,/todavía no leyó/);
  assert.equal(e.server.state,'active');
 }
});

test('retiro: Equipos con cambios sin leer se detecta; con la misma lectura se respalda también',()=>{
 const equipos=[['Mini','A','Activo','Al día.','id-a'],['Mini','B','Activo','Al día.','id-b']];
 const ok=setup({equipos});assert.equal(ok.run(),true);assert.equal(ok.server.confirmed,1);
 assert.equal(read(backups(ok)[0]).equipos.length,3);
 const renamed=setup({equipos});renamed.sheet.equipos[1][0]='Mini renombrado';
 renamed.run();assert.equal(renamed.server.confirmed,0);assert.match(renamed.server.failures[0].error,/Equipos tiene cambios/);
 const archived=setup({equipos});archived.sheet.equipos[0][2]='Archivado';
 archived.run();assert.equal(archived.server.confirmed,0);
 // Las columnas Avisos e ID las escribe el puente: cambiarlas no cuenta como edición de Coordinación.
 const avisos=setup({equipos});avisos.sheet.equipos[0][3]='Pendiente';avisos.sheet.equipos[0][4]='otro-id';
 avisos.run();assert.equal(avisos.server.confirmed,1);
});

test('retiro: una edición simultánea durante el respaldo se detecta y no confirma',()=>{
 const e=setup(),original=e.c.UrlFetchApp.fetch;
 e.c.UrlFetchApp.fetch=(url,opt)=>{const r=original(url,opt);if(url.endsWith('mc_retire_worker')&&JSON.parse(opt.payload).p_action==='backup_saved')e.sheet.carga[1][1]='Editada ahora';return r;};
 e.run();
 assert.equal(e.server.confirmed,0);assert.match(e.server.failures.at(-1).error,/editó durante el retiro/);
 assert.equal(e.server.state,'active');
 // El respaldo queda en la carpeta privada: no se pierde nada.
 assert.equal(backups(e).length,1);
});

test('retiro: carpeta compartida, planilla distinta o respaldo corrupto cancelan sin confirmar',()=>{
 const shared=setup();shared.setShared(true);shared.run();
 assert.equal(shared.server.confirmed,0);assert.equal(backups(shared).length,0);assert.match(shared.server.failures[0].error,/carpeta privada/);
 const foreign=setup();foreign.sheet.control=[['PRODUCCION'],['Otra']];foreign.run();
 assert.equal(foreign.server.confirmed,0);assert.equal(foreign.server.failures[0].final,true);
 const corrupt=setup(),create=corrupt.c.DriveApp.getFolderById().createFile;
 const folder=corrupt.c.DriveApp.getFolderById();folder.createFile=blob=>{const f=create(blob);const bad={...blob,data:zlib.gzipSync(Buffer.from('{}'))};f.getBlob=()=>bad;return f;};
 corrupt.run();assert.equal(corrupt.server.confirmed,0);assert.match(corrupt.server.failures[0].error,/verificación/);
});

test('retiro: un fallo de la confirmación se reintenta reutilizando el respaldo y termina una sola vez',()=>{
 const e=setup();e.loseConfirm();
 assert.equal(e.run(),true);
 assert.equal(e.server.confirmed,0);assert.equal(e.server.failures.length,1);assert.equal(e.server.failures[0].final,false);
 assert.equal(e.server.open,true,'el retiro sigue abierto para el reintento');
 assert.equal(backups(e).length,1);
 e.run();e.run();
 assert.equal(e.server.confirmed,1,'no se confirma dos veces');
 assert.equal(backups(e).length,1,'se reutiliza el mismo respaldo');
 // Si la planilla cambió entre intentos, el respaldo viejo no sirve y el retiro se cierra sin retirar.
 const f=setup();f.loseConfirm();f.run();f.sheet.carga[0][1]='Cambio entre intentos';f.run();
 assert.equal(f.server.confirmed,0);assert.equal(f.server.state,'active');
});

test('retiro: tres fallos seguidos cierran el retiro y la planilla vuelve a sincronizar',()=>{
 const e=setup();e.setShared(true);
 e.run();e.run();e.run();
 assert.equal(e.server.state,'active');assert.equal(e.server.open,false);assert.equal(e.server.failures.length,3);
 assert.ok(e.logs.every(x=>!/PLANILLA_FICTICIA_ID|Ficticia|Ana/.test(x)),'los registros no llevan nombres ni identificadores de archivo');
});

test('retiro: el proceso principal lo ejecuta aparte de las copias y sin tocar las demás planillas',()=>{
 const e=setup(),seen=[];e.props.set('UGI_SUPABASE_MAINTENANCE_KEY','mci_fake');
 const calls=[];
 e.c.procesarBorradoPruebasUGI=()=>false;
 e.c.procesarRetirosUGI=()=>{calls.push('retiro');throw Error('falla del retiro');};
 e.c.actualizarStagingPadronUGI=t=>seen.push(t.activity);
 const real=e.c.UrlFetchApp.fetch;
 e.c.UrlFetchApp.fetch=(url,opt)=>{const n=url.split('/').at(-1);
  const r=n==='mc_reset_worker'?{pending:false}:n==='mc_worker_jobs'?[]:n==='mc_worker_targets'?[{activity:'Otra actividad',sheet_id:'OTRA_PLANILLA_ID_1234567890'}]:null;
  return r?{getResponseCode:()=>200,getContentText:()=>JSON.stringify(r)}:real(url,opt);};
 e.c.LockService={getScriptLock:()=>({tryLock:()=>true,releaseLock(){}})};
 assert.equal(e.c.sincronizarMuni360SupabaseOriginalUGI().verified,0);
 assert.deepEqual(calls,['retiro']);assert.deepEqual(seen,['Otra actividad']);
});
