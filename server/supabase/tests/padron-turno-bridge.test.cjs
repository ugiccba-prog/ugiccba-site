const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../tools/SheetsInstitucional.gs'),'utf8');

function contexto(){
 let reloj=0;const props={},leidas=[];
 const c={console,Date:{now:()=>reloj}};vm.createContext(c);vm.runInContext(source,c);
 c.actualizarStagingPadronUGI=t=>{leidas.push(t.activity);reloj+=100;};
 const almacen={getProperty:k=>props[k]??null,setProperty:(k,v)=>{props[k]=v;},deleteProperty:k=>{delete props[k];}};
 const targets=['A','B','C','D','E'].map(activity=>({activity}));
 return {props,leidas,pasada(cupo,lista=targets){leidas.length=0;c.leerPadronesPorTurnoUGI(lista,()=>{},almacen,reloj+cupo*100);return [...leidas];}};
}

test('si el tiempo no alcanza, la pasada siguiente empieza por las que quedaron afuera',()=>{
 const e=contexto();
 assert.deepEqual(e.pasada(3),['A','B','C']);assert.equal(e.props.UGI_PADRON_TURNO,'D');
 assert.deepEqual(e.pasada(3),['D','E','A']);assert.equal(e.props.UGI_PADRON_TURNO,'B');
 assert.deepEqual(e.pasada(5),['B','C','D','E','A']);assert.equal('UGI_PADRON_TURNO' in e.props,false);
 assert.deepEqual(e.pasada(5),['A','B','C','D','E']);
});

test('una pasada sin tiempo conserva el turno y una actividad retirada no lo traba',()=>{
 const e=contexto();
 e.pasada(2);
 assert.deepEqual(e.pasada(0),[]);assert.equal(e.props.UGI_PADRON_TURNO,'C');
 assert.deepEqual(e.pasada(5,[{activity:'A'},{activity:'B'}]),['A','B']);assert.equal('UGI_PADRON_TURNO' in e.props,false);
});
