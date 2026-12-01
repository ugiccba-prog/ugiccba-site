const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('server/supabase/tools/CargaPadron.gs','utf8').replace(/\r\n/g,'\n');
function load(Sheets){let seq=0;const c={Sheets,Error,Utilities:{getUuid:()=>`d0000000-0000-4000-8000-${String(++seq).padStart(12,'0')}`},Session:{getEffectiveUser:()=>({getEmail:()=> 'owner@example.com'})}};vm.createContext(c);vm.runInContext(fs.readFileSync('server/supabase/tools/Equipos.gs','utf8'),c);vm.runInContext(source,c);return c;}
const plain=v=>JSON.parse(JSON.stringify(v));
test('CargaPadron: filas válidas pasan al padrón con tira General por defecto; las vacías se ignoran',()=>{
 const c=load({}),r=plain(c.filasCargaPadronUGI([['Ficticio','Ana','12.345.678','6y7','A'],['Ficticio','Beto',58999667,'6y7',''],[],['','','','','']]));
 assert.deepEqual(r.staging,[{fila:2,filaId:'d0000000-0000-4000-8000-000000000001',apellido:'Ficticio',nombre:'Ana',dni:'12345678',categoria:'6y7',equipo:'A'},{fila:3,filaId:'d0000000-0000-4000-8000-000000000002',apellido:'Ficticio',nombre:'Beto',dni:'58999667',categoria:'6y7',equipo:'General'}]);
 assert.deepEqual(r.estados,['Listo para revisar en Muni360','Listo para revisar en Muni360','','']);
});
test('CargaPadron: el estado explica falta de datos, DNI inválido o repetido y nombres repetidos',()=>{
 const rows=[['Uno','Ana','11111111','3','General'],['Dos','','abc','3','General'],['','','','3','General'],['Tres','Eva','22222222','','General'],['Cuatro','Leo','11111111','3','General'],['Ana','Uno','','3','General'],['Sin','Dni','','4','A'],['Dni','Sin','','4','A']];
 const e=plain(load({}).filasCargaPadronUGI(rows)).estados;
 assert.equal(e[1],'DNI inválido: 7 u 8 números');assert.equal(e[2],'Falta el apellido y nombre');assert.equal(e[3],'Falta el equipo o grupo');
 assert.equal(e[4],'DNI repetido (fila 2)');assert.match(e[5],/Nombre repetido \(fila 2\)/);assert.match(e[7],/Nombre repetido \(fila 8\)|Nombre repetido \(fila 7\)/);
});
test('CargaPadron: el formato anterior (Categoría, Equipo, Jugador) se convierte sin perder filas',()=>{
 const c=load({});
 assert.deepEqual(plain(c.migrarCargaPadronUGI(['Categoría','Equipo','Jugador'],[['6y7','A','Pérez Ana'],['6y7','B','Gómez Beto']])),[['Pérez Ana','','','6y7','A',''],['Gómez Beto','','','6y7','B','']]);
 const nuevo=[['x']];assert.equal(c.migrarCargaPadronUGI(['Apellido','Nombre'],nuevo),nuevo);
});
test('CargaPadron: con el encabezado correcto no reescribe; con el viejo migra y da formato al DNI como texto',()=>{
 const calls=[],Sheets={Spreadsheets:{get:()=>({properties:{locale:'es_AR'},sheets:[{properties:{title:'CargaPadron',sheetId:7,gridProperties:{columnCount:7}}}]}),batchUpdate:(b)=>calls.push(['batch',b]),Values:{update:(b,id,range)=>calls.push(['update',b.values,range])}}};
 const c=load(Sheets);
 assert.equal(c.prepararCargaPadronUGI('sheet',plain(c.CARGA_PADRON_ENCABEZADO_UGI),[]),false);assert.equal(calls.length,0);
 assert.equal(c.prepararCargaPadronUGI('sheet',['Categoría','Equipo','Jugador'],[['6y7','A','Pérez Ana']]),true);
 assert.deepEqual(plain(calls[1]),['update',[plain(c.CARGA_PADRON_ENCABEZADO_UGI),['Pérez Ana','','','6y7','A','']],"'CargaPadron'!A1:G2"]);
 const req=calls[0][1].requests;assert.ok(req.some(r=>r.addProtectedRange));assert.ok(req.some(r=>r.updateDimensionProperties?.properties.hiddenByUser));assert.ok(req.some(r=>r.repeatCell?.cell.userEnteredFormat.numberFormat?.type==='TEXT'&&r.repeatCell.range.startColumnIndex===2));assert.equal(req.find(r=>r.addConditionalFormatRule).addConditionalFormatRule.rule.booleanRule.condition.values[0].userEnteredValue,'=AND($C2<>"";COUNTIF($C$2:$C;$C2)>1)');
});
test('CargaPadron: lee, escribe solo los estados que cambiaron y conserva las 501 filas',()=>{
 const writes=[];let data=[['Ficticio','Ana','','6y7','A','']];
 const Sheets={Spreadsheets:{get:()=>({}),batchUpdate:()=>{},Values:{batchGet:()=>({valueRanges:[{values:[['Apellido','Nombre','DNI','Equipo/Grupo','Tira/Subgrupo','Estado','ID fila']]},{values:data}]}),update:(b,id,range)=>writes.push([range,b.values])}}};
 const c=load(Sheets);
 assert.deepEqual(plain(c.leerCargaPadronUGI('s')),[{fila:2,filaId:'d0000000-0000-4000-8000-000000000001',apellido:'Ficticio',nombre:'Ana',dni:'',categoria:'6y7',equipo:'A'}]);assert.deepEqual(plain(writes),[["'CargaPadron'!G2:G2",[['d0000000-0000-4000-8000-000000000001']]], ["'CargaPadron'!F2:F2",[['Listo para revisar en Muni360']]]]);
 writes.length=0;data=[['Ficticio','Ana','','6y7','A','Listo para revisar en Muni360','d0000000-0000-4000-8000-000000000001']];c.leerCargaPadronUGI('s');assert.equal(writes.length,0);
 data=Array.from({length:501},(_,i)=>['Ap'+i,'Nom','','3','General','']);assert.equal(c.leerCargaPadronUGI('s').length,501);
});
test('los dos trabajadores incluyen exactamente la lectura de CargaPadron probada y ya no leen las 3 columnas viejas',()=>{
 for(const file of ['SheetsInstitucional.gs','SheetsCompleto.gs']){
  const text=fs.readFileSync('server/supabase/tools/'+file,'utf8').replace(/\r\n/g,'\n');
  assert.ok(text.includes(source.slice(0,source.indexOf('// Un fallo de lectura')).trim()));assert.ok(text.includes(source.slice(source.indexOf('// Un fallo de lectura')).trim()));assert.match(text,/var rows=leerCargaPadronUGI\(t.sheet_id,/);assert.doesNotMatch(text,/CargaPadron'!A2:C50/);assert.match(text,/CargaPadron:\[170,150,110,170,140,300\]/);
 }
});
