// Deportes, Colonia y COYFD salen de una sola fuente (apps/muni360/source/portal/index.html).
// Estas pruebas fijan las decisiones de la unificación del 28/11/2026.
const {readPortal}=require('./helpers/portal-source.cjs');
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const BUILT={Deportes:'muni360/deportes/index.html',Colonia:'muni360/colonia/index.html',COYFD:'muni360/coyfd/index.html'};
function portal(file){
 const html=readPortal(file);
 const els=new Map([...html.matchAll(/id="([^"]+)"/g)].map(m=>[m[1],{value:'',innerHTML:'',textContent:'',disabled:false,classList:{add(){},remove(){},toggle(){}},addEventListener(){},setAttribute(){}}]));
 const saved=new Map(),storage={getItem:k=>saved.get(k)||null,setItem:(k,v)=>saved.set(k,v),removeItem:k=>saved.delete(k)};
 const c={document:{getElementById:id=>els.get(id),querySelectorAll:()=>[],addEventListener(){}},window:{addEventListener(){},history:{state:null,replaceState(){}}},localStorage:storage,sessionStorage:storage,navigator:{onLine:false},setInterval(){},setTimeout(){},clearTimeout(){},URLSearchParams,location:{search:'',hash:''},console};
 vm.createContext(c);vm.runInContext(fs.readFileSync('assets/scripts/muni360-time.js','utf8'),c);
 vm.runInContext([...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map(m=>m[1]).join('\n'),c);
 return {html,run:s=>vm.runInContext(s,c)};
}

test('hay una sola fuente para los tres portales',()=>{
 assert.ok(fs.existsSync('apps/muni360/source/portal/index.html'));
 for(const old of ['apps/muni360/source/deportes/index.html','apps/muni360/source/colonia/index.html'])assert.equal(fs.existsSync(old),false,old);
});

for(const [area,file] of Object.entries(BUILT)){
 test(area+': arranca en N (sin observar) y usa las etiquetas de su área',()=>{
  const p=portal(file),base=area!=='Deportes';
  assert.equal(p.run('PORTAL_MUNI.estadoInicial'),'N');
  assert.equal(p.run('areaActiva'),base?area:'Básquet Caballeros');
  const t=p.run('etiquetasArea()');
  assert.equal(t.unidades,base?'Grupos':'Equipos');
  assert.equal(t.unidad,base?'Grupo':'Equipo');
  assert.equal(p.run('PORTAL_MUNI.etiquetaSubgrupo'),base?'Subgrupo':'Equipo / Tira');
 });
 test(area+': borrador y observación de evaluación, matriz individual y sin Comparar',()=>{
  const {html}=portal(file);
  for(const needed of ['id="eval-observacion"','id="card-matriz-individual"','function guardarBorradorEvaluacion','function recuperarBorradorEvaluacion'])assert.ok(html.includes(needed),needed);
  assert.doesNotMatch(html,/data-tab="comparar"|id="tab-comparar"|renderComparacionPortal|data-portal-tab="comparar"/);
 });
 test(area+': sin la regla especial del profe que también es jugador',()=>{
  const {html}=portal(file);
  assert.doesNotMatch(html,/evaluadosPermitidos|excluirEvaluacion|card-matriz-individual'\)\.classList\.toggle\('hidden'/);
 });
}

test('comedor sólo en Colonia y presentes diarios sólo en Colonia y COYFD',()=>{
 const p=portal(BUILT.Deportes);
 const comida=Array.from(p.run('CATALOGO_MUNI360.filter(x=>x.tieneComida).map(x=>x.nombre)'));
 assert.deepEqual(comida,['Colonia']);
 assert.doesNotMatch(fs.readFileSync(BUILT.Deportes,'utf8'),/muni360-presence\.js/);
 for(const area of ['Colonia','COYFD'])assert.match(fs.readFileSync(BUILT[area],'utf8'),/muni360-presence\.js/);
 assert.match(fs.readFileSync('muni360/index.html','utf8'),/muni360-presence\.js/);
});

test('el servidor ya no excluye al profe de evaluar a un deportista vinculado',()=>{
 for(const f of ['domain.mjs','core.mjs','policy.mjs']){
  const src=fs.readFileSync('server/supabase/functions/muni360/'+f,'utf8');
  assert.doesNotMatch(src,/playerLinks|excluirEvaluacion|team-access\/player/,f);
 }
});
