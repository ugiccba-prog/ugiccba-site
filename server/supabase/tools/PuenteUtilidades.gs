// Proyecto institucional de Apps Script, vinculado a «Muni360 · Planilla madre».
// Va junto con MantenimientoOriginal.gs, SheetsInstitucional.gs y PlantillasMuni360.gs.
// No guarda credenciales: la clave de mantenimiento vive sólo en las propiedades del script.

// SHA-256 en hexadecimal de un texto. El respaldo nocturno lo usa para verificar el archivo guardado.
function sha(texto){
 if(typeof texto!=='string')throw Error('sha espera un texto.');
 return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,texto,Utilities.Charset.UTF_8).map(function(b){return ('0'+((b+256)%256).toString(16)).slice(-2);}).join('');
}

// Ejecutar una vez desde el editor del proyecto vinculado a la planilla madre.
// Verifica la configuración y deja un único disparador de mantenimiento cada 5 minutos.
// Las marcas UGI_PLANTILLAS_UI_V1 y UGI_DRIVE_ORDEN_V1 evitan que se repitan tareas de una sola vez
// de la instalación anterior (índice de plantillas y reorganización de carpetas).
function instalarDisparadorPuenteUGI(){
 var props=PropertiesService.getScriptProperties();
 var requeridas=['UGI_SUPABASE_MAINTENANCE_KEY','UGI_DATA_SHEET_ID','UGI_SUPABASE_BACKUP_FOLDER','UGI_SUPABASE_RESET_BACKUP_FOLDER'];
 var faltan=requeridas.filter(function(k){return !props.getProperty(k);});
 if(faltan.length)throw Error('Faltan propiedades del script: '+faltan.join(', ')+'.');
 var marcas=['UGI_SUPABASE_READONLY','UGI_PLANTILLAS_UI_V1','UGI_DRIVE_ORDEN_V1'].filter(function(k){return props.getProperty(k)!=='true';});
 if(marcas.length)throw Error('Estas propiedades deben valer true: '+marcas.join(', ')+'.');
 var activa=SpreadsheetApp.getActiveSpreadsheet();
 if(!activa||activa.getId()!==props.getProperty('UGI_DATA_SHEET_ID'))throw Error('UGI_DATA_SHEET_ID debe ser la planilla madre que contiene este proyecto.');
 var duenio=DriveApp.getFileById(activa.getId()).getOwner();
 if(!duenio||duenio.getEmail().toLowerCase()!==Session.getEffectiveUser().getEmail().toLowerCase())throw Error('La planilla madre debe ser de la cuenta propietaria.');
 var retirados=0;
 ScriptApp.getProjectTriggers().forEach(function(t){if(t.getHandlerFunction()==='tareasSupabaseUGI'){ScriptApp.deleteTrigger(t);retirados++;}});
 ScriptApp.newTrigger('tareasSupabaseUGI').timeBased().everyMinutes(5).create();
 console.log('PUENTE_INSTALADO '+JSON.stringify({retirados:retirados}));
 return {ok:true,retirados:retirados};
}
