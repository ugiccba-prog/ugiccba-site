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
