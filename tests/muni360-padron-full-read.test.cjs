const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const header=['Apellido','Nombre','DNI','Equipo/Grupo','Tira/Subgrupo','Estado','ID fila'];
const data=n=>Array.from({length:n},(_,i)=>['Ficticio','Persona '+(i+1),'','Grupo '+(i%25),'A']);
const staged=rows=>rows.map((r,i)=>({fila:i+2,apellido:r[0],nombre:r[1],dni:r[2],categoria:r[3],equipo:r[4]}));
test('el lector de CargaPadron de las tres variantes no recorta filas',()=>{
 for(const name of ['CargaPadron.gs','SheetsInstitucional.gs','SheetsCompleto.gs']){
  const source=fs.readFileSync(path.join(__dirname,'../server/supabase/tools',name),'utf8');
  for(const n of [499,500,501,1000,2000]){
   const rows=data(n);let ranges;
   const ctx={Utilities:{getUuid:()=>require('node:crypto').randomUUID()},Sheets:{Spreadsheets:{Values:{batchGet(_sheet,request){ranges=request.ranges;return {valueRanges:[{values:[header]},{values:rows}]};},update(){}}}}};
   vm.createContext(ctx);vm.runInContext(source,ctx);
   const result=ctx.leerCargaPadronUGI('ficticio');
   assert.equal(ranges[1],"'CargaPadron'!A2:G",name);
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

test('stable row identity requires explicit decisions when name-only or corrected',async()=>{
 const {empty,planPadron,applyOperation}=await import('../server/supabase/functions/muni360/domain.mjs');
 const actor={rol:'Dirección UGI',nombre:'Prueba',capabilities:{verDni:true,administrarPadron:true}};
 const rowId='11111111-1111-4111-8111-111111111111',otherId='22222222-2222-4222-8222-222222222222';
 const first={fila:2,filaId:rowId,apellido:'Pérez',nombre:'Ana',dni:'',categoria:'A',equipo:'General'};
 const sync=(state,rows,decisiones={})=>{const plan=planPadron(state,rows,decisiones);return applyOperation(state,{tipo:'PADRON_SYNC',rows,decisiones,hash:plan.hash,bajas:[]},actor,{idSecret:'test'});};
 const state=sync(empty(),[first]);const id=state.padron[0].id;
 assert.equal(state.padron[0].sheetRowId,rowId);
 const moved=sync(state,[{...first,categoria:'B'}]);assert.equal(moved.padron[0].id,id);assert.equal(moved.padron[0].categoria,'B');
 const corrected={...first,nombre:'Ana María'};let plan=planPadron(state,[corrected]);assert.equal(plan.conflictos.length,1);assert.equal(plan.items.length,0);
 assert.equal(sync(state,[corrected],{[rowId]:{action:'corregir'}}).padron[0].id,id);
 const other={...first,filaId:otherId,categoria:'C'};plan=planPadron(state,[other]);assert.equal(plan.conflictos.length,1);assert.equal(plan.items.length,0);
 const linked=sync(state,[other],{[otherId]:{action:'vincular',id}});assert.equal(linked.padron[0].id,id);assert.equal(linked.padron[0].sheetRowId,otherId);
 const separate=sync(state,[other],{[otherId]:{action:'nueva'}});assert.equal(separate.padron.length,2);assert.notEqual(separate.padron[1].id,id);
});
