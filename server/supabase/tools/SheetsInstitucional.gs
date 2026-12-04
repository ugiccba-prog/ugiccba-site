// Add to the separate authorized Supabase bridge project. Never embed a key.
function fechaHoraSupabaseUGI(value){return Utilities.formatDate(new Date(value),'America/Argentina/Buenos_Aires','dd/MM/yyyy HH:mm:ss');}
// Nombre del equipo/grupo con que se tomó el registro (antes de un renombre) o el vigente.
function nombreRegistroUGI(r){var n=r&&r.nombreRegistro;return n&&n.categoria?n.categoria+' · '+(n.equipo||'General'):String(r.categoria||'')+' · '+String(r.equipo||'General');}
function tablasSupabaseUGI(job){
 var s=job.state||{},name=job.activity,hs=job.archives||[],surveys=Array.isArray(job.surveys)?job.surveys:[],p={};
 var padron=(Array.isArray(s.padron)?s.padron:[]).filter(function(p){return p.activo!==false;}),asistencia=Array.isArray(s.asistencia)?s.asistencia:[],evaluaciones=Array.isArray(s.evaluaciones)?s.evaluaciones:[],gestos=Array.isArray(s.gestos)?s.gestos:[],fichas=s.fichas||{},audit=Array.isArray(job.audit)?job.audit:[];
 var round2=function(n){return Math.round(n*100)/100;};
 var round1=function(n){return Math.round(n*10)/10;};
 var pctTxt=function(pres,reg){return reg?(round1(pres*100/reg)+'%'):'Sin datos';};
 var semTxt=function(v,a,r){var obs=v+a+r;return obs?(round2((v*3+a*2+r)/obs)+' / 3 (🟢'+v+' 🟡'+a+' 🔴'+r+')'):'Sin datos';};
 var playerStats={},groupStats={};
 function ensureGroup(cat,eq){
  var c=String(cat||'Sin categoría').trim()||'Sin categoría',e=String(eq||'General').trim()||'General',k=c+'||'+e;
  if(!groupStats[k])groupStats[k]={cat:c,eq:e,dep:0,reg:0,pres:0,aus:0,v:0,a:0,r:0,evalSum:0,evalCnt:0};
  return groupStats[k];
 }
 function ensurePlayer(id,cat,eq,jug){
  var k=String(id||'')||([cat,eq,jug].join('|'));
  if(!playerStats[k])playerStats[k]={reg:0,pres:0,v:0,a:0,r:0,evalSum:0,evalCnt:0};
  return playerStats[k];
 }
 var totalReg=0,totalPres=0,totalAus=0,totalV=0,totalA=0,totalR=0,totalEvalSum=0,totalEvalCnt=0;
 padron.forEach(function(r){ensureGroup(r.categoria,r.equipo).dep++;});
 asistencia.forEach(function(r){
  var est=String(r.estado||''),code=est.charAt(0),g=ensureGroup(r.categoria,r.equipo),ps=ensurePlayer(r.jugadorId,r.categoria,r.equipo,r.jugador);
  if(code==='P'||code==='T'||code==='A'){
   g.reg++;ps.reg++;totalReg++;
   if(code==='A'){g.aus++;totalAus++;}else{g.pres++;ps.pres++;totalPres++;}
  }
  if(est.indexOf('Sem:V')>=0){g.v++;ps.v++;totalV++;}
  else if(est.indexOf('Sem:A')>=0){g.a++;ps.a++;totalA++;}
  else if(est.indexOf('Sem:R')>=0){g.r++;ps.r++;totalR++;}
 });
 evaluaciones.forEach(function(r){
  var g=ensureGroup(r.categoria,r.equipo),ps=ensurePlayer(r.jugadorId,r.categoria,r.equipo,r.jugador);
  Object.values(r.notas||{}).forEach(function(n){
   if(typeof n==='number'&&isFinite(n)){g.evalSum+=n;g.evalCnt++;ps.evalSum+=n;ps.evalCnt++;totalEvalSum+=n;totalEvalCnt++;}
  });
 });
 var totalSurveyResp=surveys.reduce(function(acc,sv){return acc+Number(sv.responseCount||(Array.isArray(sv.responses)?sv.responses.length:0));},0);
 var pad10=function(arr){return Array.from({length:10},function(_,i){return arr[i]===undefined?'':arr[i];});};
 var resumenRows=[
  ['Indicador / Categoría','Valor / Equipo','Deportistas','Registros','Presentes','Ausentes','% Asistencia','Semáforo (🟢/🟡/🔴)','Prom. Evaluación','Cuestionarios'],
  pad10(['Actividad',name]),
  pad10(['Resumen general de la actividad','Todos los grupos',padron.length,totalReg,totalPres,totalAus,pctTxt(totalPres,totalReg),semTxt(totalV,totalA,totalR),totalEvalCnt?round2(totalEvalSum/totalEvalCnt):'Sin datos',surveys.length+' ('+totalSurveyResp+' resp.)']),
  pad10(['Evaluaciones registradas',evaluaciones.length+' planilla(s)']),
  pad10(['Cuestionarios anónimos',surveys.length+' activo(s)/cerrado(s) · '+totalSurveyResp+' respuesta(s)']),
  pad10(['Desglose por categoría y equipo']),
  ['Categoría','Equipo / Tira','Deportistas','Registros','Presentes','Ausentes','% Asistencia','Semáforo (🟢/🟡/🔴)','Prom. Evaluación','Cuestionarios']
 ];
 Object.keys(groupStats).sort(function(k1,k2){
  var g1=groupStats[k1],g2=groupStats[k2];
  return g1.cat.localeCompare(g2.cat,'es',{numeric:true})||g1.eq.localeCompare(g2.eq,'es',{numeric:true});
 }).forEach(function(k){
  var g=groupStats[k];
  var matched=surveys.filter(function(sv){
   var sc=String(sv.categoria||'').trim().toLowerCase(),se=String(sv.equipo||'').trim().toLowerCase();
   return (!sc||sc===g.cat.toLowerCase())&&(!se||se===g.eq.toLowerCase());
  });
  var mResp=matched.reduce(function(acc,sv){return acc+Number(sv.responseCount||(Array.isArray(sv.responses)?sv.responses.length:0));},0);
  resumenRows.push([g.cat,g.eq,g.dep,g.reg,g.pres,g.aus,pctTxt(g.pres,g.reg),semTxt(g.v,g.a,g.r),g.evalCnt?round2(g.evalSum/g.evalCnt):'Sin datos',matched.length?(matched.length+' ('+mResp+' resp.)'):'-']);
 });
 p.Resumen=resumenRows;

 var svStatusMap={active:'Activo',closed:'Cerrado',draft:'Borrador'};
 var svTypeMap={scale:'Escala 1–5',single:'Opción única',multi:'Opción múltiple',text:'Texto breve'};
 var cuestRows=[['Cuestionario','Estado','Categoría','Equipo','Respuestas','Pregunta','Tipo','Promedio / Resultado','Comentarios anónimos']];
 surveys.forEach(function(sv){
  var resps=Array.isArray(sv.responses)?sv.responses:[],respCount=Number(sv.responseCount!=null?sv.responseCount:resps.length);
  var qs=Array.isArray(sv.questions)?sv.questions:[];
  var cat=sv.categoria||'Toda la actividad',eq=sv.equipo||'Todos',st=svStatusMap[sv.status]||sv.status||'';
  if(!qs.length){cuestRows.push([sv.title||'',st,cat,eq,respCount,'Sin preguntas','','','']);return;}
  qs.forEach(function(q){
   var resultado='Sin respuestas aún',comentarios='';
   if(q.type==='scale'){
    var sum=0,cnt=0,dist={1:0,2:0,3:0,4:0,5:0};
    resps.forEach(function(r){var n=Number(r&&r[q.id]);if(n>=1&&n<=5&&Math.floor(n)===n){dist[n]++;sum+=n;cnt++;}});
    if(cnt)resultado=round2(sum/cnt)+' / 5 ★ ('+[1,2,3,4,5].map(function(k){return k+'★:'+dist[k];}).join(' · ')+')';
   }else if(q.type==='single'||q.type==='multi'){
    var counts={};(q.options||[]).forEach(function(o){counts[o]=0;});
    resps.forEach(function(r){
     var val=r&&r[q.id],picked=q.type==='multi'?(Array.isArray(val)?val:[]):(typeof val==='string'&&val?[val]:[]);
     picked.forEach(function(x){if(Object.prototype.hasOwnProperty.call(counts,x))counts[x]++;});
    });
    var pairs=Object.keys(counts).sort(function(a,b){return counts[b]-counts[a];}).map(function(o){return o+': '+counts[o];});
    if(resps.length)resultado=pairs.join(' · ');
   }else{
    var texts=[];resps.forEach(function(r){var t=typeof (r&&r[q.id])==='string'?r[q.id].trim():'';if(t)texts.push(t);});
    resultado=texts.length?texts.length+' comentario(s)':'Sin comentarios';
    comentarios=texts.slice(0,5).join(' | ');
   }
   cuestRows.push([sv.title||'',st,cat,eq,respCount,q.label||'',svTypeMap[q.type]||q.type||'',resultado,comentarios]);
  });
 });
 if(cuestRows.length===1){
  cuestRows.push(['Todavía no hay cuestionarios para esta actividad','-','Toda la actividad','Todos',0,'Creá uno desde Muni360 → Cuestionarios','-','Los resultados y textos anónimos aparecerán acá','']);
 }
 p.Cuestionarios=cuestRows;

 p.Padron=[['Deporte','Categoría','Equipo','Jugador','DNI (privado)','ID deportista','% Asistencia','Presentes / Reg.','Semáforo','Prom. Evaluación','Apoyo DUA']].concat(padron.map(function(r){
  var ps=playerStats[r.id]||ensurePlayer(r.id,r.categoria,r.equipo,r.jugador),hasDua=Boolean(fichas[r.id]&&fichas[r.id].dua&&(fichas[r.id].dua.comunicacion||fichas[r.id].dua.desborda||fichas[r.id].dua.regula));
  return [name,r.categoria,r.equipo,r.jugador,'',r.id,pctTxt(ps.pres,ps.reg),ps.pres+' / '+ps.reg,(ps.v+ps.a+ps.r)?('🟢'+ps.v+' 🟡'+ps.a+' 🔴'+ps.r):'Sin obs.',ps.evalCnt?round2(ps.evalSum/ps.evalCnt):'Sin datos',hasDua?'Sí':'No'];
 }));

 var asistSorted=asistencia.slice().sort(function(a,b){return String(b.fecha||'').localeCompare(String(a.fecha||''));});
 var codeLabel={P:'Presente',T:'Tarde',A:'Ausente'};
 var semLabel={V:'🟢 Verde',A:'🟡 Amarillo',R:'🔴 Rojo'};
 p.Asistencia=[['Fecha','Deporte','Categoría','Equipo','Jugador','Estado','Clima','Puntos Ciudad','Asistencia (lectura)','Semáforo (lectura)'].concat(name==='Colonia'?['Almuerzo (lectura)']:[],['Nombre al registrar'])].concat(asistSorted.map(function(r){
  var est=String(r.estado||''),code=est.charAt(0),mSem=est.match(/Sem:([VAR])/),conComedor=(code==='P'||code==='T')&&/(?:^|\|)\s*(?:🍴\s*)?(?:Comida|Comedor)\s*(?:\||$)/i.test(est);
  var row=[r.fecha,name,r.categoria,r.equipo,r.jugador,r.estado,r.clima||'',r.puntosCiudad??'',codeLabel[code]||'Sin registrar',mSem?(semLabel[mSem[1]]||'Sin observar'):'Sin observar'];
  if(name==='Colonia')row.push((code==='P'||code==='T')?(conComedor?'🍴 Comedor':'🍱 Vianda'):'-');
  row.push(nombreRegistroUGI(r));
  return row;
 }));

 var evalSorted=evaluaciones.slice().sort(function(a,b){return String(b.fecha||'').localeCompare(String(a.fecha||''));});
 p.Evaluaciones=[['Fecha','Deporte','Categoría','Equipo','Jugador','Notas','Promedio','Nombre al registrar']].concat(evalSorted.map(function(r){
  var vals=Object.values(r.notas||{}).filter(function(n){return typeof n==='number'&&isFinite(n);});
  var avg=vals.length?round2(vals.reduce(function(a,b){return a+b;},0)/vals.length):'';
  return [r.fecha,name,r.categoria,r.equipo,r.jugador,Object.entries(r.notas||{}).map(function(x){return x[0]+': '+x[1];}).join(' | '),avg,nombreRegistroUGI(r)];
 }));

 p.ApoyosDUA=[['ID','Categoría','Equipo','Jugador','Comunicación','Evitar','Apoyos']].concat(padron.filter(function(r){return fichas[r.id]?.dua;}).map(function(r){var f=fichas[r.id].dua;return [r.id,r.categoria||'',r.equipo||'',r.jugador,f.comunicacion||'',f.desborda||'',f.regula||''];}));
 p.Gestos=[['Variable']].concat(gestos.map(function(g){return [g];}));
 p.Cambios=[['Fecha y hora (Argentina)','Autor','Tipo','Categoría','Equipo','Jugador','ID']].concat(audit.slice().reverse().map(function(e){return [fechaHoraSupabaseUGI(e.fecha),e.autor,e.tipo,e.categoria,e.equipo,e.jugador,e.id];}));
 p.HistorialAsistencia=[['Temporada','Fecha','Categoría','Equipo','Jugador','Estado','Nombre al registrar']].concat(hs.flatMap(function(h){return h.state.asistencia.map(function(r){return [h.id,r.fecha,r.categoria,r.equipo,r.jugador,r.estado,nombreRegistroUGI(r)];});}));
 p.HistorialEvaluaciones=[['Temporada','Fecha','Categoría','Equipo','Jugador','Notas JSON','Nombre al registrar']].concat(hs.flatMap(function(h){return h.state.evaluaciones.map(function(r){return [h.id,r.fecha,r.categoria,r.equipo,r.jugador,JSON.stringify(r.notas),nombreRegistroUGI(r)];});}));
 p.HistorialPadron=[['Temporada','Categoría','Equipo','Jugador','ID']].concat(hs.flatMap(function(h){return h.state.padron.map(function(r){return [h.id,r.categoria,r.equipo,r.jugador,r.id];});}));
 p.EstadoSync=[['Campo','Valor'],['Actividad',name],['Versión',job.version],['Cuestionarios activos',surveys.filter(function(sv){return sv.status==='active';}).length],['Respuestas anónimas',totalSurveyResp],['Actualizado (Argentina)',fechaHoraSupabaseUGI(new Date())],['Uso','Las primeras pestañas resumen el deporte y cuestionarios. Para cargar altas desde Sheets usá CargaPadron.']];
 var matrices=tablasAsistenciaHorizontalUGI(s,name),grupos=Object.keys(matrices);
 p.AsistenciaPorGrupo=[['Asistencia por grupo','Formato'],['Organización','Una pestaña por grupo y tira/subgrupo'],['Lectura','Nombres en filas; fechas en columnas'],['Marcas','P = Presente · T = Tarde · A = Ausente · vacío = Sin registrar'+(name==='Colonia'?' · 🍴 = Comedor · P/T sin 🍴 = Vianda':'')],['Grupos disponibles',grupos.length]].concat(grupos.length?grupos.map(function(t){return [t,'Asistencia día por día'];}):[['Sin grupos cargados','Al cargar el padrón en Muni360 se crean las pestañas de cada grupo.']]);
 Object.assign(p,matrices);
 Object.defineProperty(p,'gruposAsist',{value:matrices.gruposAsist||{},enumerable:false});
 return p;
}
function estilosYOrdenSheetsUGI(sheet,meta,tables){
 var order=['Resumen','Cuestionarios','Padron','Asistencia','Evaluaciones','ApoyosDUA','CargaPadron','Gestos','Cambios','HistorialAsistencia','HistorialEvaluaciones','HistorialPadron','EstadoSync','ControlMuni360'];
 var widths={Resumen:[210,160,95,90,90,90,105,180,120,130],Cuestionarios:[210,85,120,100,90,260,115,240,300],Padron:[140,120,100,200,105,180,105,115,130,115,95],Asistencia:[100,140,115,100,190,170,85,105,130,125],Evaluaciones:[100,140,115,100,190,320,90],ApoyosDUA:[160,115,100,180,220,220,220],CargaPadron:[170,150,110,170,140,300],AsistenciaPorGrupo:[300,520],EstadoSync:[180,380]};
 var horizontal=Object.keys(tables).filter(function(t){return t.indexOf('Asist · ')===0;});
 var horizontalActive=horizontal.filter(function(t){return !(tables[t].length===2&&tables[t][1][0]==='Sin registros de esta temporada');});
 var horizontalRetired=horizontal.filter(function(t){return tables[t].length===2&&tables[t][1][0]==='Sin registros de esta temporada';});
 var padron=meta.some(function(t){return t.title==='Padrón';})?'Padrón':'Padron';
 var first=['Resumen','CargaPadron',padron].concat(horizontalActive);
 order=first.concat(['AsistenciaPorGrupo'],order.filter(function(t){return !['Resumen','CargaPadron','Padron','EstadoSync','ControlMuni360'].includes(t);}),horizontalRetired,['EstadoSync','ControlMuni360']);
 var reqs=[];
 // Sheets moves tabs relative to their position before each request. Move the managed prefix in reverse.
 var current=meta.slice().sort(function(a,b){return a.index-b.index;}).map(function(t){return t.title;});
 var prefix=first.filter(function(t){return current.includes(t);});
 if(prefix.some(function(t,i){return current[i]!==t;})){
  prefix.slice().reverse().forEach(function(title){
   var tab=meta.find(function(t){return t.title===title;});
   reqs.push({updateSheetProperties:{properties:{sheetId:tab.sheetId,index:0},fields:'index'}});
  });
 }
 order.forEach(function(title){
  var tab=meta.find(function(t){return t.title===title;});if(!tab)return;
  if(title==='ControlMuni360'&&!tab.hidden)reqs.push({updateSheetProperties:{properties:{sheetId:tab.sheetId,hidden:true},fields:'hidden'}});
  var cols=tables[title]?Math.max.apply(null,tables[title].map(function(r){return r.length;})):(title==='CargaPadron'?7:0);
  if(cols>0){
   reqs.push({repeatCell:{range:{sheetId:tab.sheetId,startRowIndex:0,endRowIndex:1,startColumnIndex:0,endColumnIndex:cols},cell:{userEnteredFormat:{backgroundColor:{red:0.043,green:0.145,blue:0.271},textFormat:{foregroundColor:{red:1,green:1,blue:1},bold:true}}},fields:'userEnteredFormat(backgroundColor,textFormat)'}});
   if(title==='Resumen'){
    reqs.push({repeatCell:{range:{sheetId:tab.sheetId,startRowIndex:6,endRowIndex:7,startColumnIndex:0,endColumnIndex:cols},cell:{userEnteredFormat:{backgroundColor:{red:0.878,green:0.949,blue:0.996},textFormat:{foregroundColor:{red:0.043,green:0.145,blue:0.271},bold:true}}},fields:'userEnteredFormat(backgroundColor,textFormat)'}});
   }
   var w=widths[title==='Padrón'?'Padron':title];
   if(title.indexOf('Asist · ')===0){
    reqs.push({updateSheetProperties:{properties:{sheetId:tab.sheetId,gridProperties:{frozenRowCount:1,frozenColumnCount:1}},fields:'gridProperties.frozenRowCount,gridProperties.frozenColumnCount'}});
    reqs.push({updateDimensionProperties:{range:{sheetId:tab.sheetId,dimension:'COLUMNS',startIndex:0,endIndex:1},properties:{pixelSize:240},fields:'pixelSize'}});
    if(cols>1)reqs.push({updateDimensionProperties:{range:{sheetId:tab.sheetId,dimension:'COLUMNS',startIndex:1,endIndex:cols},properties:{pixelSize:100},fields:'pixelSize'}});
    reqs.push({repeatCell:{range:{sheetId:tab.sheetId,startRowIndex:tables[title].length-(tables[title].length>=3&&tables[title][tables[title].length-1][0]==='Total vianda'&&tables[title][tables[title].length-2][0]==='Total comedor'?3:1),endRowIndex:tables[title].length,startColumnIndex:0,endColumnIndex:cols},cell:{userEnteredFormat:{backgroundColor:{red:0.878,green:0.949,blue:0.996},textFormat:{bold:true}}},fields:'userEnteredFormat(backgroundColor,textFormat)'}});
   }
   if(w){w.slice(0,cols).forEach(function(px,idx){reqs.push({updateDimensionProperties:{range:{sheetId:tab.sheetId,dimension:'COLUMNS',startIndex:idx,endIndex:idx+1},properties:{pixelSize:px},fields:'pixelSize'}});});}
  }
 });
 return reqs;
}
function sincronizarMuni360SupabaseOriginalUGI(opciones){
 var lock=LockService.getScriptLock();if(!lock.tryLock(1000))return {busy:true};
 try{
  var props=PropertiesService.getScriptProperties(),key='sb_publishable_TbXCJ2YSkmPcNDjio7kgAg_Kzzz1lSs',secret=props.getProperty('UGI_SUPABASE_MAINTENANCE_KEY')||props.getProperty('UGI_SUPABASE_IMPORT_KEY'),url='https://kaalffshnrkxviqaymhv.supabase.co';
  if(!secret)throw Error('Falta la credencial privada institucional.');
  function rpc(name,args){var r=UrlFetchApp.fetch(url+'/rest/v1/rpc/'+name,{method:'post',contentType:'application/json',headers:{apikey:key},payload:JSON.stringify(Object.assign({},args,{p_secret:secret})),muteHttpExceptions:true});if(r.getResponseCode()!==200)throw Error('El puente no confirmó '+name+' (HTTP '+r.getResponseCode()+').');return JSON.parse(r.getContentText());}
  var startedAt=Date.now();
  // Process a queued owner reset under the same script lock as normal projections.
  var syncInputs=!(opciones&&opciones.soloPlantillas);
  var reset=syncInputs?rpc('mc_reset_worker',{p_action:'list'}):null;
  var reserved=new Set(reset&&reset.pending?reset.targets.map(function(t){return t.activity;}):[]);
  if(syncInputs)procesarBorradoPruebasUGI(rpc,props,reset);
  // Un retiro de planilla espera a que termine cualquier borrado de prueba.
  if(syncInputs&&!(reset&&reset.pending)){try{procesarRetirosUGI(rpc,props);}catch(retiroError){console.error('MUNI360_RETIRO: no se pudo procesar el retiro; se reintenta en la próxima pasada.');}}
  if(reset&&reset.pending)rpc('mc_worker_targets',{}).forEach(function(t){
   if(!reserved.has(t.activity))actualizarStagingPadronUGI(t,rpc,props);
  });
  var jobs=rpc('mc_worker_jobs',{p_limit:5}),verified=0,failed=[];
  jobs.forEach(function(job){
   // Cada planilla se procesa aparte: si una falla se registra y las demás siguen.
   try{
   var prop='MC_DESTINO_'+Utilities.base64EncodeWebSafe(job.activity),sheet=job.sheet_id||props.getProperty(prop),tables=tablasSupabaseUGI(job),marker='MUNI360_SUPABASE_MIGRATION_V1';
   var titulo='Muni360 Oficial · '+job.activity;
   // El servidor manda: la propiedad local sigue al destino registrado y nunca revive una planilla en la papelera.
   if(job.sheet_id){if(props.getProperty(prop)!==job.sheet_id)props.setProperty(prop,job.sheet_id);}
   else if(sheet&&DriveApp.getFileById(sheet).isTrashed()){props.deleteProperty(prop);sheet=null;}
   // Si Drive creó el archivo pero se perdió la respuesta, se adopta en vez de crear otro.
   if(!sheet){var huerfana=buscarPlanillaHuerfanaUGI(titulo,job.activity,marker);if(huerfana){sheet=huerfana;props.setProperty(prop,sheet);}}
   if(!sheet){
    var names=['Resumen','CargaPadron','Padrón'].concat(Object.keys(tables).filter(function(t){return t.indexOf('Asist · ')===0;}),Object.keys(tables).filter(function(t){return !['Resumen','Padron'].includes(t)&&t.indexOf('Asist · ')!==0;}),['ControlMuni360']);
    var book=Sheets.Spreadsheets.create({properties:{title:titulo},sheets:names.map(function(title,i){return {properties:{title:title,sheetId:i,gridProperties:{rowCount:1000,columnCount:14}}};})});sheet=book.spreadsheetId;props.setProperty(prop,sheet);
    Sheets.Spreadsheets.Values.update({values:[[marker],[job.activity]]},sheet,"'ControlMuni360'!A1:A2",{valueInputOption:'RAW'});
    prepararCargaPadronUGI(sheet,[],[]);
   }
   // Un destino propio sin marca (la creación se interrumpió antes de escribirla) se completa; uno ajeno se rechaza.
   if(!job.sheet_id&&props.getProperty(prop)===sheet&&!(Sheets.Spreadsheets.Values.get(sheet,"'ControlMuni360'!A1:A2").values||[]).length){
    Sheets.Spreadsheets.Values.update({values:[[marker],[job.activity]]},sheet,"'ControlMuni360'!A1:A2",{valueInputOption:'RAW'});
    prepararCargaPadronUGI(sheet,[],[]);
   }
   var check=Sheets.Spreadsheets.Values.get(sheet,"'ControlMuni360'!A1:A2").values||[];if(check[0]?.[0]!==marker||check[1]?.[0]!==job.activity)throw Error('Destino rechazado: no es una vista nueva de la migración.');
   // Las pestañas Asist · … siguen al grupo por ID: un renombre cambia el título en el lugar.
   pestanasAsistPorGrupoUGI(sheet,tables.gruposAsist);
   var meta=Sheets.Spreadsheets.get(sheet,{fields:'sheets.properties'}).sheets.map(function(x){return x.properties;});
   if(meta.some(function(t){return t.title==='Padrón';})&&!meta.some(function(t){return t.title==='Padron';})){tables['Padrón']=tables.Padron;delete tables.Padron;}
   meta.filter(function(t){return t.title.indexOf('Asist · ')===0&&!tables[t.title];}).forEach(function(t){tables[t.title]=[['Jugador'],['Sin registros de esta temporada']];});
   var missing=Object.keys(tables).filter(function(title){return !meta.some(function(t){return t.title===title;});});
   if(missing.length){
    Sheets.Spreadsheets.batchUpdate({requests:missing.map(function(title){
     var cols=Math.max(10,Math.max.apply(null,tables[title].map(function(r){return r.length;})));
     return {addSheet:{properties:{title:title,gridProperties:{rowCount:Math.max(100,tables[title].length+20),columnCount:cols}}}};
    })},sheet);
    meta=Sheets.Spreadsheets.get(sheet,{fields:'sheets.properties'}).sheets.map(function(x){return x.properties;});
    pestanasAsistPorGrupoUGI(sheet,tables.gruposAsist);
   }
   var requests=[];
   Object.keys(tables).forEach(function(title){var tab=meta.find(function(t){return t.title===title;}),rows=tables[title],cols=Math.max.apply(null,rows.map(function(r){return r.length;}));if(tab&&title.indexOf('Asist · ')===0)cols=Math.max(cols,tab.gridProperties.columnCount||0);if(!tab)throw Error('Se modificó la estructura del destino.');
    if(rows.length>tab.gridProperties.rowCount)requests.push({appendDimension:{sheetId:tab.sheetId,dimension:'ROWS',length:rows.length-tab.gridProperties.rowCount}});
    if(cols>(tab.gridProperties.columnCount||0))requests.push({appendDimension:{sheetId:tab.sheetId,dimension:'COLUMNS',length:cols-(tab.gridProperties.columnCount||0)}});
    requests.push({updateCells:{range:{sheetId:tab.sheetId,startRowIndex:0,endRowIndex:Math.max(rows.length,tab.gridProperties.rowCount),startColumnIndex:0,endColumnIndex:cols},rows:rows.map(function(row){return {values:Array.from({length:cols},function(_,j){var v=row[j];return {userEnteredValue:typeof v==='number'&&isFinite(v)?{numberValue:v}:{stringValue:String(v??'')}};})};}),fields:'userEnteredValue'}});
    requests.push({updateSheetProperties:{properties:{sheetId:tab.sheetId,gridProperties:{frozenRowCount:1}},fields:'gridProperties.frozenRowCount'}});
   });
   // Read current values once; write only changed rows in bounded batches.
   var baseline=Sheets.Spreadsheets.Values.batchGet(sheet,{ranges:Object.keys(tables).map(function(t){return "'"+t+"'";}),valueRenderOption:'UNFORMATTED_VALUE'}).valueRanges;
   var pieces=[];
   requests.forEach(function(request){
    if(!request.updateCells){pieces.push(request);return;}
    var u=request.updateCells,title=meta.find(function(t){return t.sheetId===u.range.sheetId;}).title,idx=Object.keys(tables).indexOf(title),oldRows=baseline[idx]?.values||[],want=u.rows,cols=u.range.endColumnIndex;
    function plain(row){return Array.from({length:cols},function(_,i){var v=row?.values?.[i]?.userEnteredValue;return String(v?(v.stringValue??v.numberValue??''):'');});}
    function oldPlain(row){return Array.from({length:cols},function(_,i){return String(row?.[i]??'');});}
    function changed(i){return JSON.stringify(plain(want[i]))!==JSON.stringify(oldPlain(oldRows[i]));}
    function piece(start,end,rows){pieces.push({updateCells:{range:{sheetId:u.range.sheetId,startRowIndex:start,endRowIndex:end,startColumnIndex:0,endColumnIndex:cols},rows:rows,fields:'userEnteredValue'}});}
    var length=Math.max(want.length,oldRows.length),i=0;
    while(i<length){if(!changed(i)){i++;continue;}var first=i;while(i<length&&changed(i))i++;var stop=i,at=first;
     while(at<Math.min(stop,want.length)){var chunk=[],size=0,start=at;while(at<Math.min(stop,want.length)){var n=JSON.stringify(want[at]).length+4;if(size+n>140000&&chunk.length)break;if(n>140000)throw Error('Una fila supera el límite de la vista.');chunk.push(want[at++]);size+=n;}piece(start,at,chunk);}
     if(stop>want.length)piece(Math.max(first,want.length),stop,[]);
    }
   });
   estilosYOrdenSheetsUGI(sheet,meta,tables).forEach(function(r){pieces.push(r);});
   var pack=[],size=0;
   function flush(){if(pack.length){Sheets.Spreadsheets.batchUpdate({requests:pack},sheet);pack=[];size=0;}}
   pieces.forEach(function(r){var n=JSON.stringify(r).length;if(size+n>145000)flush();pack.push(r);size+=n;});flush();
   var titles=Object.keys(tables),actual=Sheets.Spreadsheets.Values.batchGet(sheet,{ranges:titles.map(function(t){return "'"+t+"'";}),valueRenderOption:'UNFORMATTED_VALUE'}).valueRanges;
   titles.forEach(function(t,i){var expected=tables[t],cols=Math.max.apply(null,expected.map(function(r){return r.length;}));function canonical(rows){return JSON.stringify(rows.map(function(r){return Array.from({length:cols},function(_,j){return String(r[j]??'');});}));}if(canonical(expected)!==canonical(actual[i].values||[]))throw Error('Sheets no confirmó '+t+'; no se marca como sincronizado.');});
   if(!proyectarBajasCargaPadronUGI(job,sheet,!syncInputs||reserved.has(job.activity)))return;
   var ack=rpc('mc_worker_projection_ack',{p_activity:job.activity,p_version:job.version,p_sheet:sheet});if(ack.verified!==true||ack.version!==job.version)throw Error('Confirmación incompleta.');verified++;
   }catch(fallo){failed.push({activity:job.activity,message:registrarFalloProyeccionUGI(rpc,job,fallo)});}
  });
  // La proyección no altera la entrada del padrón.
  if(syncInputs&&!reset.pending)leerPadronesPorTurnoUGI(rpc('mc_worker_targets',{}),rpc,props,startedAt+240000);
  console.log('MUNI360_SUPABASE_SYNC '+JSON.stringify({verified:verified,failed:failed.length}));
  // Las demás planillas ya se procesaron; el disparador igual informa el fallo.
  if(failed.length)throw Error('No se actualizaron '+failed.length+' planilla(s) y las demás siguieron: '+failed[0].message);
  return {verified:verified};
 }finally{lock.releaseLock();}
}
// Lee los padrones hasta el límite de tiempo. Si no alcanza, la próxima pasada empieza por la
// primera actividad que quedó afuera, para que no sean siempre las mismas las que esperan.
function leerPadronesPorTurnoUGI(targets,rpc,props,limite){
 var turno=props.getProperty('UGI_PADRON_TURNO'),desde=0;
 targets.forEach(function(t,i){if(t.activity===turno)desde=i;});
 var orden=targets.slice(desde).concat(targets.slice(0,desde));
 for(var i=0;i<orden.length;i++){
  if(Date.now()>=limite){props.setProperty('UGI_PADRON_TURNO',orden[i].activity);return;}
  actualizarStagingPadronUGI(orden[i],rpc,props);
  if(orden[i].activity==='Colonia'&&Date.now()<limite){
   try{leerPlanesColoniaUGI(orden[i].sheet_id,rpc);}catch(e){console.error('No se pudo leer la planificación mensual de Colonia.');}
  }
 }
 if(turno)props.deleteProperty('UGI_PADRON_TURNO');
}
// Solo envía nombres y grupos de las pestañas de planificación. CargaPadron sigue siendo la entrada del padrón vigente.
function leerPlanesColoniaUGI(sheet,rpc){
 var tabs=Sheets.Spreadsheets.get(sheet,{fields:'sheets.properties(sheetId,title,gridProperties(rowCount))'}).sheets.map(function(t){return t.properties;});
 var planes=tabs.filter(function(t){return /^Colonia [0-9]{4}-(0[1-9]|1[0-2])$/.test(t.title);}).sort(function(a,b){return a.title.localeCompare(b.title);});
 if(planes.length>24)throw Error('Demasiados meses de planificación.');
 if(planes.length){
  var leidos=Sheets.Spreadsheets.Values.batchGet(sheet,{ranges:planes.map(function(t){return "'"+t.title+"'!A1:E"+Math.min(t.gridProperties.rowCount,1001);}),valueRenderOption:'UNFORMATTED_VALUE'}).valueRanges;
  planes=planes.map(function(t,i){
   var data=leidos[i].values||[];
   if(JSON.stringify(data[0])!==JSON.stringify(CARGA_PADRON_ENCABEZADO_UGI.slice(0,5)))throw Error('Encabezado inesperado en planificación.');
   return {mes:t.title.slice(8),gid:t.sheetId,filas:data.slice(1).filter(function(r){return r[0]||r[1];}).map(function(r){
    return [String((r[0]||'')+' '+(r[1]||'')).trim(),String(r[3]||''),String(r[4]||'General')];
   })};
  });
 }
 rpc('mc_worker_colonia_planes',{p_sheet:sheet,p_planes:planes});
}
// Anota el fallo de una planilla (sin datos personales ni identificadores de archivo) para que el estado lo muestre.
function registrarFalloProyeccionUGI(rpc,job,e){
 var message=String(e&&e.message||e||'Error sin detalle').replace(/[A-Za-z0-9_-]{25,}/g,'…').slice(0,160);
 try{rpc('mc_worker_projection_failure',{p_activity:job.activity,p_version:job.version,p_error:message});}catch(ignore){}
 console.error('MUNI360_PROYECCION: falló una planilla y las demás continúan. '+message);
 return message;
}
// Busca un archivo que este proyecto creó para la actividad y quedó sin registrar. Nunca crea otro si hay dudas.
function buscarPlanillaHuerfanaUGI(titulo,activity,marker){
 var owner=Session.getEffectiveUser().getEmail().toLowerCase(),files=DriveApp.getFilesByName(titulo),found=[];
 while(files.hasNext()){
  var f=files.next();
  if(f.isTrashed()||f.getMimeType()!=='application/vnd.google-apps.spreadsheet'||f.getOwner().getEmail().toLowerCase()!==owner)continue;
  var control;
  try{control=Sheets.Spreadsheets.Values.get(f.getId(),"'ControlMuni360'!A1:A2").values||[];}catch(sinControl){continue;}
  if(!control.length||(control[0]&&control[0][0]===marker&&control[1]&&control[1][0]===activity))found.push(f.getId());
 }
 if(found.length>1)throw Error('Hay varias planillas con el nombre de '+activity+' en Drive. Revisalas antes de crear otra.');
 return found[0]||null;
}
// Retiro seguro: suspende la sincronización de una planilla sin borrar ni modificar el archivo ni sus permisos.
// Antes de confirmar lee CargaPadron y Equipos, verifica que no haya cargas sin leer, guarda un respaldo privado
// verificado y vuelve a leer para descartar ediciones simultáneas. Cualquier duda deja la planilla sincronizando.
function procesarRetirosUGI(rpc,props){
 var job=rpc('mc_retire_worker',{p_action:'list'});
 if(!job.pending)return false;
 function cerrar(error,final){
  var message=String(error&&error.message||error||'Error sin detalle').replace(/[A-Za-z0-9_-]{25,}/g,'…').slice(0,160);
  try{rpc('mc_retire_worker',{p_action:'fail',p_job:job.id,p_report:{error:message,final:Boolean(final)}});}catch(ignore){}
  console.error('MUNI360_RETIRO: no se retiró la planilla de una actividad. '+message);
  return true;
 }
 try{
  var owner=Session.getEffectiveUser().getEmail().toLowerCase(),folderId=props.getProperty('UGI_SUPABASE_RESET_BACKUP_FOLDER');
  var folder=folderId?DriveApp.getFolderById(folderId):DriveApp.createFolder('Muni360 - Respaldos exclusivos de borrado de pruebas');
  function privado(f){return f.getSharingAccess()===DriveApp.Access.PRIVATE&&f.getOwner().getEmail().toLowerCase()===owner&&f.getEditors().concat(f.getViewers()).every(function(u){return u.getEmail().toLowerCase()===owner;});}
  if(!privado(folder))throw Error('El respaldo debe quedar en una carpeta privada del propietario.');
  if(!folderId)props.setProperty('UGI_SUPABASE_RESET_BACKUP_FOLDER',folder.getId());
  var first=leerEntradaRetiroUGI(job);
  if(first.error)return cerrar(first.error,true);
  var name='Muni360-retiro-'+job.id+'.json.gz',raw=JSON.stringify({formato:'MUNI360_RETIRO_PLANILLA_V1',retiro:job.id,actividad:job.activity,planilla:job.sheetId,cargaPadron:first.cargaPadron,equipos:first.equipos});
  function huella(text){return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,text,Utilities.Charset.UTF_8).map(function(b){return ('0'+((b+256)%256).toString(16)).slice(-2);}).join('');}
  function contenido(file){if(!privado(file))throw Error('El respaldo no es privado.');return Utilities.ungzip(file.getBlob()).getDataAsString('UTF-8');}
  var report,existing=folder.getFilesByName(name);
  if(existing.hasNext()){
   var file=existing.next();
   if(existing.hasNext()||contenido(file)!==raw)throw Error('El respaldo existente no coincide con la planilla actual.');
   report={fileId:file.getId(),sha256:huella(raw)};
  }else{
   var created=folder.createFile(Utilities.gzip(Utilities.newBlob(raw,'application/json',name.replace(/\.gz$/,'')),name));
   if(contenido(created)!==raw)throw Error('El respaldo no superó la lectura de verificación.');
   report={fileId:created.getId(),sha256:huella(raw)};
  }
  if(job.backup&&job.backup.sha256&&job.backup.sha256!==report.sha256)return cerrar('La planilla cambió desde el respaldo anterior.',true);
  rpc('mc_retire_worker',{p_action:'backup_saved',p_job:job.id,p_report:report});
  var second=leerEntradaRetiroUGI(job);
  if(second.error||JSON.stringify(second.cargaPadron)!==JSON.stringify(first.cargaPadron)||JSON.stringify(second.equipos)!==JSON.stringify(first.equipos))return cerrar('La planilla se editó durante el retiro.',true);
  var done=rpc('mc_retire_worker',{p_action:'confirm',p_job:job.id,p_report:{sourceHash:first.hash,sourceRows:first.filas}});
  if(done.ok!==true)throw Error('El servidor no confirmó el retiro.');
  return true;
 }catch(e){return cerrar(e,false);}
}
// Lectura sin escritura de lo que Coordinación puede haber cargado: no toca el archivo.
function leerEntradaRetiroUGI(job){
 var sheet=job.sheetId,marcador=Sheets.Spreadsheets.Values.get(sheet,"'ControlMuni360'!A1:A2").values||[];
 if(!marcador[0]||marcador[0][0]!=='MUNI360_SUPABASE_MIGRATION_V1'||!marcador[1]||marcador[1][0]!==job.activity)return {error:'El archivo no coincide con la planilla registrada de la actividad.'};
 var lecturas=Sheets.Spreadsheets.Values.batchGet(sheet,{ranges:["'CargaPadron'!A1:G1","'CargaPadron'!A2:G"],valueRenderOption:'UNFORMATTED_VALUE'}).valueRanges;
 var head=(lecturas[0].values||[])[0]||[],rows=lecturas[1].values||[];
 if(!CARGA_PADRON_ENCABEZADO_UGI.every(function(v,i){return String(head[i]==null?'':head[i])===v;}))return {error:'CargaPadron todavía no tiene el formato vigente: esperá la próxima lectura.'};
 var staging=filasCargaPadronUGI(rows,null).staging,hash=Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,JSON.stringify(staging)));
 // Filas nuevas sin ID o con datos distintos de la última lectura dan otra huella: son cargas sin leer.
 if(hash!==job.sourceHash||staging.length!==job.sourceRows)return {error:'CargaPadron tiene cambios que Muni360 todavía no leyó. Esperá la próxima lectura y revisá el padrón.'};
 var formulas=Sheets.Spreadsheets.Values.get(sheet,"'CargaPadron'!A1:G",{valueRenderOption:'FORMULA'}).values||[],equipos=null;
 if(Array.isArray(job.equipos)){
  var valores=Sheets.Spreadsheets.Values.get(sheet,"'Equipos'!A2:C",{valueRenderOption:'UNFORMATTED_VALUE'}).values||[];
  function trio(g,t,e){return [textoEquipoUGI(g),textoEquipoUGI(t)||'General',(textoEquipoUGI(e)||'Activo').toLowerCase()];}
  var hoja=valores.filter(function(r){return r&&(textoEquipoUGI(r[0])||textoEquipoUGI(r[1])||textoEquipoUGI(r[2]));}).map(function(r){return trio(r[0],r[1],r[2]);}),leidos=job.equipos.map(function(e){return trio(e.equipoGrupo,e.tira,e.estado);});
  function orden(a){return a.map(function(x){return JSON.stringify(x);}).sort();}
  if(JSON.stringify(orden(hoja))!==JSON.stringify(orden(leidos)))return {error:'Equipos tiene cambios que Muni360 todavía no leyó. Esperá la próxima lectura y revisá el padrón.'};
  equipos=Sheets.Spreadsheets.Values.get(sheet,"'Equipos'!A1:E",{valueRenderOption:'FORMULA'}).values||[];
 }
 return {hash:hash,filas:staging.length,cargaPadron:formulas,equipos:equipos};
}
// CargaPadron: la pestaña que editan Coordinación y Dirección. Included in both bridge variants.
// Formato (igual en todas las planillas): Apellido | Nombre | DNI | Equipo/Grupo | Tira/Subgrupo | Estado | ID fila (oculto)
// La columna Estado la escribe el puente. Nada de esto borra personas: las bajas se autorizan en Muni360.
var CARGA_PADRON_ENCABEZADO_UGI=['Apellido','Nombre','DNI','Equipo/Grupo','Tira/Subgrupo','Estado','ID fila'];
// opciones (opcional): {equipos, catalogo} para avisar nombres anteriores o grupos fuera de Equipos.
function filasCargaPadronUGI(values,opciones){
 var staging=[],estados=[],ids=[],dnis={},nombres={},seenIds={};
 function txt(v){return String(v==null?'':v).replace(/\s+/g,' ').trim();}
 function clave(a,n){return (a+' '+n).normalize('NFD').replace(/\p{M}/gu,'').toLocaleLowerCase('es').split(/[^a-z0-9ñ]+/).filter(Boolean).sort().join(' ');}
 var rows=Array.isArray(values)?values:[];
 for(var i=0;i<rows.length;i++){
  var r=rows[i]||[],fila=i+2,apellido=txt(r[0]),nombre=txt(r[1]),dni=String(r[2]==null?'':r[2]).replace(/[.\s]/g,''),categoria=txt(r[3]),tira=txt(r[4]);
  if(!apellido&&!nombre&&!dni&&!categoria&&!tira){estados.push('');ids.push('');continue;}
  var filaId=txt(r[6])||Utilities.getUuid();ids.push(filaId);
  staging.push({fila:fila,filaId:filaId,apellido:apellido,nombre:nombre,dni:dni,categoria:categoria,equipo:tira||'General'});
  var k=clave(apellido,nombre),estado='Listo para revisar en Muni360';
  if(seenIds[filaId])estado='ID de fila duplicado: consultar a Dirección';
  else if(!apellido&&!nombre)estado='Falta el apellido y nombre';
  else if(!categoria)estado='Falta el equipo o grupo';
  else if(dni&&!/^\d{7,8}$/.test(dni))estado='DNI inválido: 7 u 8 números';
  else if(dni&&dnis[dni])estado='DNI repetido (fila '+dnis[dni]+')';
  else if(nombres[k]&&(!dni||!nombres[k].dni))estado='Nombre repetido (fila '+nombres[k].fila+'): agregá el DNI';
  else if(opciones&&typeof avisoGrupoCargaUGI==='function')estado=avisoGrupoCargaUGI(categoria,tira,opciones.equipos,opciones.catalogo)||estado;
  if(dni&&!dnis[dni])dnis[dni]=fila;
  if(k&&!nombres[k])nombres[k]={fila:fila,dni:dni};
  seenIds[filaId]=true;estados.push(estado);
 }
 return {staging:staging,estados:estados,ids:ids};
}
// Antes la pestaña tenía Categoría | Equipo | Jugador. Se conservan esas filas en el formato nuevo.
function migrarCargaPadronUGI(head,rows){
 var old=(head||[]).slice(0,3).map(function(v){return String(v==null?'':v).trim().toLowerCase();}).join('|')==='categoría|equipo|jugador';
 if(!old)return rows;
 return rows.map(function(r){return [r[2]==null?'':r[2],'','',r[0]==null?'':r[0],r[1]==null?'':r[1],''];});
}
function prepararCargaPadronUGI(sheet,head,rows){
 var want=CARGA_PADRON_ENCABEZADO_UGI;
 if(head&&want.every(function(v,i){return String(head[i]==null?'':head[i])===v;}))return false;
 var libro=Sheets.Spreadsheets.get(sheet,{fields:'properties.locale,sheets(properties,protectedRanges,conditionalFormats)'});
 var separador=typeof separadorFormulasUGI==='function'?separadorFormulasUGI((libro.properties||{}).locale):';';
 var tab=libro.sheets.filter(function(x){return x.properties.title==='CargaPadron';})[0];
 var gid=tab&&tab.properties;
 if(!gid)throw Error('Falta la pestaña CargaPadron.');
 var migrated=migrarCargaPadronUGI(head,rows||[]);
 if(gid.gridProperties.columnCount<7)Sheets.Spreadsheets.batchUpdate({requests:[{appendDimension:{sheetId:gid.sheetId,dimension:'COLUMNS',length:7-gid.gridProperties.columnCount}}]},sheet);
 var id=gid.sheetId,widths=[170,150,110,170,140,300];
 var requests=[
  {updateDimensionProperties:{range:{sheetId:id,dimension:'COLUMNS',startIndex:6,endIndex:7},properties:{hiddenByUser:true},fields:'hiddenByUser'}},
  {addProtectedRange:{protectedRange:{range:{sheetId:id,startColumnIndex:6,endColumnIndex:7},description:'Muni360 ID fila - no editar',warningOnly:false,editors:{users:[Session.getEffectiveUser().getEmail()]}}}},
  {repeatCell:{range:{sheetId:id,startRowIndex:1,startColumnIndex:2,endColumnIndex:3},cell:{userEnteredFormat:{numberFormat:{type:'TEXT'}}},fields:'userEnteredFormat.numberFormat'}},
  {repeatCell:{range:{sheetId:id,startRowIndex:0,endRowIndex:1,startColumnIndex:0,endColumnIndex:6},cell:{userEnteredFormat:{textFormat:{bold:true},backgroundColor:{red:0.86,green:0.92,blue:0.97}}},fields:'userEnteredFormat(textFormat,backgroundColor)'}},
  {updateSheetProperties:{properties:{sheetId:id,gridProperties:{frozenRowCount:1}},fields:'gridProperties.frozenRowCount'}},
  {addConditionalFormatRule:{index:0,rule:{ranges:[{sheetId:id,startRowIndex:1,startColumnIndex:2,endColumnIndex:3}],booleanRule:{condition:{type:'CUSTOM_FORMULA',values:[{userEnteredValue:'=AND($C2<>"",COUNTIF($C$2:$C,$C2)>1)'.replace(/,/g,separador)}]},format:{backgroundColor:{red:1,green:0.8,blue:0.8}}}}}}
 ].concat(widths.map(function(w,i){return {updateDimensionProperties:{range:{sheetId:id,dimension:'COLUMNS',startIndex:i,endIndex:i+1},properties:{pixelSize:w},fields:'pixelSize'}};}));
 var formulaDni=requests.find(function(r){return r.addConditionalFormatRule;}).addConditionalFormatRule.rule.booleanRule.condition.values[0].userEnteredValue;
 if((tab.conditionalFormats||[]).some(function(r){
  var c=r.booleanRule&&r.booleanRule.condition;
  return c&&c.type==='CUSTOM_FORMULA'&&c.values[0].userEnteredValue===formulaDni&&r.ranges.length===1&&r.ranges[0].startColumnIndex===2&&r.ranges[0].endColumnIndex===3;
 }))requests=requests.filter(function(r){return !r.addConditionalFormatRule;});
 if((tab.protectedRanges||[]).some(function(p){return p.description==='Muni360 ID fila - no editar';}))requests=requests.filter(function(r){return !r.addProtectedRange;});
 Sheets.Spreadsheets.batchUpdate({requests:requests},sheet);
 Sheets.Spreadsheets.Values.update({values:[want].concat(migrated)},sheet,"'CargaPadron'!A1:G"+(migrated.length+1),{valueInputOption:'RAW'});
 return true;
}
// Devuelve las filas para revisar en Muni360 (rango completo) y deja el Estado de cada fila al día.
function leerCargaPadronUGI(sheet,opciones){
 var ranges=Sheets.Spreadsheets.Values.batchGet(sheet,{ranges:["'CargaPadron'!A1:G1","'CargaPadron'!A2:G"],valueRenderOption:'UNFORMATTED_VALUE'}).valueRanges;
 var head=(ranges[0].values||[])[0]||[],rows=ranges[1].values||[];
 if(prepararCargaPadronUGI(sheet,head,rows)){
  ranges=Sheets.Spreadsheets.Values.batchGet(sheet,{ranges:["'CargaPadron'!A2:G"],valueRenderOption:'UNFORMATTED_VALUE'}).valueRanges;rows=ranges[0].values||[];
 }

 var carga=filasCargaPadronUGI(rows,opciones),actual=rows.map(function(r){return String((r&&r[5])==null?'':r[5]);});
 var oldIds=rows.map(function(r){return String((r&&r[6])==null?'':r[6]);});
 if(JSON.stringify(carga.ids)!==JSON.stringify(oldIds)&&carga.ids.length)Sheets.Spreadsheets.Values.update({values:carga.ids.map(function(id){return [id];})},sheet,"'CargaPadron'!G2:G"+(carga.ids.length+1),{valueInputOption:'RAW'});
 if(JSON.stringify(carga.estados)!==JSON.stringify(actual)){
  var column=carga.estados.map(function(e){return [e];});
  while(column.length<rows.length)column.push(['']);
  if(column.length)Sheets.Spreadsheets.Values.update({values:column},sheet,"'CargaPadron'!F2:F"+(column.length+1),{valueInputOption:'RAW'});
 }
 return carga.staging;
}

// Retira solamente las celdas A:G de una fila vinculada y relee antes de confirmar.
function quitarBajasCargaPadronUGI(sheet,bajas,soloLectura){
 var values=Sheets.Spreadsheets.Values,head="'CargaPadron'!A1:G1",body="'CargaPadron'!A2:G";
 function localizar(rows,id){
  var indices=[];
  rows.forEach(function(r,i){if(String(r[6]??'')===id)indices.push(i+2);});
  if(indices.length>1)throw Error('Hay un ID de fila duplicado en CargaPadron. Revisá la baja.');
  return indices[0];
 }
 function huella(row){
  var txt=function(v){return String(v??'').replace(/\s+/g,' ').trim();};
  var data=[txt(row[0]),txt(row[1]),String(row[2]??'').replace(/[.\s]/g,''),txt(row[3]),txt(row[4])||'General'];
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,JSON.stringify(data),Utilities.Charset.UTF_8).map(function(b){return ('0'+((b+256)%256).toString(16)).slice(-2);}).join('');
 }
 var captureName='Muni360 - baja en proceso',captureRange="'"+captureName+"'!";
 var tabs=Sheets.Spreadsheets.get(sheet,{fields:'sheets(properties(sheetId,title),protectedRanges(description,range))'}).sheets;
 var input=tabs.find(function(t){return t.properties.title==='CargaPadron';});
 var capture=tabs.find(function(t){return t.properties.title===captureName;});
 if(!input)throw Error('Falta CargaPadron para completar la baja.');
 var inputId=input.properties.sheetId;
 function grid(id,row){return {sheetId:id,startRowIndex:row-1,endRowIndex:row,startColumnIndex:0,endColumnIndex:7};}
 function batch(req){return Sheets.Spreadsheets.batchUpdate({requests:req},sheet);}
 function verificarCaptura(tab){
  var id=tab.properties.sheetId;
  if(!(tab.protectedRanges||[]).some(function(p){return p.description===captureName&&p.range.sheetId===id;}))throw Error('La captura de la baja no está protegida.');
  var captured=values.batchGet(sheet,{ranges:[captureRange+'A1',captureRange+'A2:G'],valueRenderOption:'FORMULA'}).valueRanges;
  var lista=JSON.parse((captured[0].values||[])[0]?.[0]||'null');
  if(!Array.isArray(lista)||!lista.length||lista.some(function(it){return !Number.isInteger(it.n)||it.n<2||typeof it.id!=='string';}))throw Error('La captura de la baja es inválida.');
  var saved=captured[1].values||[];
  var devolver=lista.filter(function(item){
   var row=saved[item.n-2]||[];
   if(!row.some(function(v){return v!==''&&v!=null;}))return false;
   return String(row[6]??'')!==item.id||huella(row)!==item.huella||row.slice(0,5).some(function(v){return typeof v==='string'&&v.startsWith('=');});
  });
  var req=[];
  if(devolver.length){
   // Inserta espacio antes de restaurar para no pisar ediciones posteriores al intento.
   req.push({appendDimension:{sheetId:inputId,dimension:'ROWS',length:devolver.length}});
   req.push({insertDimension:{range:{sheetId:inputId,dimension:'ROWS',startIndex:1,endIndex:1+devolver.length},inheritFromBefore:false}});
   devolver.forEach(function(item,i){req.push({copyPaste:{source:grid(id,item.n),destination:grid(inputId,i+2),pasteType:'PASTE_NORMAL'}});});
  }
  req.push({deleteSheet:{sheetId:id}});
  batch(req);
  if(devolver.length)throw Error('Se recuperó una edición simultánea en CargaPadron. Revisá la fila antes de continuar.');
 }
 if(capture){
  if(soloLectura)return false;
  verificarCaptura(capture);
 }
 var snapshot=values.batchGet(sheet,{ranges:[head,body],valueRenderOption:'FORMULA'}).valueRanges,rows=snapshot[1].values||[];
 if(JSON.stringify((snapshot[0].values||[])[0])!==JSON.stringify(CARGA_PADRON_ENCABEZADO_UGI))throw Error('El formato de CargaPadron cambió. Revisá la baja.');
 var retirar=bajas.map(function(baja){return {n:localizar(rows,baja.filaId),baja:baja};}).filter(function(item){return item.n;});
 if(!retirar.length)return true;
 if(soloLectura)return false;
 retirar.forEach(function(item){
  var row=rows[item.n-2];
  if(huella(row)!==item.baja.huella||row.slice(0,5).some(function(v){return typeof v==='string'&&v.startsWith('=');}))throw Error('La fila de una baja cambió en CargaPadron. Verificá su contenido antes de quitarla.');
  item.range="'CargaPadron'!A"+item.n+':G'+item.n;item.row=row;
 });
 var vigentes=values.batchGet(sheet,{ranges:retirar.map(function(r){return r.range;}),valueRenderOption:'FORMULA'}).valueRanges;
 if(retirar.some(function(r,i){return JSON.stringify(r.row)!==JSON.stringify((vigentes[i].values||[])[0]);}))throw Error('CargaPadron cambió mientras se sincronizaba la baja. Se reintentará.');
 // La copia y el retiro son atómicos. Si Google llegó a ver otra fila, la copia permite recuperarla.
 var captureId=1;
 while(tabs.some(function(t){return t.properties.sheetId===captureId;}))captureId++;
 var manifest=retirar.map(function(item){return {n:item.n,id:item.baja.filaId,huella:item.baja.huella};});
 var protectedRange={range:{sheetId:captureId},description:captureName,warningOnly:false,editors:{users:[Session.getEffectiveUser().getEmail()]}};
 var req=[
  {duplicateSheet:{sourceSheetId:inputId,newSheetId:captureId,newSheetName:captureName}},
  {updateSheetProperties:{properties:{sheetId:captureId,hidden:true},fields:'hidden'}},
  {addProtectedRange:{protectedRange:protectedRange}}
 ];
 req.push({updateCells:{start:{sheetId:captureId,rowIndex:0,columnIndex:0},rows:[{values:[{userEnteredValue:{stringValue:JSON.stringify(manifest)}}]}],fields:'userEnteredValue'}});
 retirar.forEach(function(item){req.push({updateCells:{range:grid(inputId,item.n),fields:'userEnteredValue'}});});
 batch(req);
 verificarCaptura({properties:{sheetId:captureId},protectedRanges:[protectedRange]});
 var after=values.get(sheet,body,{valueRenderOption:'FORMULA'}).values||[];
 if(bajas.some(function(baja){return localizar(after,baja.filaId);}))throw Error('Sheets todavía no confirmó el retiro de la fila.');
 return true;
}

// Solo se actúa en el destino vinculado cuando se confirmó la baja.
function proyectarBajasCargaPadronUGI(job,sheet,soloLectura){
 if(job.activity!=='Colonia')return true;
 var bajas=(job.state.padron||[]).filter(function(p){return p.activo===false&&p.bajaCargaPadron?.sheetId===sheet;}).map(function(p){return p.bajaCargaPadron;});
 return !bajas.length||quitarBajasCargaPadronUGI(sheet,bajas,soloLectura);
}

function tablasAsistenciaHorizontalUGI(state,activity){
 var groups=new Map(),out={},activityDates=new Set(),food=activity==='Colonia',inactive=new Set();
 var norm=function(v){return String(v||'').trim().toLocaleLowerCase('es');};
 // Cada pestaña sigue a un grupo por su ID (grupoId); sin ID, por el nombre.
 var porNombre=new Map(),porGrupo={};
 function ensure(r){
  var cat=String(r.categoria||'Sin categoría').trim(),eq=String(r.equipo||'General').trim()||'General',nombre=JSON.stringify([cat,eq]);
  var key=r.grupoId?'id:'+r.grupoId:(porNombre.get(nombre)||nombre);
  if(!groups.has(key))groups.set(key,{cat:cat,eq:eq,grupoId:r.grupoId||'',people:new Map(),aliases:new Map(),dates:new Set(),rows:[]});
  if(!porNombre.has(nombre))porNombre.set(nombre,key);
  return groups.get(key);
 }
 (state.padron||[]).forEach(function(p){
  // Una baja no figura en el plantel; si tiene registros, aparece con su historial marcada como baja.
  if(p.activo===false){if(p.id)inactive.add('id:'+p.id);return;}
  var g=ensure(p),name=String(p.jugador||'').trim();if(!name)return;
  var id=p.id?'id:'+p.id:'nombre:'+norm(name);
  if(!g.people.has(id))g.people.set(id,{name:name,marks:new Map()});
  if(!g.aliases.has(norm(name)))g.aliases.set(norm(name),new Set());g.aliases.get(norm(name)).add(id);
 });
 (state.asistencia||[]).forEach(function(r){
  var date=r.fecha;
  if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date+'T12:00:00Z'))||new Date(date+'T12:00:00Z').toISOString().slice(0,10)!==date)return;
  var g=ensure(r),name=String(r.jugador||'').trim();if(!name)return;
  var aliases=g.aliases.get(norm(name)),id=r.jugadorId?'id:'+r.jugadorId:aliases&&aliases.size===1?Array.from(aliases)[0]:'nombre:'+norm(name);
  if(!g.people.has(id))g.people.set(id,{name:inactive.has(id)?name+' (baja)':name,marks:new Map()});
  g.dates.add(date);activityDates.add(date);
  var match=String(r.estado||'').match(/^([PAT])(?:\s*\||\s+Sem:[VARN]\s*$|\s*$)/);if(!match)return;
  var marks=g.people.get(id).marks;if(!marks.has(date))marks.set(date,new Set());var withFood=food&&['P','T'].indexOf(match[1])>=0&&/(?:^|\|)\s*(?:🍴\s*)?(?:Comida|Comedor)\s*(?:\||$)/i.test(String(r.estado||''));marks.get(date).add(match[1]+(withFood?' 🍴':''));
 });
 Array.from(groups.values()).sort(function(a,b){return a.cat.localeCompare(b.cat,'es',{numeric:true})||a.eq.localeCompare(b.eq,'es',{numeric:true});}).forEach(function(g){
  var label='Asist · '+g.cat+(g.eq==='General'?'':' · '+g.eq),clean=label.replace(/[\[\]:*?\/\\]/g,'-');
  // Append a stable suffix if sanitizing/truncating can otherwise merge tab names.
  if(clean!==label||clean.length>95){var hash=2166136261;for(var i=0;i<label.length;i++)hash=Math.imul(hash^label.charCodeAt(i),16777619);clean=clean.slice(0,85)+' · '+(hash>>>0).toString(16);}
  var title=clean,suffix=2;while(Object.prototype.hasOwnProperty.call(out,title))title=clean.slice(0,90)+' · '+suffix++;
  var dates=Array.from(activityDates).sort(),people=Array.from(g.people.values()).sort(function(a,b){return a.name.localeCompare(b.name,'es',{numeric:true});});
  var rows=[['Jugador'].concat(dates.map(function(d){return d.slice(8,10)+'/'+d.slice(5,7)+'/'+d.slice(0,4);}))];
  people.forEach(function(p){rows.push([p.name].concat(dates.map(function(d){var marks=p.marks.get(d);return !marks||!marks.size?'':marks.size>1?'Revisar':Array.from(marks)[0];})));});
  var totals=dates.map(function(d){
   var t={valid:0,present:0,meals:0,without:0,conflict:false};
   people.forEach(function(p){var marks=p.marks.get(d);if(!marks||!marks.size)return;if(marks.size>1){t.conflict=true;return;}t.valid++;var mark=Array.from(marks)[0];if(mark.charAt(0)==='P'||mark.charAt(0)==='T'){t.present++;if(mark.indexOf('🍴')>=0)t.meals++;else t.without++;}});
   return t;
  });
  function totalRow(label,key){return [label].concat(totals.map(function(t){return t.conflict?'Revisar':t.valid?t[key]:'Sin registros';}));}
  rows.push(totalRow('Total presentes','present'));
  if(food){rows.push(totalRow('Total comedor','meals'));rows.push(totalRow('Total vianda','without'));}
  out[title]=rows;if(g.grupoId)porGrupo[g.grupoId]=title;
 });
 Object.defineProperty(out,'gruposAsist',{value:porGrupo,enumerable:false});
 return out;
}
// Renombra en el lugar la pestaña de un grupo (identificada por el metadato muni360.grupoId) y marca
// con su ID las pestañas que todavía no lo tienen. Devuelve la cantidad de cambios.
function pestanasAsistPorGrupoUGI(sheet,porGrupo){
 var ids=Object.keys(porGrupo||{});if(!ids.length)return 0;
 var info=Sheets.Spreadsheets.get(sheet,{fields:'sheets(properties(sheetId,title),developerMetadata(metadataId,metadataKey,metadataValue))'}).sheets||[];
 var porId={},porTitulo={},req=[];
 info.forEach(function(s){porTitulo[s.properties.title]=s;(s.developerMetadata||[]).forEach(function(m){if(m.metadataKey==='muni360.grupoId')porId[m.metadataValue]=s;});});
 function marcada(s){return (s.developerMetadata||[]).some(function(m){return m.metadataKey==='muni360.grupoId';});}
 ids.forEach(function(id){
  var title=porGrupo[id],tab=porId[id],ocupada=porTitulo[title];
  if(tab){
   if(tab.properties.title===title)return;
   // Una pestaña vieja sin ID con el nombre nuevo se aparta para no perder datos.
   if(ocupada&&ocupada!==tab){if(marcada(ocupada))return;req.push({updateSheetProperties:{properties:{sheetId:ocupada.properties.sheetId,title:(title.slice(0,85)+' · anterior')},fields:'title'}});}
   req.push({updateSheetProperties:{properties:{sheetId:tab.properties.sheetId,title:title},fields:'title'}});
   porTitulo[title]=tab;
  }else if(ocupada&&!marcada(ocupada)){
   req.push({createDeveloperMetadata:{developerMetadata:{metadataKey:'muni360.grupoId',metadataValue:id,location:{sheetId:ocupada.properties.sheetId},visibility:'DOCUMENT'}}});
  }
 });
 if(req.length)Sheets.Spreadsheets.batchUpdate({requests:req},sheet);
 return req.length;
}

// Un fallo de lectura no debe dejar un padrón parcial listo para aplicar.
function actualizarStagingPadronUGI(t,rpc,props){
 var common={p_activity:t.activity,p_sheet:t.sheet_id};
 function send(action,args){var result=rpc('mc_worker_padron_batch',Object.assign({},common,{p_action:action},args||{}));if(result.ok!==true)throw Error('No se confirmó '+action);return result;}
 try{
  // Primero la pestaña Equipos (si la base ya tiene la migración 031); después CargaPadron con sus avisos.
  var catalogo=null,equipos=null;
  // La habilitación por actividad está en la base (032). Sin 032, sólo Colonia (regla anterior).
  try{var conf=rpc('mc_worker_grupos_config',common);catalogo=conf&&conf.habilitado===true&&Array.isArray(conf.grupos)?conf.grupos:null;}
  catch(sinConfig){try{if(t.activity==='Colonia')catalogo=rpc('mc_worker_grupos',common);}catch(sinGrupos){catalogo=null;}}
  if(Array.isArray(catalogo)&&typeof leerEquiposUGI==='function'){
   equipos=leerEquiposUGI(t.sheet_id,catalogo);
   var eq=rpc('mc_worker_equipos',Object.assign({},common,{p_rows:equipos}));if(eq.ok!==true)throw Error('No se confirmó Equipos');
  }
  var rows=leerCargaPadronUGI(t.sheet_id,equipos?{equipos:equipos,catalogo:catalogo}:null),hash=Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,JSON.stringify(rows))),batch=Utilities.getUuid();
  var begin=send('begin',{p_batch:batch,p_total:rows.length,p_hash:hash});
  if(begin.unchanged)return;
  for(var i=0;i<rows.length;i+=500){var part=rows.slice(i,i+500),ack=send('part',{p_batch:batch,p_offset:i,p_rows:part});if(ack.rows!==part.length)throw Error('Parte incompleta');}
  var end=send('finish',{p_batch:batch});if(end.rows!==rows.length)throw Error('Padrón incompleto');
 }catch(e){try{send('invalidate');}catch(ignore){}console.error('CargaPadron no disponible; revisar sincronización de '+t.activity);}
}
// Equipos: la pestaña donde Coordinación organiza los equipos/grupos y tiras de la actividad. Included in both bridge variants.
// Formato: Equipo/Grupo | Tira/Subgrupo | Estado | Avisos | ID (oculto). Avisos e ID los escribe el puente y están protegidos.
// Nada de esto aplica cambios: altas, renombres, archivos y reactivaciones se revisan y aplican en Muni360
// con «Revisar padrón desde Sheets». Los grupos no se borran: una fila borrada se restaura.
var EQUIPOS_ENCABEZADO_UGI=['Equipo/Grupo','Tira/Subgrupo','Estado','Avisos','ID'];
var EQUIPOS_LISTAS_UGI='_ListasMuni360',EQUIPOS_FILAS_UGI=500;
function textoEquipoUGI(v){return String(v==null?'':v).replace(/\s+/g,' ').trim();}
// Misma clave que grupoClave (domain.mjs) y mc_private.grupo_clave: sin mayúsculas, tildes ni signos.
function claveGrupoUGI(grupo,tira){
 function f(v){return String(v==null?'':v).normalize('NFD').replace(/\p{M}/gu,'').toLocaleLowerCase('es').replace(/[^\p{L}\p{N}]+/gu,' ').trim();}
 return f(grupo)+'|'+f(textoEquipoUGI(tira)||'General');
}
// Compara la pestaña con el catálogo de Muni360. Devuelve las filas para la revisión, el ID y el aviso
// de cada fila y las filas que hay que restaurar. Una fila copiada (mismo ID) se trata como grupo nuevo
// salvo la que conserva el nombre registrado.
function filasEquiposUGI(values,catalogo){
 var rows=Array.isArray(values)?values:[],cat=Array.isArray(catalogo)?catalogo:[],porId={},porClave={},usados={};
 cat.forEach(function(g){porId[g.id]=g;porClave[claveGrupoUGI(g.equipoGrupo,g.tira)]=g;});
 var datos=rows.map(function(r,i){r=r||[];return {i:i,fila:i+2,equipoGrupo:textoEquipoUGI(r[0]),tira:textoEquipoUGI(r[1]),estado:textoEquipoUGI(r[2]),id:textoEquipoUGI(r[4]).toLowerCase()};});
 var porIdHoja={};datos.forEach(function(d){if(d.id){(porIdHoja[d.id]=porIdHoja[d.id]||[]).push(d);}});
 // Filas con el mismo ID: conserva el ID la única fila con el nombre registrado; las demás son grupos nuevos.
 Object.keys(porIdHoja).forEach(function(id){
  var lista=porIdHoja[id];if(lista.length<2)return;
  var g=porId[id],registradas=g?lista.filter(function(d){return claveGrupoUGI(d.equipoGrupo,d.tira)===claveGrupoUGI(g.equipoGrupo,g.tira);}):[lista[0]];
  if(registradas.length!==1){lista.forEach(function(d){d.error='Filas con el mismo identificador: dejá una sola con el nombre registrado o consultá a Dirección.';});return;}
  lista.forEach(function(d){if(d!==registradas[0]){d.id='';d.copiada=true;}});
 });
 datos.forEach(function(d){if(d.id)usados[d.id]=true;});
 var ids=[],avisos=[],staging=[],claves={};
 datos.forEach(function(d){
  if(!d.equipoGrupo&&!d.tira&&!d.estado&&!d.id){ids.push('');avisos.push('');return;}
  if(!d.id&&d.equipoGrupo){
   // Una fila escrita a mano con el nombre de un grupo que no está en la hoja recupera su ID.
   var previo=porClave[claveGrupoUGI(d.equipoGrupo,d.tira)];
   d.id=previo&&!usados[previo.id]?previo.id:Utilities.getUuid();usados[d.id]=true;
  }
  ids.push(d.id);
  var g=porId[d.id],estado=d.estado?d.estado.toLowerCase():'activo',clave=claveGrupoUGI(d.equipoGrupo,d.tira),aviso;
  if(d.error)aviso=d.error;
  else if(!d.equipoGrupo)aviso='Falta el nombre del equipo/grupo.';
  else if(estado!=='activo'&&estado!=='archivado')aviso='Estado: elegí Activo o Archivado.';
  else if(claves[clave])aviso='Nombre repetido (fila '+claves[clave]+').';
  else if(!g)aviso=(d.copiada?'Nuevo (copiado de otra fila)':'Nuevo')+': se crea al aplicar «Revisar padrón desde Sheets» en Muni360.';
  else{
   var cambios=[];
   if(g.equipoGrupo!==d.equipoGrupo||g.tira!==(d.tira||'General'))cambios.push('renombre (antes «'+g.equipoGrupo+' · '+g.tira+'»)');
   if(estado!==g.estado)cambios.push(estado==='archivado'?'archivo':'reactivación');
   aviso=cambios.length?'Pendiente: '+cambios.join(' y ')+'. Se aplica al revisar el padrón en Muni360.':(g.estado==='archivado'?'Archivado.':'Al día.');
  }
  if(d.equipoGrupo&&!claves[clave])claves[clave]=d.fila;
  avisos.push(aviso);
  if(d.equipoGrupo)staging.push({fila:d.fila,grupoId:d.id,equipoGrupo:d.equipoGrupo,tira:d.tira||'General',estado:d.estado||'Activo'});
 });
 var agregar=cat.filter(function(g){return !usados[g.id];}).map(function(g){
  return [g.equipoGrupo,g.tira,g.estado==='archivado'?'Archivado':'Activo','Fila restaurada: los equipos/grupos no se borran. Para dejar de usarlo, poné Estado Archivado.',g.id];
 });
 agregar.forEach(function(r,k){staging.push({fila:rows.length+2+k,grupoId:r[4],equipoGrupo:r[0],tira:r[1],estado:r[2]});});
 return {staging:staging,ids:ids,avisos:avisos,agregar:agregar};
}
// Crea o completa la pestaña Equipos, la hoja oculta de listas y los desplegables dependientes de
// CargaPadron (Equipo/Grupo → Tira/Subgrupo). Sólo escribe si falta algo.
function prepararEquiposUGI(sheet){
 var libro=Sheets.Spreadsheets.get(sheet,{fields:'properties.locale,sheets(properties,protectedRanges,conditionalFormats)'});
 var info=libro.sheets,tab=function(t){return info.filter(function(x){return x.properties.title===t;})[0];};
 var marca=tab(EQUIPOS_LISTAS_UGI)?(Sheets.Spreadsheets.Values.get(sheet,"'"+EQUIPOS_LISTAS_UGI+"'!B1").values||[[]])[0][0]:'';
 if(tab('Equipos')&&marca==='muni360-listas-v2')return false;
 var add=[];
 if(!tab('Equipos'))add.push({addSheet:{properties:{title:'Equipos',gridProperties:{rowCount:EQUIPOS_FILAS_UGI+1,columnCount:5,frozenRowCount:1}}}});
 if(!tab(EQUIPOS_LISTAS_UGI))add.push({addSheet:{properties:{title:EQUIPOS_LISTAS_UGI,hidden:true,gridProperties:{rowCount:EQUIPOS_FILAS_UGI+1,columnCount:26}}}});
 if(add.length){Sheets.Spreadsheets.batchUpdate({requests:add},sheet);info=Sheets.Spreadsheets.get(sheet,{fields:'sheets(properties,protectedRanges,conditionalFormats)'}).sheets;}
 var eq=tab('Equipos').properties.sheetId,li=tab(EQUIPOS_LISTAS_UGI).properties.sheetId,carga=tab('CargaPadron');
 var yo=Session.getEffectiveUser().getEmail(),protegido=function(t,d){return (tab(t).protectedRanges||[]).some(function(p){return p.description===d;});};
 var req=[
  {updateDimensionProperties:{range:{sheetId:eq,dimension:'COLUMNS',startIndex:4,endIndex:5},properties:{hiddenByUser:true},fields:'hiddenByUser'}},
  {repeatCell:{range:{sheetId:eq,startRowIndex:0,endRowIndex:1,startColumnIndex:0,endColumnIndex:4},cell:{userEnteredFormat:{textFormat:{bold:true},backgroundColor:{red:0.86,green:0.92,blue:0.97}}},fields:'userEnteredFormat(textFormat,backgroundColor)'}},
  {setDataValidation:{range:{sheetId:eq,startRowIndex:1,endRowIndex:EQUIPOS_FILAS_UGI+1,startColumnIndex:2,endColumnIndex:3},rule:{condition:{type:'ONE_OF_LIST',values:[{userEnteredValue:'Activo'},{userEnteredValue:'Archivado'}]},strict:true,showCustomUi:true}}},
  {repeatCell:{range:{sheetId:eq,startRowIndex:1,startColumnIndex:3,endColumnIndex:4},cell:{userEnteredFormat:{textFormat:{italic:true,foregroundColor:{red:0.35,green:0.35,blue:0.35}}}},fields:'userEnteredFormat.textFormat'}}
 ].concat([200,160,110,420].map(function(w,i){return {updateDimensionProperties:{range:{sheetId:eq,dimension:'COLUMNS',startIndex:i,endIndex:i+1},properties:{pixelSize:w},fields:'pixelSize'}};}));
 if(!protegido('Equipos','Muni360 Avisos e ID - no editar'))req.push({addProtectedRange:{protectedRange:{range:{sheetId:eq,startColumnIndex:3,endColumnIndex:5},description:'Muni360 Avisos e ID - no editar',warningOnly:false,editors:{users:[yo]}}}});
 if(!protegido(EQUIPOS_LISTAS_UGI,'Muni360 listas - no editar'))req.push({addProtectedRange:{protectedRange:{range:{sheetId:li},description:'Muni360 listas - no editar',warningOnly:false,editors:{users:[yo]}}}});
 if(carga){
  var cp=carga.properties.sheetId;
  var dni='=AND($C2<>"",COUNTIF($C$2:$C,$C2)>1)';
  var formula=dni.replace(/,/g,separadorFormulasUGI((libro.properties||{}).locale));
  var reglas=carga.conditionalFormats||[];
  var indice=reglas.findIndex(function(regla){
   var condicion=regla.booleanRule&&regla.booleanRule.condition;
   return condicion&&condicion.type==='CUSTOM_FORMULA'&&condicion.values[0].userEnteredValue.replace(/;/g,',')===dni&&regla.ranges.length===1&&regla.ranges[0].startColumnIndex===2&&regla.ranges[0].endColumnIndex===3;
  });
  if(indice<0){
   req.push({addConditionalFormatRule:{index:0,rule:{ranges:[{sheetId:cp,startRowIndex:1,startColumnIndex:2,endColumnIndex:3}],booleanRule:{condition:{type:'CUSTOM_FORMULA',values:[{userEnteredValue:formula}]},format:{backgroundColor:{red:1,green:0.8,blue:0.8}}}}}});
  }else if(reglas[indice].booleanRule.condition.values[0].userEnteredValue!==formula){
   reglas[indice].booleanRule.condition.values[0].userEnteredValue=formula;
   req.push({updateConditionalFormatRule:{index:indice,sheetId:cp,rule:reglas[indice]}});
  }
  // Equipo/Grupo: grupos activos. Tira/Subgrupo: sólo las tiras activas del grupo elegido en esa fila.
  req.push({setDataValidation:{range:{sheetId:cp,startRowIndex:1,endRowIndex:EQUIPOS_FILAS_UGI+1,startColumnIndex:3,endColumnIndex:4},rule:{condition:{type:'ONE_OF_RANGE',values:[{userEnteredValue:"='"+EQUIPOS_LISTAS_UGI+"'!$A$2:$A$"+(EQUIPOS_FILAS_UGI+1)}]},strict:true,showCustomUi:true,inputMessage:'Elegí un equipo/grupo de la pestaña Equipos.'}}});
  for(var r=2;r<=EQUIPOS_FILAS_UGI+1;r++)req.push({setDataValidation:{range:{sheetId:cp,startRowIndex:r-1,endRowIndex:r,startColumnIndex:4,endColumnIndex:5},rule:{condition:{type:'ONE_OF_RANGE',values:[{userEnteredValue:"='"+EQUIPOS_LISTAS_UGI+"'!$C$"+r+":$Z$"+r}]},strict:true,showCustomUi:true,inputMessage:'Elegí la tira/subgrupo del equipo/grupo de esta fila.'}}});
 }
 Sheets.Spreadsheets.batchUpdate({requests:req},sheet);
 var head=(Sheets.Spreadsheets.Values.get(sheet,"'Equipos'!A1:E1").values||[[]])[0];
 if(EQUIPOS_ENCABEZADO_UGI.some(function(v,i){return head[i]!==v;}))Sheets.Spreadsheets.Values.update({values:[EQUIPOS_ENCABEZADO_UGI]},sheet,"'Equipos'!A1:E1",{valueInputOption:'RAW'});
 // Las fórmulas se interpretan con la configuración regional de la planilla: en es_AR el
 // separador de argumentos es «;». Se elige por la configuración y se comprueba el resultado.
 var locale=((libro.properties||{}).locale)||((Sheets.Spreadsheets.get(sheet,{fields:'properties.locale'}).properties||{}).locale),sep=separadorFormulasUGI(locale),rango="'"+EQUIPOS_LISTAS_UGI+"'!A1:C"+(EQUIPOS_FILAS_UGI+1);
 Sheets.Spreadsheets.Values.update({values:formulasListasEquiposUGI(sep)},sheet,rango,{valueInputOption:'USER_ENTERED'});
 var prueba=(Sheets.Spreadsheets.Values.get(sheet,"'"+EQUIPOS_LISTAS_UGI+"'!A2").values||[[]])[0][0];
 if(String(prueba)==='#ERROR!')Sheets.Spreadsheets.Values.update({values:formulasListasEquiposUGI(sep===';'?',':';')},sheet,rango,{valueInputOption:'USER_ENTERED'});
 return true;
}
// Columna A: grupos activos (sin repetir). Fila r, columnas C:Z: tiras activas del grupo elegido en
// CargaPadron!D r. Son fórmulas: los desplegables siguen los cambios de Equipos sin esperar al puente.
function separadorFormulasUGI(locale){return /^(en|ja|ko|zh|th|he|iw|hi|ms|fil|es_(MX|US|PR|DO|GT|HN|NI|PA|SV|PE))(_|$)/i.test(String(locale||'en_US'))?',':';';}
function formulasListasEquiposUGI(sep){
 var s=sep||',',f=function(t){return t.replace(/¦/g,s);},out=[['Grupos activos','muni360-listas-v2','Tiras de la fila de CargaPadron']];
 for(var r=2;r<=EQUIPOS_FILAS_UGI+1;r++)out.push([r===2?f('=IFERROR(SORT(UNIQUE(FILTER(Equipos!$A$2:$A¦Equipos!$A$2:$A<>""¦Equipos!$C$2:$C<>"Archivado")))¦"")'):'','',
  f('=IF(CargaPadron!$D'+r+'=""¦""¦IFERROR(TRANSPOSE(SORT(UNIQUE(FILTER(IF(Equipos!$B$2:$B=""¦"General"¦Equipos!$B$2:$B)¦Equipos!$A$2:$A=CargaPadron!$D'+r+'¦Equipos!$C$2:$C<>"Archivado"))))¦""))')]);
 return out;
}
// Lee Equipos, escribe ID y Avisos, restaura filas borradas y devuelve las filas para Muni360.
function leerEquiposUGI(sheet,catalogo){
 prepararEquiposUGI(sheet);
 var values=(Sheets.Spreadsheets.Values.batchGet(sheet,{ranges:["'Equipos'!A2:E"],valueRenderOption:'UNFORMATTED_VALUE'}).valueRanges[0].values)||[];
 var r=filasEquiposUGI(values,catalogo),n=values.length;
 var oldIds=values.map(function(v){return String((v&&v[4])==null?'':v[4]);}),oldAvisos=values.map(function(v){return String((v&&v[3])==null?'':v[3]);});
 if(n&&JSON.stringify(r.avisos)!==JSON.stringify(oldAvisos))Sheets.Spreadsheets.Values.update({values:r.avisos.map(function(a){return [a];})},sheet,"'Equipos'!D2:D"+(n+1),{valueInputOption:'RAW'});
 if(n&&JSON.stringify(r.ids)!==JSON.stringify(oldIds))Sheets.Spreadsheets.Values.update({values:r.ids.map(function(a){return [a];})},sheet,"'Equipos'!E2:E"+(n+1),{valueInputOption:'RAW'});
 if(r.agregar.length)Sheets.Spreadsheets.Values.update({values:r.agregar},sheet,"'Equipos'!A"+(n+2)+":E"+(n+1+r.agregar.length),{valueInputOption:'RAW'});
 return r.staging;
}
// Avisos de CargaPadron según Equipos: nombre anterior (se toma como el mismo grupo), grupo archivado o
// grupo que no está en Equipos. Devuelve el texto o '' si la fila está bien.
function avisoGrupoCargaUGI(categoria,tira,equipos,catalogo){
 if(!Array.isArray(equipos)||!categoria)return '';
 var k=claveGrupoUGI(categoria,tira),fila=equipos.filter(function(e){return claveGrupoUGI(e.equipoGrupo,e.tira)===k;})[0];
 if(fila)return String(fila.estado||'').toLowerCase()==='archivado'?'Equipo/grupo archivado: elegí otro en Equipo/Grupo':'';
 // También cuenta el nombre registrado de un grupo que en Equipos ya tiene un renombre pendiente.
 var previos=(catalogo||[]).filter(function(g){return claveGrupoUGI(g.equipoGrupo,g.tira)===k||(g.anteriores||[]).some(function(a){return claveGrupoUGI(a.equipoGrupo,a.tira)===k;});});
 if(previos.length===1){var e=equipos.filter(function(x){return x.grupoId===previos[0].id;})[0]||previos[0];return 'Nombre anterior: elegí «'+e.equipoGrupo+' · '+(e.tira||'General')+'» (se toma como el mismo grupo)';}
 return 'Elegí un equipo/grupo de la pestaña Equipos';
}

 
// The reset worker never clears the database until the private backups and all
// official input sheets have been verified. Its steps survive timeouts/retries.
function procesarBorradoPruebasUGI(rpc,props,currentJob){
 function call(action,job,activity,report){return rpc('mc_reset_worker',{p_action:action,p_job:job||null,p_activity:activity||null,p_report:report||null});}
 var job=currentJob||call('list');
 // No clear is in flight: the fresh locked invocation can acknowledge even if Drive is unavailable.
 if(job.pending&&job.cancelRequested&&!job.clearing){call('cancel_ack',job.id);return true;}
 var folder,owner;
 try{
 owner=Session.getEffectiveUser().getEmail().toLowerCase();
 var folderId=props.getProperty('UGI_SUPABASE_RESET_BACKUP_FOLDER');folder=folderId?DriveApp.getFolderById(folderId):DriveApp.createFolder('Muni360 - Respaldos exclusivos de borrado de pruebas');
 function privateFile(f){return f.getSharingAccess()===DriveApp.Access.PRIVATE&&f.getOwner().getEmail().toLowerCase()===owner&&f.getEditors().concat(f.getViewers()).every(function(u){return u.getEmail().toLowerCase()===owner;});}
 if(!privateFile(folder))throw Error('El respaldo del borrado debe quedar en una carpeta privada del propietario.');
 if(!folderId)props.setProperty('UGI_SUPABASE_RESET_BACKUP_FOLDER',folder.getId());
 call('preflight',null,null,{private:true,protocol:2});
 }catch(e){try{call('preflight',null,null,{private:false,protocol:2});if(job.pending)call('failed',job.id);}catch(ignore){}console.error('MUNI360_RESET: carpeta exclusiva de respaldo no verificada.');return Boolean(job.pending);}
 if(!job.pending)return false;
 try{
 function digest(raw){return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,raw,Utilities.Charset.UTF_8).map(function(b){return ('0'+((b+256)%256).toString(16)).slice(-2);}).join('');}
 function readFile(file){if(!privateFile(file))throw Error('Respaldo no privado.');return Utilities.ungzip(file.getBlob()).getDataAsString('UTF-8');}
 function save(name,raw){
  var files=folder.getFilesByName(name),file;
  if(files.hasNext()){file=files.next();if(files.hasNext()||readFile(file)!==raw)throw Error('El respaldo existente no coincide; no se borraron datos adicionales.');}
  else file=folder.createFile(Utilities.gzip(Utilities.newBlob(raw,'application/json',name.replace(/\.gz$/,'')),name));
  if(readFile(file)!==raw)throw Error('El respaldo no superó la lectura de verificación.');
  return {fileId:file.getId(),sha256:digest(raw)};
 }
 function recover(report){var file=DriveApp.getFileById(report.fileId),raw=readFile(file);if(digest(raw)!==report.sha256)throw Error('El respaldo registrado no coincide.');return raw;}
 if(!job.backup){
  var snapshot=call('backup',job.id);
  if(snapshot.format!=='MUNI360_SUPABASE_BACKUP_V1'||snapshot.resetJob!==job.id||!Array.isArray(snapshot.units)||snapshot.units.length<2)throw Error('Respaldo de base incompleto.');
  // Timestamp can differ on a retry after saving but before receipt: safely reuse
  // only the saved file for this specific job, after checking its job identifier.
  var dbName='Muni360-reset-'+job.id+'-base.json.gz',old=folder.getFilesByName(dbName),report;
  if(old.hasNext()){var dbFile=old.next(),raw=readFile(dbFile),parsed=JSON.parse(raw);if(old.hasNext()||parsed.resetJob!==job.id||parsed.format!==snapshot.format)throw Error('Respaldo previo inválido.');report={fileId:dbFile.getId(),sha256:digest(raw)};}
  else report=save(dbName,JSON.stringify(snapshot));
  call('database_saved',job.id,null,report);job.backup=report;
 }
 recover(job.backup);
 var range="'CargaPadron'!A2:G";
 function sheetRead(target){
  var ranges=Sheets.Spreadsheets.Values.batchGet(target.sheet_id,{ranges:["'ControlMuni360'!A1:A2","'CargaPadron'!A1:G1",range],valueRenderOption:'FORMULA'}).valueRanges;
  var marker=ranges[0].values||[];
  if(marker[0]?.[0]!=='MUNI360_SUPABASE_MIGRATION_V1'||marker[1]?.[0]!==target.activity)throw Error('Destino de borrado no autorizado.');
  var head=ranges[1].values||[];
  if(JSON.stringify(head[0])!==JSON.stringify(CARGA_PADRON_ENCABEZADO_UGI))throw Error('Encabezado de CargaPadron inesperado.');
  return ranges[2].values||[];
 }
 var captureName='Muni360 reset '+job.id;
 function captureInfo(target){
  var tabs=Sheets.Spreadsheets.get(target.sheet_id,{fields:'sheets(properties(sheetId,title),protectedRanges(description,range))'}).sheets;
  var input=tabs.find(function(t){return t.properties.title==='CargaPadron';});
  var capture=tabs.find(function(t){return t.properties.title===captureName;});
  if(!input)throw Error('Falta la entrada del padrón.');
  if(capture&&!(capture.protectedRanges||[]).some(function(p){return p.description===captureName&&p.range.sheetId===capture.properties.sheetId;}))throw Error('La pestaña de resguardo no pertenece a este borrado.');
  var next=1;
  while(tabs.some(function(t){return t.properties.sheetId===next;}))next++;
  return {input:input.properties.sheetId,capture:capture?capture.properties.sheetId:null,next:next};
 }
 function batch(target,requests){Sheets.Spreadsheets.batchUpdate({requests:requests},target.sheet_id);}
 function rotate(target,tabs){
  var id=tabs.next;
  batch(target,[
   {duplicateSheet:{sourceSheetId:tabs.input,newSheetId:id,newSheetName:captureName}},
   {updateSheetProperties:{properties:{sheetId:id,hidden:true},fields:'hidden'}},
   {addProtectedRange:{protectedRange:{range:{sheetId:id},description:captureName,warningOnly:false,editors:{users:[owner]}}}},
   {updateCells:{range:{sheetId:tabs.input,startRowIndex:1,startColumnIndex:0,endColumnIndex:7},fields:'userEnteredValue'}}
  ]);
  return id;
 }
 function restoreConcurrentRows(target,tabs,count){
  // Insert space before restoring, so any edits made AFTER rotation are retained too.
  var dest={sheetId:tabs.input,startRowIndex:1,endRowIndex:count+1,startColumnIndex:0,endColumnIndex:7};
  var requests=[];
  if(count){
   // Grow the grid before shifting A:G, including edits near its bottom edge.
   requests.push({appendDimension:{sheetId:tabs.input,dimension:'ROWS',length:count}},
    {insertRange:{range:dest,shiftDimension:'ROWS'}},
    {copyPaste:{source:Object.assign({},dest,{sheetId:tabs.capture}),destination:dest,pasteType:'PASTE_NORMAL'}});
  }
  requests.push({deleteSheet:{sheetId:tabs.capture}});
  batch(target,requests);
 }
 function empty(rows){return rows.every(function(row){return row.every(function(v){return v===''||v===null;});});}
 // A returned batch, or its capture after a timeout, identifies exactly what was cleared.
 function verifyCapture(target,tabs,savedRows){
  if(tabs.capture===null)return;
  var captured=Sheets.Spreadsheets.Values.get(target.sheet_id,"'"+captureName+"'!A2:G",{valueRenderOption:'FORMULA'}).values||[];
  if(JSON.stringify(captured)!==JSON.stringify(savedRows)){
   restoreConcurrentRows(target,tabs,captured.length);
   throw Error('Se conservó una edición simultánea en CargaPadron.');
  }
  // The verified private backup now covers the capture. Clean up before the receipt
  // so cancellation or a lost acknowledgement cannot leave a hidden copy behind.
  batch(target,[{deleteSheet:{sheetId:tabs.capture}}]);
 }
 if(job.clearing){
  var interrupted=job.targets.find(function(t){return t.activity===job.clearing;});
  if(!interrupted||!job.sheetBackups[job.clearing])throw Error('Vaciado pendiente sin respaldo verificable.');
  var interruptedBackup=JSON.parse(recover(job.sheetBackups[job.clearing]));
  sheetRead(interrupted);
  verifyCapture(interrupted,captureInfo(interrupted),interruptedBackup.rows);
  // A timeout is ambiguous. Do not retry a destructive call after cancellation.
  // If the prior clear is not verifiably complete, keep the activities locked.
  if(!empty(sheetRead(interrupted)))throw Error('Vaciado no confirmado: no se repetirá una operación incierta.');
  call('sheet_cleared',job.id,job.clearing,{empty:true});
  if(job.cancelRequested){call('cancel_ack',job.id);return true;}
  job.cleared[job.clearing]=true;job.clearing=null;
 }
 var processed=0;
 for(var i=0;i<job.targets.length&&processed<5;i++){
  var target=job.targets[i],name=target.activity;
  if(job.cleared[name])continue;
  var rows=sheetRead(target),backup=job.sheetBackups[name];
  if(!backup){
   var raw=JSON.stringify({resetJob:job.id,activity:name,sheet:target.sheet_id,range:range,rows:rows});
   backup=save('Muni360-reset-'+job.id+'-planilla-'+i+'.json.gz',raw);
   call('sheet_saved',job.id,name,backup);job.sheetBackups[name]=backup;
  }
  var saved=JSON.parse(recover(backup));
  if(saved.resetJob!==job.id||saved.activity!==name||saved.sheet!==target.sheet_id||saved.range!==range)throw Error('El respaldo de entrada no corresponde a la planilla.');
  // Do not wipe rows changed since backup; owner can inspect and resolve the mismatch.
  var current=sheetRead(target);
  if(!empty(current)&&JSON.stringify(current)!==JSON.stringify(saved.rows))throw Error('CargaPadron cambió durante el borrado. No se borraron filas adicionales.');
  if(!empty(current)){
   var permit=call('begin_clear',job.id,name);
   if(permit.ok!==true)throw Error('No se autorizó el vaciado.');
   var tabs=captureInfo(target);
   if(tabs.capture!==null)throw Error('Ya existe una captura del vaciado.');
   tabs.capture=rotate(target,tabs);
   verifyCapture(target,tabs,saved.rows);
  }
  if(!empty(sheetRead(target)))throw Error('No se verificó el vaciado de CargaPadron.');
  call('sheet_cleared',job.id,name,{empty:true});job.cleared[name]=true;processed++;
 }
 if(job.targets.every(function(t){return job.cleared[t.activity];})){
  // Recheck every official input and every recorded backup before final commit.
  job.targets.forEach(function(t){recover(job.sheetBackups[t.activity]);if(!empty(sheetRead(t)))throw Error('Una planilla recibió nuevas filas durante el borrado; no se borró la base.');});
  call('finish',job.id);
 }
 }catch(e){
  try{call('failed',job.id);}catch(ignore){}
  console.error('MUNI360_RESET: borrado pendiente; revisar respaldo o entrada de Sheets.');
 }
 return true;
}
