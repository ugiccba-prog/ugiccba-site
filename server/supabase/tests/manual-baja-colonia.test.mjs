import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { applyOperation, empty, previewPadron, sha } from '../functions/muni360/domain.mjs';

const filaId='e0000000-0000-4000-8000-000000000001';
const otraId='e0000000-0000-4000-8000-000000000002';
const sheetId='COLONIA_FICTICIA_VALIDA_0001';
const actor={rol:'Coordinación',nombre:'Coord ficticia',capabilities:{verDni:true}};
const row={fila:2,filaId,apellido:'Prueba',nombre:'Unica',dni:'12345678',categoria:'6 Y 7',equipo:'A'};
const player={id:'inscripcion-ficticia',jugador:'Prueba Unica',dni:row.dni,categoria:row.categoria,equipo:row.equipo,sheetRowId:filaId};
const command={tipo:'BAJA_PADRON',deporte:'Colonia',quitarDeSheets:true,subjectId:player.id,jugador:player.jugador,categoria:row.categoria,equipo:row.equipo};

test('la baja manual conserva exactamente asistencia, evaluaciones y ficha; bloquea la fila vieja y permite volver con una nueva',()=>{
 const before={...empty(),padron:[player],asistencia:[{jugadorId:player.id,estado:'P'}],evaluaciones:[{jugadorId:player.id,notas:{Juego:8}}],fichas:{[player.id]:{dua:{}}}};
 const after=applyOperation(before,command,actor,{registry:{bajaSheets:{sheetId,rows:[row]}}});
 for(const key of ['asistencia','evaluaciones','fichas'])assert.deepEqual(after[key],before[key]);
 assert.equal(before.padron[0].activo,undefined);
 assert.equal(after.padron[0].activo,false);
 assert.equal(after.padron[0].id,player.id);
 assert.deepEqual(after.padron[0].bajaCargaPadron,{sheetId,filaId,huella:sha(['Prueba','Unica','12345678','6 Y 7','A'])});
 assert.equal(previewPadron(after,[row],actor).reactivaciones.length,0);
 const reingreso={...row,fila:3,filaId:otraId};
 assert.equal(previewPadron(after,[row,reingreso],actor).reactivaciones.length,0);
 assert.equal(previewPadron(after,[reingreso],actor).reactivaciones.length,1);
});

test('la baja desde Sheets exige permisos, Colonia y un vínculo inequívoco; la operación anterior conserva su comportamiento',()=>{
 const before={...empty(),padron:[player]};
 assert.throws(()=>applyOperation(before,command,{...actor,rol:'Profe'},{registry:{bajaSheets:{sheetId,rows:[row]}}}),/Coordinación/);
 assert.throws(()=>applyOperation(before,{...command,deporte:'Judo'},actor,{registry:{bajaSheets:{sheetId,rows:[row]}}}),/colono/);
 assert.throws(()=>applyOperation({...before,padron:[{...player,sheetRowId:null}]},command,actor,{registry:{bajaSheets:{sheetId,rows:[row]}}}),/vinculado/);
 assert.throws(()=>applyOperation(before,command,actor,{registry:{bajaSheets:{sheetId,rows:[{...row,dni:'99999999'}]}}}),/cambió/);
 assert.throws(()=>applyOperation(before,command,actor,{registry:{bajaSheets:{sheetId,rows:[row,row]}}}),/cambió/);
 const prior=applyOperation(before,{...command,quitarDeSheets:false},actor);
 assert.equal(prior.padron[0].activo,false);
 assert.equal(prior.padron[0].bajaCargaPadron,undefined);
});

function bridge({swapBeforeClear=false,failAfterClear=false}={}){
 const header=['Apellido','Nombre','DNI','Equipo/Grupo','Tira/Subgrupo','Estado','ID fila'];
 const old=['Prueba','Unica','12.345.678','6 Y 7','A','Listo',filaId];
 const other=['Persona','Vecina','87654321','8 Y 9','A','Listo',otraId];
 const input={properties:{sheetId:7,title:'CargaPadron',gridProperties:{columnCount:26}},rows:[header,old,other]};
 const sheets=new Map([[7,input]]);
 const calls=[];
 const spec={sheetId,filaId,huella:sha(['Prueba','Unica','12345678','6 Y 7','A'])};
 function read(range){
  const [name,key]=range.split('!');
  const sheet=[...sheets.values()].find(s=>s.properties.title===name.slice(1,-1));
  if(key==='A1'&&sheet.manifest)return {values:[[sheet.manifest]]};
  if(key==='A2:G')return {values:structuredClone(sheet.rows.slice(1))};
  const row=Number(key.match(/A(\d+)/)[1]);
  return {values:[structuredClone(sheet.rows[row-1])]};
 }
 const c=vm.createContext({
  Utilities:{DigestAlgorithm:{SHA_256:'sha'},Charset:{UTF_8:'utf8'},computeDigest:(_,text)=>Array.from(Buffer.from(sha(text),'hex'))},
  Session:{getEffectiveUser:()=>({getEmail:()=> 'example@example.com'})},
  Sheets:{Spreadsheets:{
   get:()=>({sheets:[...sheets.values()]}),
   batchUpdate:({requests},target)=>{
    assert.equal(target,sheetId);
    calls.push(requests);
    if(swapBeforeClear&&requests.some(r=>r.duplicateSheet))input.rows.splice(1,2,other,old);
    for(const r of requests){
     if(r.duplicateSheet){const d=r.duplicateSheet;sheets.set(d.newSheetId,{properties:{sheetId:d.newSheetId,title:d.newSheetName},rows:structuredClone(input.rows)});}
     if(r.addProtectedRange)sheets.get(r.addProtectedRange.protectedRange.range.sheetId).protectedRanges=[r.addProtectedRange.protectedRange];
     if(r.updateCells?.start)sheets.get(r.updateCells.start.sheetId).manifest=r.updateCells.rows[0].values[0].userEnteredValue.stringValue;
     if(r.updateCells?.range)input.rows[r.updateCells.range.startRowIndex]=[];
     if(r.insertDimension)input.rows.splice(r.insertDimension.range.startIndex,0,...Array(r.insertDimension.range.endIndex-r.insertDimension.range.startIndex).fill([]));
     if(r.copyPaste)input.rows[r.copyPaste.destination.startRowIndex]=structuredClone(sheets.get(r.copyPaste.source.sheetId).rows[r.copyPaste.source.startRowIndex]);
     if(r.deleteSheet)sheets.delete(r.deleteSheet.sheetId);
    }
    if(failAfterClear&&requests.some(r=>r.duplicateSheet)){failAfterClear=false;throw Error('respuesta perdida');}
   },
   Values:{batchGet:(target,{ranges})=>({valueRanges:ranges.map(read)}),get:(target,range)=>read(range)}
  }}
 });
 vm.runInContext(readFileSync(new URL('../tools/CargaPadron.gs',import.meta.url),'utf8'),c);
 return {c,input,old,other,spec,sheets,calls};
}
test('Sheets solo limpia A:G de la fila vinculada y un reintento ya confirmado no escribe',()=>{
 const {c,input,other,spec,calls,sheets}=bridge();
 assert.equal(c.quitarBajasCargaPadronUGI(sheetId,[spec],true),false);
 assert.equal(calls.length,0);
 assert.equal(c.quitarBajasCargaPadronUGI(sheetId,[spec]),true);
 assert.deepEqual(input.rows.slice(1),[[],other]);
 assert.equal(sheets.size,1);
 assert.equal(c.quitarBajasCargaPadronUGI(sheetId,[spec]),true);
 assert.equal(calls.length,2);
 assert.equal(c.proyectarBajasCargaPadronUGI({activity:'Judo'},sheetId),true);
});
test('la captura conserva una fila ajena que cambió de posición y cubre una respuesta de Google que se perdió',()=>{
 const race=bridge({swapBeforeClear:true});
 assert.throws(()=>race.c.quitarBajasCargaPadronUGI(sheetId,[race.spec]),/recuperó una edición simultánea/);
 assert.deepEqual(race.input.rows.filter(r=>r[6]===otraId),[race.other]);
 assert.deepEqual(race.input.rows.filter(r=>r[6]===filaId),[race.old]);
 assert.equal(race.sheets.size,1);
 const timeout=bridge({failAfterClear:true});
 assert.throws(()=>timeout.c.quitarBajasCargaPadronUGI(sheetId,[timeout.spec]),/respuesta perdida/);
 assert.equal(timeout.c.quitarBajasCargaPadronUGI(sheetId,[timeout.spec]),true);
 assert.deepEqual(timeout.input.rows.slice(1),[[],timeout.other]);
 assert.equal(timeout.sheets.size,1);
});
