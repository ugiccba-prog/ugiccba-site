const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const header=['Apellido','Nombre','DNI','Equipo/Grupo','Tira/Subgrupo','Estado'];
const data=n=>Array.from({length:n},(_,i)=>['Ficticio','Persona '+(i+1),'','Grupo '+(i%25),'A']);
const staged=rows=>rows.map((r,i)=>({fila:i+2,apellido:r[0],nombre:r[1],dni:r[2],categoria:r[3],equipo:r[4]}));
test('el lector de CargaPadron de las tres variantes no recorta filas',()=>{
 for(const name of ['CargaPadron.gs','SheetsInstitucional.gs','SheetsCompleto.gs']){
  const source=fs.readFileSync(path.join(__dirname,'../server/supabase/tools',name),'utf8');
  for(const n of [499,500,501,1000,2000]){
   const rows=data(n);let ranges;
   const ctx={Sheets:{Spreadsheets:{Values:{batchGet(_sheet,request){ranges=request.ranges;return {valueRanges:[{values:[header]},{values:rows}]};},update(){}}}}};
   vm.createContext(ctx);vm.runInContext(source,ctx);
   const result=ctx.leerCargaPadronUGI('ficticio');
   assert.equal(ranges[1],"'CargaPadron'!A2:F",name);
   assert.equal(result.length,n,name);
   assert.equal(result[n-1].fila,n+1,name);
  }
 }
});
test('PADRON_SYNC admite más de 500 altas completas y bloquea bajas ante errores',async()=>{
 const {empty,planPadron,applyOperation}=await import('../server/supabase/functions/muni360/domain.mjs');
 const actor={rol:'Dirección UGI',nombre:'Prueba',capabilities:{verDni:true,administrarPadron:true}};
 for(const n of [499,500,501,1000,2000]){
  const rows=staged(data(n)),state=empty(),plan=planPadron(state,rows);
  assert.equal(plan.errores.length,0);assert.equal(plan.items.length,n);
  const after=applyOperation(state,{tipo:'PADRON_SYNC',rows,hash:plan.hash,bajas:[]},actor,{idSecret:'local-test'});
  assert.equal(after.padron.length,n);assert.equal(new Set(after.padron.map(p=>p.id)).size,n);
 }
 const state=empty();state.padron=[{id:'a',jugador:'Ficticio Persona 1',categoria:'Grupo 0',equipo:'A',dni:''},{id:'b',jugador:'Otra Persona',categoria:'Grupo 0',equipo:'A',dni:''}];
 const rows=staged(data(1)).concat([{fila:3,apellido:'Error',nombre:'Fila',dni:'abc',categoria:'Grupo 0',equipo:'A'}]);
 const plan=planPadron(state,rows);assert.equal(plan.sinBajas,true);assert.deepEqual(plan.bajasPropuestas,[]);
 const inactive=empty();inactive.padron=[{...state.padron[0],activo:false}];
 const match=planPadron(inactive,staged(data(1)));assert.equal(match.errores.length,1);assert.equal(match.items.length,0);
});
