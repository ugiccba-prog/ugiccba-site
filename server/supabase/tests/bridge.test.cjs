const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto');
const source=fs.readFileSync(require('node:path').join(__dirname,'../tools/SheetsCompleto.gs'),'utf8');
function setup(){let writes=0,acks=0,corrupt=false,badMarker=false,lostAck=false;const saved={},job={activity:'Actividad ficticia',version:1,sheet_id:'TEST_NEW_SHEET_ID_123456789',state:{padron:[{id:'p1',categoria:'Mini',equipo:'A',jugador:'=Ficticio'}],asistencia:[],evaluaciones:[],gestos:[],fichas:{}},archives:[],audit:[]};const c={console,PropertiesService:{getScriptProperties:()=>({getProperty:k=>({SUPABASE_PILOT_URL:'https://kaalffshnrkxviqaymhv.supabase.co',SUPABASE_PILOT_PUBLISHABLE_KEY:'public',SUPABASE_PILOT_WORKER_KEY:'private',PILOT_WORKER_EXPIRES:'2099-01-01T00:00:00Z'})[k]})},LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock(){}})},Utilities:{formatDate:()=> '11/11/2026 20:00:00',base64EncodeWebSafe:s=>Buffer.from(s).toString('base64url'),getUuid:()=>crypto.randomUUID(),computeDigest:(_,s)=>crypto.createHash('sha256').update(s).digest(),DigestAlgorithm:{SHA_256:'sha256'}},UrlFetchApp:{fetch(url,opt){assert.ok(JSON.parse(opt.payload).p_secret);const ack=url.endsWith('mc_worker_projection_ack');if(ack){acks++;if(lostAck)throw Error('lost ack');}return {getResponseCode:()=>200,getContentText:()=>JSON.stringify(ack?{verified:true,version:1}:url.endsWith('mc_worker_targets')?[]:[job])};}},Sheets:{Spreadsheets:{get:()=>({sheets:Object.keys(c.tablasSupabaseUGI(job)).concat(['CargaPadron']).map(title=>({properties:{title,sheetId:title,gridProperties:{rowCount:1000}}}))}),batchUpdate(body){writes++;for(const req of body.requests.filter(r=>r.updateCells)){const u=req.updateCells;const target=saved[u.range.sheetId]||[];target.splice(u.range.startRowIndex,u.range.endRowIndex-u.range.startRowIndex,...u.rows.map(r=>r.values.map(v=>{assert.ok(!('formulaValue' in v.userEnteredValue));return v.userEnteredValue.stringValue??v.userEnteredValue.numberValue;})));saved[u.range.sheetId]=target;}},Values:{get(sheet,range){return {values:range.includes('ControlMuni360')?[[badMarker?'PRODUCTION':'MUNI360_SUPABASE_MIGRATION_V1'],[job.activity]]:[]};},batchGet(sheet,{ranges}){return {valueRanges:ranges.map((r,i)=>({values:corrupt&&i===0?[['corrupted']]:r.startsWith("'CargaPadron'!A1:")?[['Apellido','Nombre','DNI','Equipo/Grupo','Tira/Subgrupo','Estado','ID fila']]:r.startsWith("'CargaPadron'")?[]:saved[r.replaceAll("'",'')]}))};}}}}};vm.createContext(c);vm.runInContext(source,c);return {c,job,get writes(){return writes;},get acks(){return acks;},saved,setCorrupt:()=>corrupt=true,setBad:()=>badMarker=true,setLost:v=>lostAck=v};}
test('full views use literal names, preserve zero points and ack only after readback',()=>{const e=setup();assert.equal(e.c.sincronizarMuni360Supabase().verified,1);assert.equal(e.saved.Padron[1][3],'=Ficticio');assert.equal(e.saved.Padron[1][4],'');assert.equal(e.acks,1);});
test('wrong destination or altered readback cannot acknowledge',()=>{const e=setup();e.setBad();assert.throws(()=>e.c.sincronizarMuni360Supabase(),/Destino/);assert.equal(e.writes,0);const f=setup();f.setCorrupt();assert.throws(()=>f.c.sincronizarMuni360Supabase(),/confirmó/);assert.equal(f.acks,0);});
test('lost ack repeats snapshot replacement without appending duplicate rows',()=>{const e=setup();e.setLost(true);assert.throws(()=>e.c.sincronizarMuni360Supabase(),/lost ack/);e.setLost(false);assert.equal(e.c.sincronizarMuni360Supabase().verified,1);assert.equal(e.saved.Padron.length,2);});
const exportSource=fs.readFileSync(require('node:path').join(__dirname,'../tools/ExportarDesdeSheets.gs'),'utf8');
test('export is pinned, preserves Unicode across chunks and sends no credentials to logs',()=>{let chunks=[],logs=[];const secret='mci_'+'c'.repeat(64),state={padron:[],asistencia:[],evaluaciones:[],fichas:{note:'x'.repeat(49980)+'🏑'.repeat(100)},gestos:[],email:'',sesiones:[]},properties={UGI_SUPABASE_IMPORT_KEY:secret};const c={console:{log:s=>logs.push(s)},PropertiesService:{getScriptProperties:()=>({getProperty:k=>properties[k],setProperty:(k,v)=>properties[k]=v})},configUGI:()=>({project:'muni360-ugi-ensayo',owner:'owner',secret:'INTERNAL_ID_SECRET',id:'PRIVATE_SHEET',map:{Test:'VIEW'}}),LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock(){}})},SHEETS_METADATA_CACHE_UGI:null,sha:v=>crypto.createHash('sha256').update(typeof v==='string'?v:JSON.stringify(v)).digest('hex'),loadUsersUGI:()=>({users:[],history:{}}),readTablesUGI:()=>({}),rowsUGI:()=>[],loadActivityUGI:()=>({state,meta:{},versions:{},receipts:[],audit:{},archives:{}}),UrlFetchApp:{fetch(url,opt){assert.equal(url,'https://kaalffshnrkxviqaymhv.supabase.co/rest/v1/rpc/mc_import_part');const p=JSON.parse(opt.payload);assert.equal(p.p_secret,secret);chunks.push(p);return {getResponseCode:()=>200,getContentText:()=>'{"ok":true}'};}}};vm.createContext(c);vm.runInContext(exportSource,c);assert.equal(c.exportarMuni360ASupabase().unidades,2);for(const unit of ['global','Test']){const parts=chunks.filter(p=>p.p_unit===unit).sort((a,b)=>a.p_part-b.p_part),raw=parts.map(p=>p.p_body).join('');assert.equal(crypto.createHash('sha256').update(raw).digest('hex'),parts[0].p_checksum);JSON.parse(raw);}assert.ok(logs.every(s=>!s.includes(secret)&&!s.includes('INTERNAL_ID_SECRET')));});

function institutional(){const e=setup(),props={UGI_SUPABASE_MAINTENANCE_KEY:'mci_fake'};e.c.PropertiesService.getScriptProperties=()=>({getProperty:k=>props[k],setProperty:(k,v)=>props[k]=v,deleteProperty:k=>{delete props[k];}});e.c.sha=s=>crypto.createHash('sha256').update(s).digest('hex');const old=e.c.UrlFetchApp.fetch;e.c.UrlFetchApp.fetch=(url,opt)=>url.endsWith('mc_reset_worker')?{getResponseCode:()=>200,getContentText:()=>'{"pending":false}'}:url.endsWith('mc_worker_targets')?{getResponseCode:()=>200,getContentText:()=>"[]"}:old(url,opt);vm.runInContext(fs.readFileSync(require('node:path').join(__dirname,'../tools/SheetsInstitucional.gs'),'utf8'),e.c);return e;}
test('institutional copy handles a large season in bounded batches without duplicating rows',()=>{const e=institutional();e.job.state.asistencia=Array.from({length:5000},(_,i)=>({fecha:'2026-11-01',categoria:'Mini',equipo:'A',jugador:'Ficticio '+i,estado:'P | Sem:N',clima:'N',puntosCiudad:0}));assert.equal(e.c.sincronizarMuni360SupabaseOriginalUGI().verified,1);assert.equal(e.saved.Asistencia.length,5001);assert.ok(e.writes>1);assert.equal(e.saved.Asistencia[1][7],0);assert.equal(e.c.sincronizarMuni360SupabaseOriginalUGI().verified,1);assert.equal(e.saved.Asistencia.length,5001);});
test('CargaPadron refresh runs without projection jobs and certifies unchanged reads',()=>{const e=institutional();let begins=0,finishes=0;e.c.UrlFetchApp.fetch=(url,opt)=>{const target=url.split('/').at(-1),p=JSON.parse(opt.payload);let result;if(target==='mc_reset_worker')result={pending:false};else if(target==='mc_worker_jobs')result=[];else if(target==='mc_worker_targets')result=[{activity:'Test',sheet_id:'TEST_NEW_SHEET_ID_123456789'}];else if(target==='mc_worker_padron_batch'&&p.p_action==='begin')result={ok:true,unchanged:++begins>1};else if(target==='mc_worker_padron_batch'&&p.p_action==='finish'){finishes++;result={ok:true,rows:0};}else throw Error('Unexpected RPC '+target);return {getResponseCode:()=>200,getContentText:()=>JSON.stringify(result)};};assert.equal(e.c.sincronizarMuni360SupabaseOriginalUGI().verified,0);assert.equal(begins,1);assert.equal(finishes,1);e.c.sincronizarMuni360SupabaseOriginalUGI();assert.equal(begins,2);assert.equal(finishes,1);});

test('horizontal refresh clears removed dates and season reset retains an explicitly empty group tab',()=>{
 const e=institutional(),title='Asist · Mini · A';
 e.job.state.asistencia=['2026-11-22','2026-11-23','2026-11-24'].map(fecha=>({fecha,categoria:'Mini',equipo:'A',jugador:'=Ficticio',jugadorId:'p1',estado:'P'}));
 const tabs=Object.keys(e.c.tablasSupabaseUGI(e.job)).map(title=>({properties:{title,sheetId:title,gridProperties:{rowCount:1000,columnCount:8}}}));
 e.c.Sheets.Spreadsheets.get=()=>({sheets:tabs});
 e.c.sincronizarMuni360SupabaseOriginalUGI();assert.equal(e.saved[title][0][3],'24/11/2026');
 e.job.state.asistencia=e.job.state.asistencia.slice(-1);e.c.sincronizarMuni360SupabaseOriginalUGI();
 assert.equal(e.saved[title][0][1],'24/11/2026');assert.ok(e.saved[title][0].slice(2).every(x=>x===''));
 e.job.state.asistencia=[];e.job.state.padron=[];e.c.sincronizarMuni360SupabaseOriginalUGI();
 assert.equal(e.saved[title][1][0],'Sin registros de esta temporada');assert.equal(e.saved[title].length,2);assert.ok(e.saved[title][0].slice(1).every(x=>x===''));
});
test('reorganized Sheets put Resumen and Cuestionarios first, summarize surveys and add missing tabs on existing books',()=>{
 const e=institutional();
 e.job.state.padron=[{id:'p1',categoria:'U13',equipo:'A',jugador:'Ana Prueba'}];
 e.job.state.asistencia=[
  {fecha:'2026-11-10',categoria:'U13',equipo:'A',jugador:'Ana Prueba',jugadorId:'p1',estado:'A | Sem:R',clima:'',puntosCiudad:''},
  {fecha:'2026-11-18',categoria:'U13',equipo:'A',jugador:'Ana Prueba',jugadorId:'p1',estado:'P | Sem:V',clima:'Vapor',puntosCiudad:5}
 ];
 e.job.state.evaluaciones=[{fecha:'2026-11-18',categoria:'U13',equipo:'A',jugador:'Ana Prueba',jugadorId:'p1',notas:{Pase:8,Actitud:9}}];
 e.job.surveys=[{
  id:'s1',title:'Clima U13',status:'active',categoria:'U13',equipo:'A',responseCount:2,
  questions:[
   {id:'q1',type:'scale',label:'Ambiente'},
   {id:'q2',type:'single',label:'Horario',options:['Bien','Tarde']},
   {id:'q3',type:'text',label:'Comentario'}
  ],
  responses:[{q1:4,q2:'Bien',q3:'Muy buen grupo'},{q1:2,q2:'Tarde',q3:'Horarios justos'}]
 }];
 const tables=e.c.tablasSupabaseUGI(e.job);
 assert.deepEqual(Object.keys(tables).slice(0,5),['Resumen','Cuestionarios','Padron','Asistencia','Evaluaciones']);
 assert.ok(tables.Resumen.some(r=>r[0]==='U13'&&r[1]==='A'&&r[6]==='50%'));
 assert.ok(tables.Cuestionarios.some(r=>r[0]==='Clima U13'&&String(r[7]).includes('3 / 5 ★')));
 assert.ok(tables.Cuestionarios.some(r=>r[0]==='Clima U13'&&String(r[8]).includes('Muy buen grupo')));
 assert.equal(tables.Padron[1][6],'50%');
 assert.equal(tables.Asistencia[1][0],'2026-11-18');
 assert.equal(tables.Asistencia[1][8],'Presente');
 assert.equal(tables.Asistencia[1][9],'🟢 Verde');
 assert.equal(tables.Evaluaciones[1][6],8.5);
 // Simulate an older spreadsheet missing Resumen & Cuestionarios tabs
 const legacyTitles=Object.keys(tables).filter(t=>t!=='Resumen'&&t!=='Cuestionarios');
 const sheetList=legacyTitles.map(title=>({properties:{title,sheetId:title,gridProperties:{rowCount:1000,columnCount:14}}}));
 const oldBatchUpdate=e.c.Sheets.Spreadsheets.batchUpdate;
 e.c.Sheets.Spreadsheets.get=()=>({sheets:sheetList});
 e.c.Sheets.Spreadsheets.batchUpdate=body=>{
  for(const req of body.requests.filter(r=>r.addSheet)){
   const p=req.addSheet.properties;
   sheetList.push({properties:{title:p.title,sheetId:p.title,gridProperties:p.gridProperties}});
  }
  return oldBatchUpdate(body);
 };
 assert.equal(e.c.sincronizarMuni360SupabaseOriginalUGI().verified,1);
 assert.ok(sheetList.some(s=>s.properties.title==='Resumen'));
 assert.ok(sheetList.some(s=>s.properties.title==='Cuestionarios'));
 assert.equal(e.saved.Cuestionarios.length,4);
});

test('un borrado pendiente permite leer y proyectar las actividades independientes',()=>{
 const e=institutional(), refreshed=[];
 e.c.actualizarStagingPadronUGI=t=>refreshed.push(t.activity);
 const old=e.c.UrlFetchApp.fetch;
 e.c.UrlFetchApp.fetch=(url,opt)=>{
  const result=url.endsWith('mc_worker_targets')?[{activity:'Reservada'},{activity:e.job.activity}]:
   url.endsWith('mc_reset_worker')?{pending:true,id:'job',targets:[{activity:'Reservada'}]}:null;
  return result?{getResponseCode:()=>200,getContentText:()=>JSON.stringify(result)}:old(url,opt);
 };
 assert.equal(e.c.sincronizarMuni360SupabaseOriginalUGI().verified,1);
 assert.deepEqual(refreshed,[e.job.activity]);
});

test('ordena el padrón y los grupos activos antes de las demás vistas sin renombrar el padrón viejo',()=>{
 const {c}=setup(),asist='Asist · U13',archivada='Asist · U12';
 for(const padron of ['Padron','Padrón']){
  const titles=['Cuestionarios',archivada,'CargaPadron',asist,padron,'Resumen','Pestaña propia'];
  const metadata=titles.map((title,index)=>({title,index,sheetId:index}));
  const tables={[asist]:[['Jugador'],['Persona ficticia']],[archivada]:[['Jugador'],['Sin registros de esta temporada']]};
  const order=[...titles];
  for(const request of c.estilosYOrdenSheetsUGI('ficticia',metadata,tables)){
   const update=request.updateSheetProperties;
   if(update?.fields==='index'){
    const [title]=order.splice(order.indexOf(titles[update.properties.sheetId]),1);
    order.splice(update.properties.index,0,title);
   }
  }
  assert.deepEqual(order,['Resumen','CargaPadron',padron,asist,'Cuestionarios',archivada,'Pestaña propia']);
 }
});

function lifecycle(){
 const e=institutional(),failures=[],created=[];
 const old=e.c.UrlFetchApp.fetch;let jobs=[e.job];
 e.c.UrlFetchApp.fetch=(url,opt)=>{
  const name=url.split('/').at(-1),p=JSON.parse(opt.payload);
  if(name==='mc_worker_jobs')return {getResponseCode:()=>200,getContentText:()=>JSON.stringify(jobs)};
  if(name==='mc_worker_projection_failure'){failures.push(p);return {getResponseCode:()=>200,getContentText:()=>'{"ok":true}'};}
  return old(url,opt);
 };
 e.c.actualizarStagingPadronUGI=()=>{};
 e.c.prepararCargaPadronUGI=()=>false;
 e.c.Session={getEffectiveUser:()=>({getEmail:()=>'owner@example.invalid'})};
 e.c.Sheets.Spreadsheets.create=body=>{created.push(body.properties.title);return {spreadsheetId:'CREATED_SHEET_ID_1234567890'};};
 return Object.assign(e,{failures,created,setJobs:v=>jobs=v});
}
test('una planilla caída no frena a las demás: se registra el fallo y el resto se confirma',()=>{
 const e=lifecycle(),bad={...structuredClone(e.job),activity:'Actividad caída',sheet_id:'CAIDA_SHEET_ID_1234567890ABC'};
 e.setJobs([bad,e.job]);
 assert.throws(()=>e.c.sincronizarMuni360SupabaseOriginalUGI(),/No se actualizaron 1 planilla.*Destino rechazado/);
 assert.equal(e.acks,1,'la segunda planilla se confirmó después de la que falló');
 assert.equal(e.failures.length,1);assert.equal(e.failures[0].p_activity,'Actividad caída');
 assert.doesNotMatch(e.failures[0].p_error,/CAIDA_SHEET_ID/);
});
test('si Drive creó el archivo pero se perdió la respuesta, se adopta en vez de crear otro',()=>{
 const e=lifecycle(),owner={getEmail:()=>'owner@example.invalid'},title='Muni360 Oficial · '+e.job.activity;
 e.setJobs([{...e.job,sheet_id:null}]);
 const file=(id,extra={})=>({getId:()=>id,isTrashed:()=>false,getMimeType:()=>'application/vnd.google-apps.spreadsheet',getOwner:()=>owner,...extra});
 let found=[];
 e.c.DriveApp={getFilesByName:name=>{assert.equal(name,title);const list=[...found];return {hasNext:()=>list.length>0,next:()=>list.shift()};}};
 // Un solo archivo propio sin marcar (creación interrumpida): se adopta, no se crea otro.
 found=[file('ADOPTED_SHEET_ID_12345678901')];
 const wrote=[];
 e.c.Sheets.Spreadsheets.Values.get=(sheet,range)=>range.includes('ControlMuni360')?{values:[['MUNI360_SUPABASE_MIGRATION_V1'],[e.job.activity]]}:{values:[]};
 e.c.Sheets.Spreadsheets.Values.update=(body,sheet,range)=>wrote.push(range);
 assert.equal(e.c.sincronizarMuni360SupabaseOriginalUGI().verified,1);
 assert.deepEqual(e.created,[]);
 assert.equal(e.c.PropertiesService.getScriptProperties().getProperty('MC_DESTINO_'+Buffer.from(e.job.activity).toString('base64url')),'ADOPTED_SHEET_ID_12345678901');
 // Dos candidatos: no se crea un tercero ni se elige uno al azar.
 found=[file('DUP_ONE_SHEET_ID_123456789012'),file('DUP_TWO_SHEET_ID_123456789012')];
 e.c.PropertiesService.getScriptProperties().setProperty('MC_DESTINO_'+Buffer.from(e.job.activity).toString('base64url'),'');
 assert.throws(()=>e.c.sincronizarMuni360SupabaseOriginalUGI(),/varias planillas/);
 assert.deepEqual(e.created,[]);
 // Archivos en la papelera, ajenos o de otra actividad no cuentan; sin candidatos se crea uno solo.
 found=[file('TRASHED_SHEET_ID_123456789012',{isTrashed:()=>true}),file('FOREIGN_SHEET_ID_123456789012',{getOwner:()=>({getEmail:()=>'otra@example.invalid'})})];
 e.c.sincronizarMuni360SupabaseOriginalUGI();
 assert.deepEqual(e.created,[title]);
});
test('un destino propio sin marca se completa y uno registrado en el servidor con otra marca se rechaza',()=>{
 const e=lifecycle(),prop='MC_DESTINO_'+Buffer.from(e.job.activity).toString('base64url');
 let marker=[];const wrote=[];
 e.c.Sheets.Spreadsheets.Values.get=(sheet,range)=>range.includes('ControlMuni360')?{values:marker}:{values:[]};
 e.c.Sheets.Spreadsheets.Values.update=(body,sheet,range)=>{wrote.push(range);if(range.includes('ControlMuni360'))marker=body.values;};
 e.setJobs([{...e.job,sheet_id:null}]);
 e.c.DriveApp={getFileById:()=>({isTrashed:()=>false})};
 e.c.PropertiesService.getScriptProperties().setProperty(prop,'OWN_SHEET_ID_1234567890123');
 assert.equal(e.c.sincronizarMuni360SupabaseOriginalUGI().verified,1);
 assert.ok(wrote.includes("'ControlMuni360'!A1:A2"));
 // Con destino registrado en el servidor nunca se reescribe la marca: se rechaza.
 marker=[];wrote.length=0;e.setJobs([e.job]);
 assert.throws(()=>e.c.sincronizarMuni360SupabaseOriginalUGI(),/Destino rechazado/);
 assert.ok(!wrote.includes("'ControlMuni360'!A1:A2"));
});
test('la propiedad local sigue al destino del servidor y una planilla en la papelera no se reutiliza',()=>{
 const e=lifecycle(),prop='MC_DESTINO_'+Buffer.from(e.job.activity).toString('base64url'),props=e.c.PropertiesService.getScriptProperties();
 // Con destino registrado, una propiedad vieja se reemplaza por el del servidor.
 props.setProperty(prop,'OLD_SHEET_ID_12345678901234');
 assert.equal(e.c.sincronizarMuni360SupabaseOriginalUGI().verified,1);
 assert.equal(props.getProperty(prop),e.job.sheet_id);
 // Sin destino registrado, una propiedad que apunta a un archivo en la papelera se descarta: se crea uno nuevo con el título vigente.
 const leidas=[];
 e.c.Sheets.Spreadsheets.Values.get=(sheet,range)=>{leidas.push(sheet);return {values:range.includes('ControlMuni360')?[['MUNI360_SUPABASE_MIGRATION_V1'],[e.job.activity]]:[]};};
 e.c.DriveApp={getFileById:id=>({isTrashed:()=>id==='OLD_TRASHED_ID_1234567890123'}),getFilesByName:()=>({hasNext:()=>false})};
 e.c.Sheets.Spreadsheets.Values.update=()=>{};
 e.setJobs([{...e.job,sheet_id:null}]);props.setProperty(prop,'OLD_TRASHED_ID_1234567890123');
 assert.equal(e.c.sincronizarMuni360SupabaseOriginalUGI().verified,1);
 assert.deepEqual(e.created,['Muni360 Oficial · '+e.job.activity]);
 assert.equal(props.getProperty(prop),'CREATED_SHEET_ID_1234567890');
 assert.ok(!leidas.includes('OLD_TRASHED_ID_1234567890123'));
});
test('un grupo nuevo o renombrado queda entre los grupos activos, detrás de Resumen, CargaPadron y Padrón',()=>{
 const {c}=setup();
 function reorder(titles,tables){
  const meta=titles.map((title,index)=>({title,index,sheetId:title}));
  const order=[...titles];
  for(const r of c.estilosYOrdenSheetsUGI('ficticia',meta,tables)){
   const u=r.updateSheetProperties;
   if(u?.fields==='index'){const [t]=order.splice(order.indexOf(u.properties.sheetId),1);order.splice(u.properties.index,0,t);}
  }
  return order;
 }
 const activa=[['Jugador'],['Persona ficticia']];
 // Libro existente con la pestaña histórica Padron, un grupo y una pestaña propia.
 const base=['Resumen','CargaPadron','Padron','Asist · U13 · A','Cuestionarios','Pestaña propia','ControlMuni360'];
 // Alta: la pestaña del grupo nuevo se agregó al final y debe subir junto a las demás.
 const alta=reorder([...base,'Asist · U13 · B'],{'Asist · U13 · A':activa,'Asist · U13 · B':activa});
 assert.deepEqual(alta.slice(0,5),['Resumen','CargaPadron','Padron','Asist · U13 · A','Asist · U13 · B']);
 assert.equal(alta.at(-1),'ControlMuni360');assert.ok(alta.includes('Pestaña propia'));
 // Renombre: la pestaña conserva su identidad y su lugar con el nombre nuevo.
 const renombrada=reorder(['Resumen','CargaPadron','Padron','Asist · U13 · Roja','Asist · U13 · B','Cuestionarios','ControlMuni360'],{'Asist · U13 · Roja':activa,'Asist · U13 · B':activa});
 assert.deepEqual(renombrada.slice(0,5),['Resumen','CargaPadron','Padron','Asist · U13 · Roja','Asist · U13 · B']);
 // Un grupo archivado sin registros sale de los activos y queda con el resto.
 const archivada=reorder(base.concat('Asist · U12 · A'),{'Asist · U13 · A':activa,'Asist · U12 · A':[['Jugador'],['Sin registros de esta temporada']]});
 assert.ok(archivada.indexOf('Asist · U12 · A')>archivada.indexOf('Cuestionarios'));
 assert.equal(archivada[3],'Asist · U13 · A');
});
