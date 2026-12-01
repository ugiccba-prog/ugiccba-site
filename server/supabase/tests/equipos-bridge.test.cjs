// Puente de Sheets: pestaña Equipos, avisos de CargaPadron y pestañas Asist · … por ID. Datos ficticios.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto');
const read=f=>fs.readFileSync('server/supabase/tools/'+f,'utf8').replace(/\r\n/g,'\n');
const equipos=read('Equipos.gs'),horizontal=read('AsistenciaHorizontal.gs'),carga=read('CargaPadron.gs');
const plain=v=>JSON.parse(JSON.stringify(v));
function load(extra={}){let n=0;const c={Utilities:{getUuid:()=>'e0000000-0000-4000-8000-'+String(++n).padStart(12,'0')},Session:{getEffectiveUser:()=>({getEmail:()=> 'owner@example.com'})},...extra};vm.createContext(c);vm.runInContext(equipos+'\n'+carga+'\n'+horizontal,c);return c;}
const ID1='a1111111-1111-4111-8111-111111111111',ID2='a2222222-2222-4222-8222-222222222222',ID3='a3333333-3333-4333-8333-333333333333';
const catalogo=[{id:ID1,equipoGrupo:'Sub-13',tira:'A',estado:'activo',anteriores:[]},{id:ID2,equipoGrupo:'Sub-13',tira:'B',estado:'activo',anteriores:[]},{id:ID3,equipoGrupo:'Sub-15',tira:'General',estado:'archivado',anteriores:[{equipoGrupo:'Sub 15',tira:'Única'}]}];

test('Equipos: avisos de altas, renombres, archivos y filas restauradas; los IDs los pone el puente',()=>{
 const c=load(),r=plain(c.filasEquiposUGI([
  ['Sub-13','Azul','Activo','',ID1],      // renombre pendiente
  ['Sub-13','B','Archivado','',ID2],      // archivo pendiente
  ['Sub-17','','','',''],                 // nuevo (ID nuevo, tira General)
  ['','','','',''],
  ['sub 17','general','Activo','','']     // repetido sin distinguir mayúsculas ni signos
 ],catalogo));
 assert.deepEqual(r.ids,[ID1,ID2,'e0000000-0000-4000-8000-000000000001','','e0000000-0000-4000-8000-000000000002']);
 assert.match(r.avisos[0],/renombre \(antes «Sub-13 · A»\)/);assert.match(r.avisos[1],/archivo/);assert.match(r.avisos[2],/^Nuevo:/);assert.equal(r.avisos[3],'');assert.match(r.avisos[4],/Nombre repetido \(fila 4\)/);
 // Sub-15 no está en la hoja: no se borra, se restaura con su ID.
 assert.deepEqual(r.agregar,[['Sub-15','General','Archivado','Fila restaurada: los equipos/grupos no se borran. Para dejar de usarlo, poné Estado Archivado.',ID3]]);
 assert.deepEqual(r.staging.map(s=>[s.fila,s.grupoId,s.equipoGrupo,s.tira,s.estado]),[[2,ID1,'Sub-13','Azul','Activo'],[3,ID2,'Sub-13','B','Archivado'],[4,'e0000000-0000-4000-8000-000000000001','Sub-17','General','Activo'],[6,'e0000000-0000-4000-8000-000000000002','sub 17','general','Activo'],[7,ID3,'Sub-15','General','Archivado']]);
});
test('Equipos: una fila copiada con el ID oculto pasa a ser un grupo nuevo; una fila reescrita recupera su ID',()=>{
 const c=load(),r=plain(c.filasEquiposUGI([['Sub-13','A','Activo','',ID1],['Sub-13','C','Activo','',ID1],['Sub-13','B','Activo','','']],catalogo.slice(0,2)));
 assert.deepEqual(r.ids,[ID1,'e0000000-0000-4000-8000-000000000001',ID2]);assert.match(r.avisos[1],/Nuevo \(copiado de otra fila\)/);assert.equal(r.avisos[2],'Al día.');
 const ambas=plain(c.filasEquiposUGI([['Sub-13','X','Activo','',ID1],['Sub-13','Y','Activo','',ID1]],catalogo.slice(0,1)));
 assert.ok(ambas.avisos.every(a=>/mismo identificador/.test(a)));
});
test('CargaPadron: avisa nombre anterior (mismo grupo), grupo archivado o fuera de Equipos',()=>{
 const c=load(),eq=[{grupoId:ID1,equipoGrupo:'Sub-13',tira:'Azul',estado:'Activo'},{grupoId:ID3,equipoGrupo:'Sub-15',tira:'General',estado:'Archivado'}];
 const r=plain(c.filasCargaPadronUGI([['Ficticia','Ana','','Sub-13','A'],['Ficticio','Beto','','Sub-13','Azul'],['Ficticia','Caro','','Sub-15',''],['Ficticia','Eva','','Mini','Única'],['Ficticio','Fede','','Sub 15','Única']],{equipos:eq,catalogo}));
 assert.deepEqual(r.estados,['Nombre anterior: elegí «Sub-13 · Azul» (se toma como el mismo grupo)','Listo para revisar en Muni360','Equipo/grupo archivado: elegí otro en Equipo/Grupo','Elegí un equipo/grupo de la pestaña Equipos','Nombre anterior: elegí «Sub-15 · General» (se toma como el mismo grupo)']);
 assert.deepEqual(plain(c.filasCargaPadronUGI([['Ficticia','Ana','','Cualquiera','A']])).estados,['Listo para revisar en Muni360']);
});
test('Equipos: la pestaña, la hoja de listas y los desplegables dependientes se crean una sola vez',()=>{
 const tabs=[{properties:{title:'CargaPadron',sheetId:7}}],batches=[],updates=[];let marca='';
 const Sheets={Spreadsheets:{get:(s,o)=>o&&o.fields==='properties.locale'?{properties:{locale:'es_AR'}}:({sheets:tabs}),batchUpdate:b=>{batches.push(b);b.requests.filter(r=>r.addSheet).forEach((r,i)=>tabs.push({properties:{...r.addSheet.properties,sheetId:100+tabs.length}}));},
  Values:{get:(s,range)=>({values:range.includes('B1')?[[marca]]:range.endsWith('!A2')?[['6 y 7 años']]:[[]]}),update:(b,s,range)=>{updates.push([range,b.values]);if(range.startsWith("'_ListasMuni360'"))marca=b.values[0][1];}}}};
 const c=load({Sheets});
 assert.equal(c.prepararEquiposUGI('sheet'),true);
 const reqs=batches.flatMap(b=>b.requests);
 assert.ok(reqs.some(r=>r.addSheet?.properties.title==='Equipos'));assert.ok(reqs.some(r=>r.addSheet?.properties.title==='_ListasMuni360'&&r.addSheet.properties.hidden));
 assert.ok(reqs.some(r=>r.addProtectedRange?.protectedRange.description==='Muni360 Avisos e ID - no editar'&&r.addProtectedRange.protectedRange.range.startColumnIndex===3));
 const dv=reqs.filter(r=>r.setDataValidation?.range.sheetId===7);
 assert.equal(dv.length,501);assert.match(dv[0].setDataValidation.rule.condition.values[0].userEnteredValue,/_ListasMuni360'!\$A\$2:\$A\$501/);
 assert.match(dv[1].setDataValidation.rule.condition.values[0].userEnteredValue,/\$C\$2:\$Z\$2/);
 assert.deepEqual(plain(updates.find(u=>u[0]==="'Equipos'!A1:E1")[1]),[['Equipo/Grupo','Tira/Subgrupo','Estado','Avisos','ID']]);
 const formulas=updates.find(u=>u[0].startsWith("'_ListasMuni360'"))[1];
 // Planilla en es_AR: el separador de argumentos es «;» (con «,» Sheets devuelve #ERROR!).
 assert.match(formulas[1][0],/FILTER\(Equipos!\$A\$2:\$A;Equipos!/);assert.ok(!/,/.test(formulas[1][2].replace(/"[^"]*"/g,'')));
 assert.equal(c.separadorFormulasUGI('en_US'),',');assert.equal(c.separadorFormulasUGI('es_AR'),';');assert.equal(c.separadorFormulasUGI('es_MX'),',');assert.match(formulas[1][2],/Equipos!\$A\$2:\$A=CargaPadron!\$D2/);assert.match(formulas[1][2],/<>"Archivado"/);
 batches.length=0;assert.equal(c.prepararEquiposUGI('sheet'),false);assert.equal(batches.length,0);
});
test('Asist · …: un renombre cambia el título de la misma pestaña; las pestañas sin ID se marcan',()=>{
 const c0=load(),tables=c0.tablasAsistenciaHorizontalUGI({padron:[{id:'p1',jugador:'Ficticia Ana',categoria:'Sub-13',equipo:'Azul',grupoId:ID1},{id:'p2',jugador:'Ficticio Beto',categoria:'Sub-13',equipo:'B',grupoId:ID2}],
  asistencia:[{jugadorId:'p1',jugador:'Ficticia Ana',fecha:'2026-11-20',estado:'P',categoria:'Sub-13',equipo:'Azul',grupoId:ID1,nombreRegistro:{categoria:'Sub-13',equipo:'A'}}]},'Básquet');
 assert.deepEqual(plain(tables.gruposAsist),{[ID1]:'Asist · Sub-13 · Azul',[ID2]:'Asist · Sub-13 · B'});
 assert.deepEqual(plain(tables)['Asist · Sub-13 · Azul'],[['Jugador','20/11/2026'],['Ficticia Ana','P'],['Total presentes',1]]);
 const reqs=[],sheets=[{properties:{sheetId:11,title:'Asist · Sub-13 · A'},developerMetadata:[{metadataKey:'muni360.grupoId',metadataValue:ID1}]},{properties:{sheetId:12,title:'Asist · Sub-13 · B'}}];
 const c=load({Sheets:{Spreadsheets:{get:()=>({sheets}),batchUpdate:b=>reqs.push(...b.requests)}}});
 assert.equal(c.pestanasAsistPorGrupoUGI('sheet',plain(tables.gruposAsist)),2);
 assert.deepEqual(plain(reqs),[{updateSheetProperties:{properties:{sheetId:11,title:'Asist · Sub-13 · Azul'},fields:'title'}},{createDeveloperMetadata:{developerMetadata:{metadataKey:'muni360.grupoId',metadataValue:ID2,location:{sheetId:12},visibility:'DOCUMENT'}}}]);
});
test('los dos puentes incluyen exactamente Equipos, CargaPadron y Asist · … probados, y la columna Nombre al registrar',()=>{
 for(const file of ['SheetsInstitucional.gs','SheetsCompleto.gs']){
  const text=read(file);
  assert.ok(text.includes(equipos.trim()));assert.ok(text.includes(horizontal.slice(horizontal.indexOf('function tablasAsistenciaHorizontalUGI')).trim()));
  assert.match(text,/pestanasAsistPorGrupoUGI\(sheet,tables.gruposAsist\);\n   var meta=/);assert.match(text,/rpc\('mc_worker_equipos'/);
  assert.match(text,/'Semáforo \(lectura\)'\]\.concat\(name==='Colonia'\?\['Almuerzo \(lectura\)'\]:\[\],\['Nombre al registrar'\]\)/);
 }
});
test('puente sin la migración 032: lee Equipos sólo en Colonia, antes que CargaPadron, y escribe IDs, avisos y estados',()=>{
 const calls=[],updates=[];
 const values={"'Equipos'!A2:E":[['Sub-13','Azul','Activo','',ID1],['Sub-17','','','','']],"'CargaPadron'!A1:G1":[['Apellido','Nombre','DNI','Equipo/Grupo','Tira/Subgrupo','Estado','ID fila']],"'CargaPadron'!A2:G":[['Ficticia','Ana','','Sub-13','A','','f0000000-0000-4000-8000-000000000001']]};
 const Sheets={Spreadsheets:{get:()=>({sheets:['CargaPadron','Equipos','_ListasMuni360'].map((title,i)=>({properties:{title,sheetId:i}}))}),batchUpdate(){throw Error('no debería preparar');},
  Values:{get:()=>({values:[['muni360-listas-v2']]}),batchGet:(s,{ranges})=>({valueRanges:ranges.map(r=>({values:values[r]||[]}))}),update:(b,s,range)=>updates.push([range,JSON.parse(JSON.stringify(b.values))])}}};
 const c=load({Sheets,console:{error:m=>{throw Error(m);}},Utilities:{getUuid:()=>'e0000000-0000-4000-8000-000000000009',base64EncodeWebSafe:s=>Buffer.from(s).toString('base64url'),computeDigest:(_,s)=>crypto.createHash('sha256').update(s).digest(),DigestAlgorithm:{SHA_256:'sha256'}}});
 const rpc=(name,args)=>{calls.push([name,args.p_action||'',JSON.parse(JSON.stringify(args.p_rows||null))]);if(name==='mc_worker_grupos_config')throw Error('El puente no confirmó mc_worker_grupos_config');return name==='mc_worker_grupos'?catalogo.slice(0,1):name==='mc_worker_equipos'?{ok:true}:args.p_action==='begin'?{ok:true,unchanged:false}:{ok:true,rows:(args.p_rows||[{}]).length};};
 c.actualizarStagingPadronUGI({activity:'Colonia',sheet_id:'SHEET'},rpc,{});
 assert.deepEqual(calls.map(x=>x[0]+(x[1]?':'+x[1]:'')),['mc_worker_grupos_config','mc_worker_grupos','mc_worker_equipos','mc_worker_padron_batch:begin','mc_worker_padron_batch:part','mc_worker_padron_batch:finish']);
 assert.deepEqual(calls[2][2].map(r=>[r.grupoId,r.equipoGrupo,r.tira]),[[ID1,'Sub-13','Azul'],['e0000000-0000-4000-8000-000000000009','Sub-17','General']]);
 assert.deepEqual(updates.find(u=>u[0]==="'Equipos'!E2:E3")[1],[[ID1],['e0000000-0000-4000-8000-000000000009']]);
 assert.match(updates.find(u=>u[0]==="'Equipos'!D2:D3")[1][0][0],/renombre \(antes «Sub-13 · A»\)/);
 assert.deepEqual(updates.find(u=>u[0]==="'CargaPadron'!F2:F2")[1],[['Nombre anterior: elegí «Sub-13 · Azul» (se toma como el mismo grupo)']]);
 calls.length=0;
 c.actualizarStagingPadronUGI({activity:'Básquet',sheet_id:'SHEET'},rpc,{});
 assert.deepEqual(calls.map(x=>x[0]),['mc_worker_grupos_config',...Array(3).fill('mc_worker_padron_batch')]);
});
test('puente con la migración 032: la habilitación por actividad sale de la base, no del nombre',()=>{
 const calls=[],habilitadas={'Básquet':true,'Colonia':false};
 const values={"'Equipos'!A2:E":[['Sub-13','A','Activo','',ID1]],"'CargaPadron'!A1:G1":[['Apellido','Nombre','DNI','Equipo/Grupo','Tira/Subgrupo','Estado','ID fila']],"'CargaPadron'!A2:G":[]};
 const Sheets={Spreadsheets:{get:()=>({sheets:['CargaPadron','Equipos','_ListasMuni360'].map((title,i)=>({properties:{title,sheetId:i}}))}),batchUpdate(){throw Error('no debería preparar');},
  Values:{get:()=>({values:[['muni360-listas-v2']]}),batchGet:(s,{ranges})=>({valueRanges:ranges.map(r=>({values:values[r]||[]}))}),update:()=>{}}}};
 const c=load({Sheets,console:{error:m=>{throw Error(m);}},Utilities:{getUuid:()=>'e0000000-0000-4000-8000-000000000009',base64EncodeWebSafe:s=>Buffer.from(s).toString('base64url'),computeDigest:(_,s)=>crypto.createHash('sha256').update(s).digest(),DigestAlgorithm:{SHA_256:'sha256'}}});
 const rpc=(name,args)=>{calls.push(name);if(name==='mc_worker_grupos_config')return {habilitado:habilitadas[args.p_activity],grupos:habilitadas[args.p_activity]?catalogo.slice(0,1):[]};if(name==='mc_worker_grupos')throw Error('no debería usar la regla anterior');return name==='mc_worker_equipos'?{ok:true}:args.p_action==='begin'?{ok:true,unchanged:false}:{ok:true,rows:(args.p_rows||[]).length};};
 c.actualizarStagingPadronUGI({activity:'Básquet',sheet_id:'SHEET'},rpc,{});
 assert.deepEqual(calls,['mc_worker_grupos_config','mc_worker_equipos','mc_worker_padron_batch','mc_worker_padron_batch']);
 calls.length=0;c.actualizarStagingPadronUGI({activity:'Colonia',sheet_id:'SHEET'},rpc,{});
 assert.deepEqual(calls,['mc_worker_grupos_config','mc_worker_padron_batch','mc_worker_padron_batch']);
});
