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
