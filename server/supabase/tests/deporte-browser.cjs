// Ensayo completo de un deporte con varias categorías y tiras, con datos INVENTADOS.
// Portal real (Deportes), Postgres en memoria (PGlite), Google simulado y el código real
// del puente (SheetsInstitucional.gs) para leer Equipos y CargaPadron. Sin Google ni
// Supabase reales y sin datos de personas reales.
//
//  0. El deporte no tiene Equipos habilitado (032): el puente sólo envía el padrón.
//  1. Dirección habilita Equipos: el puente crea la pestaña con los grupos existentes.
//  2. Coordinación arma la estructura (5 categorías, 8 tiras) y carga 42 personas.
//     Dirección revisa, vincula 3 identidades existentes y aplica.
//  3. Un Profe asignado a «Infantil · Roja» toma lista sin conexión.
//  4. Cambios de temporada en la planilla: renombre Roja → Verde, tira nueva Mini · C con
//     3 pases, Primera archivada (un pase y una baja), un alta, una fila con el nombre
//     anterior y una fila con un grupo que no existe (error que se corrige).
//  5. El Profe vuelve a tener conexión: la lista pendiente se guarda sola en el mismo grupo.
//  6. Vistas de Sheets: pestaña Asist · … renombrada en el lugar y «Nombre al registrar».
// Uso: MUNI360_CAPTURAS=/ruta node server/supabase/tests/deporte-browser.cjs
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict'),vm=require('node:vm'),crypto=require('node:crypto');
const {chromium}=require(process.env.MUNI360_PLAYWRIGHT_MODULE||'playwright');
const root=path.resolve(__dirname,'../../..'),capturas=process.env.MUNI360_CAPTURAS||'';
const mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.png':'image/png'};
let fixture,port;
const server=http.createServer(async(req,res)=>{
 try{
  const url=new URL(req.url,'http://localhost');
  if(url.pathname==='/api/backend'){
   let raw='';for await(const part of req)raw+=part;const d=JSON.parse(raw);
   let body,status=200;
   try{body={apiVersion:2,backendVersion:'supabase-1.0.0',...await fixture.call(d.idToken,d,d.path)};}
   catch(e){status=e.status||500;body={ok:false,apiVersion:2,backendVersion:'supabase-1.0.0',codigo:e.code||'SERVIDOR',error:e.message};}
   res.writeHead(status,{'Content-Type':'application/json'});return res.end(JSON.stringify(body));
  }
  if(url.pathname.endsWith('/assets/scripts/muni360-config.js')){res.writeHead(200,{'Content-Type':mime['.js']});return res.end('window.MUNI_CONFIG='+JSON.stringify({backend:'supabase',apiBaseUrl:'http://127.0.0.1:'+port+'/api/backend'})+';');}
  if(url.pathname.endsWith('/assets/scripts/muni360-google.js')){
   res.writeHead(200,{'Content-Type':mime['.js']});
   return res.end('('+fixture.mockGoogle.toString()+')();');
  }
  let name=decodeURIComponent(url.pathname).replace(/^\//,'');if(name.endsWith('/'))name+='index.html';
  const file=path.resolve(root,name),first=name.split('/')[0];
  if(!file.startsWith(root+path.sep)||!['muni360','assets','escudo-ccba.png'].includes(first)){res.writeHead(403);return res.end();}
  const bytes=fs.readFileSync(file);
  res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream'});res.end(bytes);
 }catch(error){res.writeHead(500,{'Content-Type':'application/json'});res.end(JSON.stringify({ok:false,error:error.message}));}
});
async function until(check,ms=20000){const end=Date.now()+ms;while(Date.now()<end){if(await check())return;await new Promise(r=>setTimeout(r,100));}throw Error('No se llegó a la condición esperada');}
const foto=async(page,nombre,opciones={})=>{if(!capturas)return;if(opciones.elemento)return page.locator(opciones.elemento).screenshot({path:path.join(capturas,nombre+'.png')});await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:path.join(capturas,nombre+'.png'),...opciones});};
const plain=v=>JSON.parse(JSON.stringify(v));

// Personas inventadas: combinaciones de nombres y apellidos de fantasía, sin DNI.
const NOMBRES=['Abril','Bruno','Ciro','Dante','Emma','Facu','Gael','Hilario','Iván','Joaquín','Kiara','Lautaro','Milo','Nahuel','Oriana','Pilar','Quique','Renzo','Santi','Teo','Uriel','Valen','Wanda','Ximena','Yamil','Zaira'];
const APELLIDOS=['Ficticio','Inventado','Ejemplo','Modelo','Simulado','Ensayo'];
let n=0;const persona=()=>{const i=n++;return {apellido:APELLIDOS[i%APELLIDOS.length],nombre:NOMBRES[Math.floor(i/APELLIDOS.length)%NOMBRES.length]};};

(async()=>{
 fixture=await import('./browser-fixture.mjs');
 const {db,rpc,call,areas}=fixture,DEP=areas[0],SHEET='SHEET_BASQUET_ENSAYO_000000000',q=async(t,p=[])=>(await db.query(t,p)).rows;
 for(const m of ['005_maintenance.sql','006_staging.sql','009_access_notifications.sql','012_weekly_coordinator_alerts.sql','016_direct_access.sql','017_archive_access.sql','021_staging_padron.sql','022_padron_full_read.sql','023_padron_snapshot.sql','024_personas_inscripciones.sql','025_evaluation_id_load.sql','026_padron_single_source_backup.sql','031_grupos.sql','032_equipos_habilitados.sql'])await db.exec(fs.readFileSync(path.join(__dirname,'../sql',m),'utf8'));
 await q("insert into mc_private.sheet_targets(activity,sheet_id) values($1,$2)",[DEP,SHEET]);
 const worker=(name,args)=>rpc(name,{p_secret:'worker-test',p_activity:DEP,p_sheet:SHEET,...args},'anon');
 const resultado={actividad:DEP};

 // El puente real (la copia publicada) para leer Equipos y CargaPadron.
 const puente={Utilities:{getUuid:()=>crypto.randomUUID()},console};vm.createContext(puente);vm.runInContext(fs.readFileSync(path.join(__dirname,'../tools/SheetsInstitucional.gs'),'utf8'),puente);
 // Planilla simulada: lo que Coordinación ve y edita (las columnas de avisos e ID las escribe el puente).
 const hoja={equipos:[],carga:[]};
 async function pasadaDelPuente(){
  const conf=await worker('mc_worker_grupos_config',{});let equipos=null;
  if(conf.habilitado){
   const r=plain(puente.filasEquiposUGI(hoja.equipos,conf.grupos));
   hoja.equipos=hoja.equipos.map((f,i)=>[f[0],f[1],f[2],r.avisos[i],r.ids[i]]).concat(r.agregar);
   equipos=r.staging;await worker('mc_worker_equipos',{p_rows:equipos});
  }
  const k=plain(puente.filasCargaPadronUGI(hoja.carga,equipos?{equipos,catalogo:conf.grupos}:null));
  hoja.carga=hoja.carga.map((f,i)=>[f[0],f[1],f[2],f[3],f[4],k.estados[i],k.ids[i]]);
  const batch=crypto.randomUUID(),hash=crypto.createHash('sha256').update(JSON.stringify(k.staging)).digest('base64url');
  // Mismo orden de argumentos que la firma de mc_worker_padron_batch.
  const lote=(accion,extra={})=>worker('mc_worker_padron_batch',{p_action:accion,p_batch:batch,p_total:null,p_offset:null,p_rows:null,p_hash:null,...extra});
  const begin=await lote('begin',{p_total:k.staging.length,p_hash:hash});
  if(!begin.unchanged){for(let i=0;i<k.staging.length;i+=500)await lote('part',{p_offset:i,p_rows:k.staging.slice(i,i+500)});await lote('finish');}
  return {habilitado:conf.habilitado,equipos};
 }
 const grupoId=async(g,t)=>(await q('select id from mc_private.grupos where activity=$1 and equipo_grupo=$2 and tira=$3',[DEP,g,t]))[0]?.id;
 const padron=async()=>(await q("select r.value as v from mc_private.records d cross join lateral jsonb_array_elements(d.data->'rows') r where d.activity=$1 and d.kind='padron'",[DEP])).map(r=>r.v);
 const porGrupo=async()=>{const out={};for(const p of await padron())if(p.activo!==false){const k=p.categoria+' · '+p.equipo;out[k]=(out[k]||0)+1;}return out;};

 // 0. Sin habilitar: el puente no toca Equipos.
 hoja.carga=[['Juan','ficticio','','Mini','A','',''],['Pedro','ficticio','','Mini','A','',''],['Otro','ficticio','','Mini','B','','']];
 let pasada=await pasadaDelPuente();
 assert.equal(pasada.habilitado,false);assert.deepEqual(hoja.equipos,[]);
 // 1. Dirección habilita Equipos para este deporte: la pestaña se crea con los grupos existentes.
 await q('update mc_private.activities set equipos_habilitado=true where name=$1',[DEP]);
 pasada=await pasadaDelPuente();
 assert.deepEqual(hoja.equipos.map(f=>[f[0],f[1],f[2]]),[['Mini','A','Activo'],['Mini','B','Activo']]);
 assert.ok(hoja.equipos.every(f=>/Fila restaurada/.test(f[3])&&f[4]));
 resultado.paso1='Equipos creada con Mini · A y Mini · B (los grupos que ya existían)';

 // 2. Coordinación arma la estructura y carga el padrón.
 const estructura=[['Mini','A',6],['Mini','B',5],['Infantil','Azul',6],['Infantil','Roja',6],['Cadetes','',6],['Juveniles','A',6],['Juveniles','B',5],['Primera','',2]];
 hoja.equipos=hoja.equipos.map(f=>[f[0],f[1],f[2],'',f[4]]).concat(estructura.slice(2).map(([g,t])=>[g,t,'Activo','','']));
 for(const [g,t,cant] of estructura)for(let i=0;i<cant;i++){const p=persona();hoja.carga.push([p.apellido,p.nombre,'',g,t,'','']);}
 pasada=await pasadaDelPuente();
 resultado.avisosEquipos=hoja.equipos.map(f=>f[0]+' · '+(f[1]||'General')+': '+f[3]);
 assert.equal(hoja.equipos.filter(f=>/^Nuevo/.test(f[3])).length,6);

 await new Promise(r=>server.listen(0,'127.0.0.1',r));port=server.address().port;
 const browser=await chromium.launch({headless:true,...(process.env.MUNI360_BROWSER_PATH?{executablePath:process.env.MUNI360_BROWSER_PATH}:{})}),errores=[];
 const abrir=async(qa,ancho,alto)=>{const ctx=await browser.newContext({viewport:{width:ancho,height:alto}}),page=await ctx.newPage();await page.route('**/*',r=>new URL(r.request().url()).hostname==='127.0.0.1'?r.continue():r.abort());page.on('pageerror',e=>errores.push(qa+': '+e.message));const dialogos=[];page.on('dialog',d=>{dialogos.push(d.message());d.accept();});await page.goto('http://127.0.0.1:'+port+'/muni360/deportes/?qa='+qa);await page.locator('#app-screen').waitFor({state:'visible'});return {ctx,page,dialogos};};
 const revisar=async(page)=>{if(await page.locator('#portal-menu').isVisible())await page.locator('#portal-menu').click();await page.locator('[data-tab="padron"]').click();await page.locator('#importar-sheets').click();await page.locator('#padron-sheets').waitFor({state:'visible'});};
 try{
  const dir=await abrir('owner',1280,900);
  await revisar(dir.page);
  // La primera revisión tarda a propósito para verificar el bloqueo de los controles.
  let liberarRevision;
  const esperaRevision=new Promise(resolve=>{liberarRevision=resolve;});
  const demorarRevision=async route=>{
   const request=route.request().postDataJSON();
   if(request.path==='/api/padron/preview'&&Object.keys(request.decisiones||{}).length===1)await esperaRevision;
   await route.fallback();
  };
  await dir.page.route('**/api/backend',demorarRevision);
  let primeraDecision=true;
  while(await dir.page.locator('[data-identidad]').count()){
   const primero=dir.page.locator('[data-identidad]').first();
   const id=await primero.getAttribute('data-identidad');
   const sel=dir.page.locator(`[data-identidad="${id}"]`);
   const opcion=await sel.locator('option[value^="vincular:"]').first().getAttribute('value');
   await sel.selectOption(opcion);
   if(primeraDecision){
    try{
     assert.equal(await sel.isDisabled(),true,'la revisión en curso bloquea las decisiones');
     assert.equal(await dir.page.locator('#padron-sheets-aplicar').isDisabled(),true,'la vista pendiente no se puede aplicar');
    }finally{liberarRevision();}
    primeraDecision=false;
   }
   await sel.waitFor({state:'detached'});
  }
  await dir.page.unroute('**/api/backend',demorarRevision);
  const texto1=await dir.page.locator('#padron-sheets-body').innerText();
  for(const esperado of ['Equipos nuevos (6)','Infantil · Roja','Cadetes · General','Primera · General','Altas (42)'])assert.ok(texto1.includes(esperado),'Falta: '+esperado+'\n'+texto1);
  await foto(dir.page,'deporte-01-primera-carga',{elemento:'#padron-sheets'});
  await dir.page.locator('#padron-sheets-aplicar').click();await until(async()=>!(await dir.page.locator('#padron-sheets').isVisible()));
  resultado.paso2={grupos:(await q('select count(*)::int as n from mc_private.grupos where activity=$1',[DEP]))[0].n,personasPorGrupo:await porGrupo()};
  assert.equal(resultado.paso2.grupos,8);assert.equal(Object.values(resultado.paso2.personasPorGrupo).reduce((a,b)=>a+b,0),45);

  // 3. El Profe ya tenía Mini · A y Mini · B; Dirección le asigna además Infantil · Roja.
  const roja=await grupoId('Infantil','Roja');
  const lista=await call('owner',{deporte:DEP},'/api/team-access/list'),profeRev=lista.teachers.find(t=>t.uid==='teacher').revision;
  await call('owner',{deporte:DEP,team:{categoria:'Infantil',equipo:'Roja'},changes:[{uid:'teacher',revision:profeRev,assigned:true}]},'/api/team-access/save-team');
  const profe=await abrir('profe',390,844);
  await profe.page.locator('#sel-categoria option').nth(1).waitFor({state:'attached'});
  resultado.categoriasDelProfeAntes=(await profe.page.locator('#sel-categoria option').allTextContents()).slice(1);
  await profe.page.locator('#sel-categoria').selectOption('Infantil');await profe.page.locator('#sel-equipo').selectOption('Roja');
  await profe.page.locator('#lista-asist .asist-row').first().waitFor();
  await profe.ctx.setOffline(true);
  for(const b of await profe.page.locator('#lista-asist [data-e="P"]').all())await b.click();
  for(const b of await profe.page.locator('#lista-asist [data-sem="V"]').all())await b.click();
  await until(async()=>await profe.page.evaluate(()=>syncClient.queue.length>0));
  await foto(profe.page,'deporte-02-profe-sin-conexion-infantil-roja');

  // 4. Cambios de temporada en la planilla.
  const fila=(g,t)=>hoja.carga.findIndex(f=>f[3]===g&&f[4]===t);
  hoja.equipos=hoja.equipos.map(f=>f[0]==='Infantil'&&f[1]==='Roja'?['Infantil','Verde',f[2],f[3],f[4]]:f[0]==='Primera'?[f[0],f[1],'Archivado',f[3],f[4]]:f).concat([['Mini','C','Activo','','']]);
  // Infantil · Roja → Verde: todas las filas se actualizan menos una (queda con el nombre anterior).
  hoja.carga.filter(f=>f[3]==='Infantil'&&f[4]==='Roja').slice(1).forEach(f=>{f[4]='Verde';});
  // Tres personas de Mini · A pasan a Mini · C.
  hoja.carga.filter(f=>f[3]==='Mini'&&f[4]==='A').slice(-3).forEach(f=>{f[4]='C';});
  // Primera se archiva: una persona pasa a Juveniles · A y la otra deja de figurar (baja).
  const primera=hoja.carga.filter(f=>f[3]==='Primera'),bajaNombre=primera[1][0]+' '+primera[1][1];
  primera[0][3]='Juveniles';primera[0][4]='A';hoja.carga.splice(hoja.carga.indexOf(primera[1]),1);
  // Un alta en Cadetes y una fila con un grupo que no existe en Equipos.
  const alta=persona(),malaPersona=persona();hoja.carga.push([alta.apellido,alta.nombre,'','Cadetes','','',''],[malaPersona.apellido,malaPersona.nombre,'','Sub 20','','','']);
  await pasadaDelPuente();
  resultado.estadoCargaPadron=hoja.carga.filter(f=>!/^Listo/.test(f[5])).map(f=>f[0]+' '+f[1]+' · '+f[3]+' · '+(f[4]||'General')+': '+f[5]);
  await revisar(dir.page);
  let texto=await dir.page.locator('#padron-sheets-body').innerText();
  assert.ok(texto.includes('Sub 20 · General» no está en la pestaña Equipos'),texto);assert.ok(texto.includes('No se proponen bajas'),texto);assert.ok(texto.includes('primero corregí las filas con errores'),texto);
  await foto(dir.page,'deporte-03-revision-con-error',{elemento:'#padron-sheets'});
  await dir.page.locator('#padron-sheets-cerrar').click();
  // Coordinación corrige la fila: la persona va a Juveniles · B.
  hoja.carga[hoja.carga.length-1][3]='Juveniles';hoja.carga[hoja.carga.length-1][4]='B';
  await pasadaDelPuente();
  await revisar(dir.page);
  texto=await dir.page.locator('#padron-sheets-body').innerText();
  for(const esperado of ['Equipos nuevos (1)','Mini · C','Infantil · Roja → Infantil · Verde','Se archivan (1)','Primera · General · requiere confirmar 1 baja(s)','Filas con el nombre anterior','Pasan a otro equipo (4)','Altas (2)','Bajas propuestas'])assert.ok(texto.includes(esperado),'Falta: '+esperado+'\n'+texto);
  await dir.page.locator('[data-baja]').first().check();
  await foto(dir.page,'deporte-04-revision-temporada',{elemento:'#padron-sheets'});
  await dir.page.locator('#padron-sheets-aplicar').click();await until(async()=>!(await dir.page.locator('#padron-sheets').isVisible()));
  resultado.confirmacion=dir.dialogos.at(-1);
  const verde=await grupoId('Infantil','Verde'),archivada=(await q("select estado from mc_private.grupos where activity=$1 and equipo_grupo='Primera'",[DEP]))[0].estado;
  assert.equal(verde,roja);assert.equal(archivada,'archivado');assert.equal(await grupoId('Infantil','Roja'),undefined);
  const baja=(await padron()).find(p=>p.jugador===bajaNombre);assert.equal(baja.activo,false);
  resultado.paso4={mismoIdRojaVerde:verde===roja,primera:archivada,baja:bajaNombre+' (inactiva, conserva su historial)',grupos:(await q('select equipo_grupo,tira,estado from mc_private.grupos where activity=$1 order by equipo_grupo,tira',[DEP])).map(g=>g.equipo_grupo+' · '+g.tira+(g.estado==='archivado'?' (archivado)':'')),personasPorGrupo:await porGrupo()};
  assert.equal(Object.values(resultado.paso4.personasPorGrupo).reduce((a,b)=>a+b,0),46);

  // 5. El Profe recupera la conexión: la lista hecha con «Infantil · Roja» se guarda sola en Verde.
  await profe.ctx.setOffline(false);await profe.page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await until(async()=>await profe.page.evaluate(()=>syncClient.queue.length===0||Boolean(syncClient.queue[0].error)));
  resultado.reintentoAutomatico=await profe.page.evaluate(()=>syncClient.queue[0]?.error||'guardada sola');
  assert.equal(resultado.reintentoAutomatico,'guardada sola');
  const asis=(await q("select r.value as v from mc_private.records d cross join lateral jsonb_array_elements(d.data->'rows') r where d.activity=$1 and d.kind='asistencia'",[DEP])).map(r=>r.v);
  assert.ok(asis.length===6&&asis.every(r=>r.grupoId===roja&&r.equipo==='Verde'&&r.nombreRegistro?.equipo==='Roja'),JSON.stringify(asis));
  await profe.page.reload();await profe.page.locator('#app-screen').waitFor({state:'visible'});await profe.page.locator('#sel-categoria option').nth(1).waitFor({state:'attached'});
  resultado.categoriasDelProfeDespues=(await profe.page.locator('#sel-categoria option').allTextContents()).slice(1);
  await profe.page.locator('#sel-categoria').selectOption('Infantil');
  resultado.tirasInfantilDelProfe=(await profe.page.locator('#sel-equipo option').allTextContents()).slice(1);
  await foto(profe.page,'deporte-05-profe-reconectado');

  // 6. Vistas de Sheets con el código real del puente.
  const estado=await rpc('mc_service',{p_action:'load',p:{uid:'owner',activity:DEP,scope:'dashboard'}});
  const tablas=puente.tablasAsistenciaHorizontalUGI({padron:estado.state.padron,asistencia:estado.state.asistencia},DEP),porId=plain(tablas.gruposAsist);
  assert.equal(porId[roja],'Asist · Infantil · Verde');
  const pedidos=[];vm.runInContext('Sheets={Spreadsheets:{get:function(){return {sheets:__pestanas};},batchUpdate:function(b){__pedidos.push.apply(__pedidos,b.requests);}}};',Object.assign(puente,{__pestanas:[{properties:{sheetId:31,title:'Asist · Infantil · Roja'},developerMetadata:[{metadataKey:'muni360.grupoId',metadataValue:roja}]}],__pedidos:pedidos}));
  puente.pestanasAsistPorGrupoUGI('sheet',{[roja]:porId[roja]});
  assert.deepEqual(plain(pedidos[0]),{updateSheetProperties:{properties:{sheetId:31,title:'Asist · Infantil · Verde'},fields:'title'}});
  resultado.pestanaAsist='«Asist · Infantil · Roja» se renombra en el lugar a «Asist · Infantil · Verde» (mismo grupoId)';
  resultado.nombreAlRegistrar=[...new Set(asis.map(r=>puente.nombreRegistroUGI(r)))];
  assert.deepEqual(resultado.nombreAlRegistrar,['Infantil · Roja']);
  resultado.historialDeGrupos=(await q("select tipo,count(*)::int as n from mc_private.grupos_historial where activity=$1 group by tipo order by tipo",[DEP])).map(r=>r.tipo+': '+r.n);
  assert.deepEqual(errores,[]);
  console.log(JSON.stringify({ok:true,...resultado},null,2));
 }finally{await browser.close();server.close();}
})().catch(error=>{console.error(error);process.exit(1);});
