// Vista previa del circuito de equipos/grupos en Colonia con el portal real, Postgres en
// memoria (PGlite) y Google simulado. Datos ficticios; sin Google ni Supabase reales.
//  1. Un Profe toma lista sin conexión con el nombre vigente del grupo («Mini · A»).
//  2. Coordinación organiza la pestaña Equipos (renombra, agrega un grupo) y CargaPadron
//     (una fila queda con el nombre anterior, otra pasa al grupo nuevo, un alta).
//  3. Dirección/Coordinación revisa y aplica desde «Revisar padrón desde Sheets».
//  4. El Profe recupera la conexión: la lista pendiente se guarda sola en el mismo grupo.
// Uso: MUNI360_CAPTURAS=/ruta node server/supabase/tests/grupos-browser.cjs
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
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
   // Mismo Google simulado que browser-flow.cjs (plantilla evaluada).
   const plantilla=fs.readFileSync(path.join(__dirname,'browser-flow.cjs'),'utf8').match(/return res\.end\(`(\(function\(\)\{const owner=[\s\S]*?)`\);\n/)[1];
   return res.end(new Function('return `'+plantilla+'`;')());
  }
  let name=decodeURIComponent(url.pathname).replace(/^\//,'');if(name.endsWith('/'))name+='index.html';
  const file=path.resolve(root,name),first=name.split('/')[0];
  if(!file.startsWith(root+path.sep)||!['muni360','assets','escudo-ccba.png'].includes(first)){res.writeHead(403);return res.end();}
  res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream'});res.end(fs.readFileSync(file));
 }catch(error){res.writeHead(500,{'Content-Type':'application/json'});res.end(JSON.stringify({ok:false,error:error.message}));}
});
async function until(check,ms=15000){const end=Date.now()+ms;while(Date.now()<end){if(await check())return;await new Promise(r=>setTimeout(r,100));}throw Error('No se llegó a la condición esperada');}
const foto=async(page,nombre,opciones={})=>{if(!capturas)return;if(opciones.elemento)return page.locator(opciones.elemento).screenshot({path:path.join(capturas,nombre+'.png')});await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:path.join(capturas,nombre+'.png'),...opciones});};
(async()=>{
 process.env.MUNI360_TEST_COYFD='1';
 fixture=await import('./browser-fixture.mjs');
 const {db,rpc,call}=fixture,COL='Colonia',q=async(t,p=[])=>(await db.query(t,p)).rows;
 for(const m of ['005_maintenance.sql','006_staging.sql','009_access_notifications.sql','012_weekly_coordinator_alerts.sql','016_direct_access.sql','017_archive_access.sql','021_staging_padron.sql','022_padron_full_read.sql','023_padron_snapshot.sql','024_personas_inscripciones.sql','025_evaluation_id_load.sql','026_padron_single_source_backup.sql','031_grupos.sql','032_equipos_habilitados.sql'])await db.exec(fs.readFileSync(path.join(__dirname,'../sql',m),'utf8'));
 await q("insert into mc_private.sheet_targets(activity,sheet_id) values($1,'SHEET_COLONIA_VISTA_PREVIA_000')",[COL]);
 const worker=(name,args)=>rpc(name,{p_secret:'worker-test',p_activity:COL,p_sheet:'SHEET_COLONIA_VISTA_PREVIA_000',...args},'anon');
 const setCarga=rows=>db.query('insert into mc_private.staging(activity,rows,ready,updated_at,snapshot_revision) values($1,$2,true,now(),1) on conflict(activity) do update set rows=excluded.rows,ready=true,updated_at=now(),snapshot_revision=mc_private.staging.snapshot_revision+1',[COL,JSON.stringify(rows.map((r,i)=>({fila:i+2,dni:'',...r})))]);
 const filaId=n=>'f0000000-0000-4000-8000-00000000000'+n;
 // Vinculación inicial de las filas de CargaPadron con las personas (como en el primer uso).
 const catalogo=await worker('mc_worker_grupos',{}),idA=catalogo.find(g=>g.tira==='A').id,idB=catalogo.find(g=>g.tira==='B').id;
 await worker('mc_worker_equipos',{p_rows:catalogo.map((g,i)=>({fila:i+2,grupoId:g.id,equipoGrupo:g.equipoGrupo,tira:g.tira,estado:'Activo'}))});
 const persona=(n,apellido,nombre,categoria,equipo)=>({filaId:filaId(n),apellido,nombre,categoria,equipo});
 await q("update mc_private.records set data=jsonb_set(data,'{rows}',(select jsonb_agg(r||jsonb_build_object('apellido',split_part(r->>'jugador',' ',1),'nombre',split_part(r->>'jugador',' ',2))) from jsonb_array_elements(data->'rows') r)) where activity=$1 and kind='padron'",[COL]);
 await setCarga([persona(1,'Juan','ficticio','Mini','A'),persona(2,'Pedro','ficticio','Mini','A'),persona(3,'Otro','ficticio','Mini','B')]);
 const decisiones={[filaId(1)]:{action:'vincular',id:'p1'},[filaId(2)]:{action:'vincular',id:'p2'},[filaId(3)]:{action:'vincular',id:'p3'}};
 const me=async uid=>(await call(uid,{},'/api/me')).profile.version;
 let pv=await call('owner',{deporte:COL,decisiones},'/api/padron/preview');
 await call('owner',{tipo:'PADRON_SYNC',deporte:COL,requestId:'vinculacion-inicial-colonia-0001',accessVersion:await me('owner'),revision:pv.revision,temporada:pv.temporada,hash:pv.hash,decisiones});

 await new Promise(r=>server.listen(0,'127.0.0.1',r));port=server.address().port;
 const browser=await chromium.launch({headless:true,...(process.env.MUNI360_BROWSER_PATH?{executablePath:process.env.MUNI360_BROWSER_PATH}:{})}),errores=[],resultado={};
 try{
  // 1. Profe sin conexión, con el nombre vigente «Mini · A».
  const ctxProfe=await browser.newContext({viewport:{width:390,height:844}}),profe=await ctxProfe.newPage();
  await profe.route('**/*',r=>new URL(r.request().url()).hostname==='127.0.0.1'?r.continue():r.abort());
  profe.on('dialog',d=>d.accept());profe.on('pageerror',e=>errores.push('profe: '+e.message));
  await profe.goto('http://127.0.0.1:'+port+'/muni360/colonia/?qa=profe');await profe.locator('#app-screen').waitFor({state:'visible'});
  await profe.locator('#sel-categoria option').nth(1).waitFor({state:'attached'});await profe.locator('#sel-categoria').selectOption('Mini');await profe.locator('#sel-equipo').selectOption('A');
  await profe.locator('#lista-asist .asist-row').first().waitFor();
  await ctxProfe.setOffline(true);
  for(const b of await profe.locator('#lista-asist [data-e="P"]').all())await b.click();
  for(const b of await profe.locator('#lista-asist [data-sem="V"]').all())await b.click();
  await until(async()=>await profe.evaluate(()=>syncClient.queue.length>0));
  resultado.pendienteSinConexion=await profe.evaluate(()=>syncClient.queue.map(x=>[x.payload.tipo,x.payload.categoria,x.payload.equipo]));
  await foto(profe,'01-profe-sin-conexion-mini-a');

  // 2. Coordinación organiza Equipos y CargaPadron (lo que el puente lee cada 5 minutos).
  const nuevo='c0000000-0000-4000-8000-000000000089';
  await worker('mc_worker_equipos',{p_rows:[
   {fila:2,grupoId:idA,equipoGrupo:'6 y 7 años',tira:'A',estado:'Activo'},
   {fila:3,grupoId:idB,equipoGrupo:'6 y 7 años',tira:'B',estado:'Activo'},
   {fila:4,grupoId:nuevo,equipoGrupo:'8 y 9 años',tira:'General',estado:'Activo'}]});
  await setCarga([persona(1,'Juan','ficticio','6 y 7 años','A'),persona(2,'Pedro','ficticio','8 y 9 años','General'),persona(3,'Otro','ficticio','Mini','B'),persona(4,'Nueva','ficticia','8 y 9 años','General')]);

  // 3. Revisión y aplicación desde Muni360.
  const ctxDir=await browser.newContext({viewport:{width:1280,height:900}}),dir=await ctxDir.newPage();
  await dir.route('**/*',r=>new URL(r.request().url()).hostname==='127.0.0.1'?r.continue():r.abort());
  dir.on('pageerror',e=>errores.push('dirección: '+e.message));
  const dialogos=[];dir.on('dialog',d=>{dialogos.push(d.message());d.accept();});
  await dir.goto('http://127.0.0.1:'+port+'/muni360/colonia/?qa=owner');await dir.locator('#app-screen').waitFor({state:'visible'});
  if(await dir.locator('#portal-menu').isVisible())await dir.locator('#portal-menu').click();
  await dir.locator('[data-tab="padron"]').click();await dir.locator('#importar-sheets').click();
  await dir.locator('#padron-sheets').waitFor({state:'visible'});
  const texto=await dir.locator('#padron-sheets-body').innerText();
  for(const esperado of ['Grupos y tiras (pestaña Equipos)','Grupos nuevos','8 y 9 años · General','Cambian de nombre','Mini · A → 6 y 7 años · A','Mini · B → 6 y 7 años · B','Filas con el nombre anterior','Otro ficticio: Mini · B → 6 y 7 años · B','Pasan a otro grupo','Pedro ficticio: de 6 y 7 años · A a 8 y 9 años · General','Altas','Nueva ficticia · 8 y 9 años · General'])assert.ok(texto.includes(esperado),'Falta en la revisión: '+esperado+'\n'+texto);
  resultado.revision=texto;
  await foto(dir,'02-revision-padron-y-equipos',{elemento:'#padron-sheets'});
  await dir.locator('#padron-sheets-aplicar').click();
  await until(async()=>!(await dir.locator('#padron-sheets').isVisible()));
  resultado.confirmacion=dialogos[0];
  const grupos=await q("select id,equipo_grupo,tira,estado,origen from mc_private.grupos where activity=$1 order by equipo_grupo,tira",[COL]);
  assert.deepEqual(grupos.map(g=>[g.equipo_grupo,g.tira]),[['6 y 7 años','A'],['6 y 7 años','B'],['8 y 9 años','General']]);
  assert.equal(grupos.find(g=>g.tira==='A').id,idA);assert.equal(grupos.find(g=>g.tira==='General').id,nuevo);
  const padron=(await q("select r.value as v from mc_private.records d cross join lateral jsonb_array_elements(d.data->'rows') r where d.activity=$1 and d.kind='padron'",[COL])).map(r=>r.v);
  assert.deepEqual(padron.map(p=>[p.jugador,p.categoria,p.equipo,p.grupoId]).sort(),[['Juan ficticio','6 y 7 años','A',idA],['Nueva ficticia','8 y 9 años','General',nuevo],['Otro ficticio','6 y 7 años','B',idB],['Pedro ficticio','8 y 9 años','General',nuevo]]);
  await dir.locator('[data-tab="padron"]').click().catch(()=>{});
  await foto(dir,'03-padron-aplicado',{fullPage:false});

  // 4. El Profe recupera la conexión: la lista pendiente (hecha con «Mini · A») se guarda sola.
  await ctxProfe.setOffline(false);
  await profe.evaluate(()=>window.dispatchEvent(new Event('online')));
  // Pedro pasó a otro grupo en la misma revisión: el control «El plantel cambió» frena el envío
  // automático. «Revisar pendiente» adapta la lista al grupo vigente sin volver a cargarla.
  await until(async()=>await profe.evaluate(()=>syncClient.queue.length===0||Boolean(syncClient.queue[0].error)),20000);
  resultado.primerIntento=await profe.evaluate(()=>syncClient.queue[0]?.error||'guardada');
  if(await profe.evaluate(()=>syncClient.queue.length>0)){
   await foto(profe,'04-profe-pendiente-plantel-cambio');
   await profe.locator('#revisar-sync').click();await profe.locator('#confirmar-pendiente').waitFor({state:'visible'});
   await profe.locator('#confirmar-pendiente').click();
   await until(async()=>await profe.evaluate(()=>syncClient.queue.length===0),20000);
  }
  const asis=(await q("select r.value as v from mc_private.records d cross join lateral jsonb_array_elements(d.data->'rows') r where d.activity=$1 and d.kind='asistencia'",[COL])).map(r=>r.v);
  assert.ok(asis.length>=1&&asis.every(r=>r.grupoId===idA&&r.categoria==='6 y 7 años'&&r.nombreRegistro?.categoria==='Mini'),JSON.stringify(asis));
  resultado.asistenciaRecuperada=asis.map(r=>({jugador:r.jugador,grupo:r.categoria+' · '+r.equipo,nombreAlRegistrar:r.nombreRegistro.categoria+' · '+r.nombreRegistro.equipo,mismoGrupoId:r.grupoId===idA}));
  await profe.reload();await profe.locator('#app-screen').waitFor({state:'visible'});
  await profe.locator('#sel-categoria option').nth(1).waitFor({state:'attached'});
  resultado.gruposDelProfe=await profe.locator('#sel-categoria option').allTextContents();
  await foto(profe,'05-profe-reconectado');
  assert.deepEqual(errores,[]);
  console.log(JSON.stringify({ok:true,...resultado},null,2));
 }finally{await browser.close();server.close();}
})().catch(error=>{console.error(error);process.exit(1);});
