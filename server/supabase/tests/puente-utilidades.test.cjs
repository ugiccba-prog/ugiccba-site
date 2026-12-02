const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
const tools=path.join(__dirname,'../tools');
const leer=nombre=>fs.readFileSync(path.join(tools,nombre),'utf8');

function contexto({props={},activa='MADRE_NUEVA_ID_1234567890',duenio='propietaria@example.invalid',triggers=[]}={}){
 const creados=[],borrados=[];
 const c={console:{log(){}},
  Utilities:{DigestAlgorithm:{SHA_256:'sha256'},Charset:{UTF_8:'utf8'},computeDigest:(_,s)=>[...crypto.createHash('sha256').update(s,'utf8').digest()].map(b=>b>127?b-256:b)},
  PropertiesService:{getScriptProperties:()=>({getProperty:k=>props[k]??null})},
  SpreadsheetApp:{getActiveSpreadsheet:()=>activa?{getId:()=>activa}:null},
  DriveApp:{getFileById:()=>({getOwner:()=>({getEmail:()=>duenio})})},
  Session:{getEffectiveUser:()=>({getEmail:()=>'Propietaria@example.invalid'})},
  ScriptApp:{getProjectTriggers:()=>triggers,deleteTrigger:t=>borrados.push(t.getHandlerFunction()),
   newTrigger:nombre=>({timeBased:()=>({everyMinutes:n=>({create:()=>creados.push({nombre,n})})})})}};
 vm.createContext(c);vm.runInContext(leer('PuenteUtilidades.gs'),c);
 return {c,creados,borrados};
}
const completas={UGI_SUPABASE_MAINTENANCE_KEY:'mci_ficticia',UGI_DATA_SHEET_ID:'MADRE_NUEVA_ID_1234567890',UGI_SUPABASE_BACKUP_FOLDER:'CARPETA_RESPALDOS_FICTICIA',UGI_SUPABASE_RESET_BACKUP_FOLDER:'CARPETA_BORRADO_FICTICIA',UGI_SUPABASE_READONLY:'true',UGI_PLANTILLAS_UI_V1:'true',UGI_DRIVE_ORDEN_V1:'true'};
const disparador=nombre=>({getHandlerFunction:()=>nombre});

test('sha devuelve el SHA-256 hexadecimal de un texto y rechaza otros tipos',()=>{
 const {c}=contexto();
 for(const t of ['','Muni360 · respaldo ñandú 🏑','{"a":1}'])assert.equal(c.sha(t),crypto.createHash('sha256').update(t,'utf8').digest('hex'));
 assert.throws(()=>c.sha({a:1}),/espera un texto/);
});

test('el instalador exige la configuración completa antes de crear el disparador',()=>{
 const faltante=contexto({props:{...completas,UGI_SUPABASE_MAINTENANCE_KEY:''}});
 assert.throws(()=>faltante.c.instalarDisparadorPuenteUGI(),/UGI_SUPABASE_MAINTENANCE_KEY/);
 const marca=contexto({props:{...completas,UGI_DRIVE_ORDEN_V1:'false'}});
 assert.throws(()=>marca.c.instalarDisparadorPuenteUGI(),/UGI_DRIVE_ORDEN_V1/);
 const otraMadre=contexto({props:completas,activa:'OTRA_PLANILLA_ID_123456789'});
 assert.throws(()=>otraMadre.c.instalarDisparadorPuenteUGI(),/contiene este proyecto/);
 const ajena=contexto({props:completas,duenio:'otra@example.invalid'});
 assert.throws(()=>ajena.c.instalarDisparadorPuenteUGI(),/cuenta propietaria/);
 for(const e of [faltante,marca,otraMadre,ajena])assert.deepEqual(e.creados,[]);
});

test('el instalador deja un único disparador de mantenimiento cada 5 minutos y no toca otros',()=>{
 const e=contexto({props:completas,triggers:[disparador('tareasSupabaseUGI'),disparador('otraFuncion'),disparador('tareasSupabaseUGI')]});
 assert.deepEqual({...e.c.instalarDisparadorPuenteUGI()},{ok:true,retirados:2});
 assert.deepEqual(e.borrados,['tareasSupabaseUGI','tareasSupabaseUGI']);
 assert.deepEqual(e.creados,[{nombre:'tareasSupabaseUGI',n:5}]);
});

test('los cuatro archivos del proyecto institucional definen todo lo que llama el mantenimiento',()=>{
 const c={};vm.createContext(c);
 for(const f of ['PuenteUtilidades.gs','MantenimientoOriginal.gs','SheetsInstitucional.gs','PlantillasMuni360.gs'])vm.runInContext(leer(f),c);
 for(const nombre of ['sha','tareasSupabaseUGI','sincronizarMuni360SupabaseOriginalUGI','mensajeAccesoHabilitadoUGI','instalarControlPlantillasUGI','organizarPlanillasEnCarpetaUGI','onOpen','instalarDisparadorPuenteUGI'])
  assert.equal(typeof c[nombre],'function',nombre);
});
