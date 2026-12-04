// Full portal workflow against the real Apps Script engine with in-memory Google adapters.
// No production credentials, browser profiles or remote Google requests.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {chromium}=require(process.env.MUNI360_PLAYWRIGHT_MODULE||'playwright');
const root=path.resolve(__dirname,'../../..');let fixture,e;const areas=['Básquet Caballeros','Colonia','COYFD'];
const calls=[],mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.png':'image/png'};
let port;
const server=http.createServer(async(req,res)=>{
 try{
  const url=new URL(req.url,'http://localhost');
  if(url.pathname==='/api/backend'){
   let raw='';for await(const part of req)raw+=part;
   const d=JSON.parse(raw);calls.push({tipo:d.tipo,path:d.path,uid:d.idToken==='owner'?'owner':'teacher'});
   const result={apiVersion:2,backendVersion:'supabase-1.0.0',...await fixture.call(d.idToken,d,d.path)};res.writeHead(200,{'Content-Type':'application/json'});return res.end(JSON.stringify(result));
  }
  if(url.pathname.endsWith('/assets/scripts/muni360-config.js')){
   res.writeHead(200,{'Content-Type':mime['.js']});return res.end('window.MUNI_CONFIG='+JSON.stringify({backend:'supabase',apiBaseUrl:'http://127.0.0.1:'+port+'/api/backend'})+';');
  }
  if(url.pathname.endsWith('/assets/scripts/muni360-google.js')){
   res.writeHead(200,{'Content-Type':mime['.js']});
   return res.end('('+fixture.mockGoogle.toString()+')();');
  }
  let name=decodeURIComponent(url.pathname).replace(/^\//,'');if(name.endsWith('/'))name+='index.html';
  const file=path.resolve(root,name),first=name.split('/')[0];
  if(!file.startsWith(root+path.sep)||!['muni360','assets','escudo-ccba.png'].includes(first)){res.writeHead(403);return res.end();}
  const bytes=fs.readFileSync(file);res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream'});res.end(bytes);
 }catch(error){res.writeHead(500,{'Content-Type':'application/json'});res.end(JSON.stringify({error:error.message}));}
});
async function navegar(page,portal,id){if(await page.locator('#portal-menu').isVisible())await page.locator('#portal-menu').click();await page.locator('[data-tab="'+id+'"]').click();}
// Deportes, Colonia y COYFD comparten la misma fuente: en los tres se elige el grupo antes de la lista.
async function elegirGrupoDeportes(page, portal, restored=false) {
 const categoria = page.locator('#sel-categoria');
 const equipo = page.locator('#sel-equipo');
 await categoria.locator('option').nth(1).waitFor({state:'attached'});
 if(restored){
  assert.equal(await categoria.inputValue(),'Mini');assert.equal(await equipo.inputValue(),'A');
  await page.locator('#tab-asistencia').waitFor({state:'visible'});return;
 }
 assert.equal(await categoria.inputValue(), '');
 assert.equal(await page.locator('#tab-asistencia').isVisible(), false);
 await categoria.selectOption({index:1});
 assert.equal(await equipo.inputValue(), '');
 assert.equal(await page.locator('#tab-asistencia').isVisible(), false);
 await equipo.selectOption({index:1});
 await page.locator('#tab-asistencia').waitFor({state:'visible'});
}
async function until(check){const end=Date.now()+12000;while(Date.now()<end){if(await check())return;await new Promise(r=>setTimeout(r,100));}throw Error('Workflow condition not reached');}
(async()=>{
 process.env.MUNI360_TEST_COYFD='1';
 fixture=await import('./browser-fixture.mjs');e={read:(uid,deporte)=>fixture.call(uid,{tipo:'LECTURA',deporte})};
 for(const migration of ['005_maintenance.sql','006_staging.sql','009_access_notifications.sql','012_weekly_coordinator_alerts.sql','016_direct_access.sql','017_archive_access.sql','021_staging_padron.sql','022_padron_full_read.sql','023_padron_snapshot.sql','024_personas_inscripciones.sql','025_evaluation_id_load.sql','026_padron_single_source_backup.sql','027_reset_pruebas.sql','028_reset_pruebas_seguro.sql','031_grupos.sql','032_equipos_habilitados.sql','033_sheet_projection_request.sql','034_sheet_lifecycle.sql','038_baja_manual_colonia.sql','039_colonia_planificacion.sql']){
  await fixture.db.exec(fs.readFileSync(path.join(__dirname,'../sql',migration),'utf8'));
 }
 for(const deporte of areas){const snap=await e.read('owner',deporte);await fixture.call('owner',fixture.operation(snap,'DUA',{deporte,jugador:'Juan ficticio',subjectId:'p1',ficha:{comunicacion:'APOYO_VISIBLE'}}));await fixture.call('owner',fixture.operation(await e.read('owner',deporte),'LEGAJO',{deporte,jugador:'Juan ficticio',subjectId:'p1',ficha:{paseInterno:'NOTA_PRIVADA_FLUJO',bitacora:[],actividadesSimultaneas:[]}}));}
 await fixture.db.query("insert into mc_private.permission_history values('fixture', $1)",[JSON.stringify({fecha:new Date().toISOString(),autor:'owner',usuario:'teacher',antes:{},despues:{}})]);
 await new Promise(r=>server.listen(0,'127.0.0.1',r));port=server.address().port;
 const browser=await chromium.launch({headless:true,...(process.env.MUNI360_BROWSER_PATH?{executablePath:process.env.MUNI360_BROWSER_PATH}:{})}),report=[];
 try{
  for(const [index,portal]of ['muni360/deportes','muni360/colonia','muni360/coyfd'].entries()){
   const deporte=areas[index],context=await browser.newContext({viewport:{width:390,height:844}}),page=await context.newPage(),errors=[],responses=[];
   await page.route('**/*',r=>new URL(r.request().url()).hostname==='127.0.0.1'?r.continue():r.abort());
   page.on('dialog',d=>d.accept());page.on('pageerror',error=>errors.push(error.message));
   page.on('response',async r=>{if(r.url().endsWith('/api/backend'))responses.push(await r.text());});
   await page.goto('http://127.0.0.1:'+port+'/'+portal+'/?qa=profe');await page.locator('#app-screen').waitFor({state:'visible'});await elegirGrupoDeportes(page,portal);
   await page.locator('#lista-asist .asist-row').first().waitFor();assert.equal(await page.locator('#lista-asist .asist-row').count(),2);
   if(portal!=='muni360/deportes'){assert.deepEqual(await page.locator('#sel-deporte option').allTextContents(),[deporte]);assert.equal(await page.locator('#wrap-deporte-admin').isVisible(),false);}
   if(portal==='muni360/coyfd')assert.equal(await page.locator('#lista-asist .comida-btn').count(),0);
   assert.equal(await page.locator('#tab-btn-auditoria').isVisible(),false);
   assert.equal(await page.locator('#tab-btn-padron').isVisible(),false);
   assert.equal(await page.locator('#lista-asist [data-e="N"][aria-pressed="true"]').count(),2);
   await page.locator('#lista-asist [data-dua-ver]').first().click();
   await page.locator('#dua-modal').waitFor({state:'visible'});assert.ok((await page.locator('#dua-modal-body').textContent()).includes('APOYO_VISIBLE'));
   assert.ok(!(await page.locator('#dua-modal-body').textContent()).includes('NOTA_PRIVADA_FLUJO'));
   await page.locator('#dua-modal').click({position:{x:2,y:2}});
   await page.evaluate(()=>{document.getElementById('sel-clima-clase').value='Fuego';document.getElementById('sel-puntos-ciudad').value='0';});
   await page.locator('#lista-asist [data-e="P"]').first().click();
   // Todos arrancan en N (sin observar): el autoguardado espera la lista completa en los tres portales.
   await page.locator('#lista-asist [data-e="P"]').last().click();await page.locator('#lista-asist [data-sem="V"]').first().click();await page.locator('#lista-asist [data-sem="V"]').last().click();
   await until(async()=>(await e.read('owner',deporte)).asistencia.length===2);
   await until(async()=>await page.evaluate(()=>syncClient.queue.length===0&&!guardandoOperacion));
   assert.equal((await e.read('owner',deporte)).sheetsStatus,'pending');
   await page.reload();await elegirGrupoDeportes(page,portal,true);await page.locator('#lista-asist [data-e="P"][aria-pressed="true"]').first().waitFor();assert.equal(await page.locator('#sel-clima-clase').inputValue(),'Fuego');assert.equal(await page.locator('#sel-puntos-ciudad').inputValue(),'0');
   await navegar(page,portal,'evaluacion');await page.locator('#lista-eval button').first().click();
   await page.locator('#contenedor-gestos input').first().fill('6.5');await page.locator('#btn-guardar-eval').click();
   await until(async()=>(await e.read('owner',deporte)).evaluaciones.some(r=>Object.values(r.notas).includes(6.5)));
   await navegar(page,portal,'asistencia');await context.setOffline(true);
   await page.locator('#lista-asist [data-e="T"]').first().click();
   await until(async()=>await page.evaluate(()=>syncClient.queue.length>0));
   await context.setOffline(false);
   await until(async()=>(await e.read('owner',deporte)).asistencia.some(r=>r.estado.startsWith('T')));
   await until(async()=>await page.evaluate(()=>syncClient.queue.length===0));
   const auditCount=async()=>Number((await fixture.db.query("select count(*) as n from mc_private.audit where activity=$1 and event->>'tipo'='ASISTENCIA'",[deporte])).rows[0].n);const count=await auditCount();
   await page.locator('#btn-guardar-asist').scrollIntoViewIfNeeded();await page.locator('#btn-guardar-asist').dblclick();
   await until(async()=>await page.evaluate(()=>!guardandoOperacion));
   assert.ok(await auditCount()<=count+1,'double click produced duplicate operations');
   for(const response of responses)for(const secret of ['12345678','NOTA_PRIVADA_FLUJO'])assert.ok(!response.includes(secret),'private data delivered to teacher');
   assert.deepEqual(errors,[]);report.push({portal,postgresWasmWithMockedGoogle:true,dua:true,privateDataRedacted:true,autosave:true,sheetsPending:true,decimalEvaluation:true,offlineRecovery:true,doubleClick:true});
   await context.close();
  }
  const context=await browser.newContext(),page=await context.newPage();await page.route('**/*',r=>new URL(r.request().url()).hostname==='127.0.0.1'?r.continue():r.abort());
  await page.goto('http://127.0.0.1:'+port+'/muni360/deportes/?qa=owner');
  await elegirGrupoDeportes(page,'muni360/deportes');
  assert.equal(await page.locator('#link-admin-ugi').isVisible(),true);
  const teamAssignments=page.locator('#asignaciones-del-equipo');
  await teamAssignments.getByText('Asignar profesor o profesores',{exact:true}).click();
  await teamAssignments.getByRole('checkbox',{name:/teacher/}).waitFor({state:'visible'});
  assert.equal(await teamAssignments.getByRole('checkbox',{name:/teacher/}).isChecked(),true);
  await page.goto('http://127.0.0.1:'+port+'/muni360/colonia/?qa=owner');
  await page.locator('#daily-presence-panel').waitFor({state:'visible'});
  assert.equal(await page.locator('#daily-presence-panel').getAttribute('open'),null);
  await page.locator('#daily-presence-panel summary').click();
  await until(async()=>await page.locator('#mp-results').textContent().then(t=>t.includes('Colonia')));
  assert.ok((await page.locator('#mp-results').textContent()).includes('Presentes'));
  await page.locator('#mp-date').fill('2000-01-01');await page.locator('#mp-date').dispatchEvent('change');
  await until(async()=>await page.locator('#mp-results').textContent().then(t=>t.includes('Sin registros')));
  assert.ok((await page.locator('#mp-results').textContent()).includes('Sin registros para esta fecha.'));
  await page.locator('#mp-today').click();
  await until(async()=>await page.locator('#mp-results').textContent().then(t=>t.includes('Presentes')));
  await page.locator('#daily-presence-panel summary').click();
  assert.equal(await page.locator('#mp-date').isVisible(),false);
  // La revisión exige una lectura certificada; una fila errónea bloquea todas las bajas.
  const row1={fila:2,filaId:'a0000000-0000-4000-8000-000000000001',apellido:'ficticio',nombre:'Juan',dni:'12345678',categoria:'Mini',equipo:'A'};
  const row2={fila:3,filaId:'a0000000-0000-4000-8000-000000000002',apellido:'Nueva',nombre:'Persona',dni:'',categoria:'Mini',equipo:'B'};
  const row3={fila:4,filaId:'a0000000-0000-4000-8000-000000000003',apellido:'Mala',nombre:'Fila',dni:'abc',categoria:'Mini',equipo:'B'};
  const stage=rows=>fixture.db.query("insert into mc_private.staging(activity,rows,ready,updated_at,snapshot_revision) values('Colonia',$1,true,now(),1) on conflict(activity) do update set rows=excluded.rows,ready=true,updated_at=now(),snapshot_revision=mc_private.staging.snapshot_revision+1",[JSON.stringify(rows)]);
  await stage([row1,row2,row3]);
  await page.locator('#tab-btn-padron').click();await page.locator('#importar-sheets').click();await page.locator('#padron-sheets[open]').waitFor();
  const revision=await page.locator('#padron-sheets-body').textContent();
  assert.match(revision,/Altas.*\(1\)/);assert.match(revision,/Nueva Persona/);assert.match(revision,/Fila 4.*DNI inválido/);
  assert.equal(await page.locator('#padron-sheets-body [data-baja]').count(),0);
  assert.match(revision,/No se proponen bajas/);assert.equal(JSON.stringify(revision).includes('12345678'),false);
  await page.locator('#padron-sheets-cerrar').click();
  await stage([row1,row2]);
  await page.locator('#importar-sheets').click();await page.locator('#padron-sheets[open]').waitFor();
  assert.equal(await page.locator('#padron-sheets-body [data-baja]').count(),2);
  assert.equal(await page.locator('#padron-sheets-aplicar').isEnabled(),true);
  await page.locator('#padron-sheets-body [data-baja]').first().check();page.once('dialog',d=>d.accept());await page.locator('#padron-sheets-aplicar').click();await page.locator('#padron-sheets').waitFor({state:'hidden'});
  await until(async()=>(await fixture.rpc('mc_service',{p_action:'load',p:{uid:'owner',activity:'Colonia',scope:'dashboard'}})).state.padron.length===4);
  const stored=(await fixture.rpc('mc_service',{p_action:'load',p:{uid:'owner',activity:'Colonia',scope:'dashboard'}})).state.padron;
  assert.equal(stored.filter(p=>p.activo===false).length,1);assert.ok(stored.some(p=>p.jugador==='Nueva Persona'));assert.equal((await e.read('owner','Colonia')).padron.length,3);
  // Baja individual desde la interfaz, después de vincular una fila de Sheets.
  const official='COLONIA_PRUEBA_NUNCA_PRODUCTIVA';
  await fixture.db.query("insert into mc_private.sheet_targets(activity,sheet_id) values('Colonia',$1) on conflict(activity) do update set sheet_id=excluded.sheet_id",[official]);
  const snapshot=()=>fixture.rpc('mc_service',{p_action:'load',p:{uid:'owner',activity:'Colonia',scope:'dashboard'}});
  const beforeManual=(await snapshot()).state;
  const linked=beforeManual.padron.find(p=>p.sheetRowId===row1.filaId);
  assert.ok(linked?.id);
  await page.locator('#sel-categoria').selectOption(linked.categoria);
  await page.locator('#sel-equipo').selectOption(linked.equipo);
  if(!await page.locator('#lista-padron').isVisible())await navegar(page,'muni360/colonia','padron');
  const baja=page.locator('#lista-padron .item').filter({hasText:linked.jugador}).getByRole('button',{name:'Dar de baja',exact:true});
  await baja.waitFor({state:'visible'});
  page.once('dialog',d=>d.accept());
  const bajaResponse=page.waitForResponse(r=>r.url().endsWith('/api/backend')&&r.request().postDataJSON()?.tipo==='BAJA_PADRON');
  await baja.click();
  const bajaResult=await (await bajaResponse).json();
  assert.equal(bajaResult.ok,true,JSON.stringify(bajaResult));
  await until(async()=>(await snapshot()).state.padron.find(p=>p.id===linked.id)?.activo===false);
  const afterManual=(await snapshot()).state;
  assert.deepEqual(afterManual.asistencia,beforeManual.asistencia);
  assert.deepEqual(afterManual.evaluaciones,beforeManual.evaluaciones);
  assert.deepEqual(afterManual.padron.find(p=>p.id===linked.id).bajaCargaPadron.sheetId,official);
  assert.deepEqual(afterManual.padron.find(p=>p.id===linked.id).bajaCargaPadron.filaId,row1.filaId);
  assert.equal(afterManual.padron.filter(p=>p.activo===false).length,2);
  await baja.waitFor({state:'hidden'});
  await until(async()=>await page.evaluate(()=>!guardandoOperacion&&syncClient.queue.length===0));
  if(!await page.locator('#padron-alcance').isVisible())await navegar(page,'muni360/colonia','padron');
  const equipoAntesDeTodos=await page.locator('#sel-equipo').inputValue();
  await page.locator('#padron-alcance').selectOption('todos');
  assert.equal(await page.locator('#lista-padron .item').count(),2);
  assert.match(await page.locator('#lista-padron').textContent(),/Mini · B/);
  assert.equal(await page.locator('#sel-equipo').inputValue(),equipoAntesDeTodos);
  await page.locator('#padron-alcance').selectOption('grupo');

  const plan={mes:'2027-01',gid:123,filas:[['Colona ficticia de enero','Mini','A'],['Otro ficticio de enero','Mini','B']]};
  await assert.rejects(()=>fixture.rpc('mc_worker_colonia_planes',{p_secret:'incorrecto',p_sheet:official,p_planes:[plan]},'anon'));
  const planSecret='mci_'+'e'.repeat(64);
  await fixture.db.query("insert into mc_private.maintenance(id,source_hash) values(true,encode(sha256(convert_to($1,'UTF8')),'hex')) on conflict(id) do update set source_hash=excluded.source_hash",[planSecret]);
  await fixture.rpc('mc_worker_colonia_planes',{p_secret:planSecret,p_sheet:official,p_planes:[plan]},'anon');
  await assert.rejects(()=>fixture.call('teacher',{deporte:'Colonia'},'/api/padron/colonia-planes'));
  await page.locator('#colonia-planes summary').click();
  await page.locator('#colonia-plan-lista').getByText('Colona ficticia de enero',{exact:true}).waitFor();
  assert.equal(await page.locator('#colonia-plan-mes').inputValue(),'2027-01');
  await page.locator('#colonia-plan-grupo').selectOption('Mini · B');
  assert.equal(await page.locator('#colonia-plan-lista .item').count(),1);
  assert.match(await page.locator('#colonia-plan-editar').getAttribute('href'),/#gid=123$/);
  assert.deepEqual((await snapshot()).state.padron,afterManual.padron);
  const preview=await fixture.call('owner',{deporte:'Colonia'},'/api/padron/preview');
  assert.equal(preview.reactivaciones.length,0);
  assert.match(preview.errores.find(e=>e.fila===row1.fila).motivo,/Baja manual aplicada/);


  for(const [route,activity] of [['colonia','Colonia'],['coyfd','COYFD']]){
   await page.goto('http://127.0.0.1:'+port+'/muni360/'+route+'/?qa=owner');await page.locator('#app-screen').waitFor({state:'visible'});
   assert.deepEqual(await page.locator('#sel-deporte option').allTextContents(),[activity]);
   assert.equal(await page.locator('#management-panel .mm-choices input').count(),1);
   assert.equal(await page.locator('#header-activity').textContent(),activity);
   await page.reload();await page.locator('#app-screen').waitFor({state:'visible'});assert.equal(await page.locator('#header-activity').textContent(),activity);
  }
  await page.goto('http://127.0.0.1:'+port+'/muni360/admin/?qa=owner');await page.locator('#panel').waitFor({state:'visible'});
  await page.waitForFunction(()=>document.querySelectorAll('#users [data-edit]').length>=2);assert.ok(await page.locator('#users [data-edit]').count()>=2);await page.waitForFunction(()=>document.getElementById('history').textContent.trim().length>0);assert.ok((await page.locator('#history').textContent()).length>0);
  await page.getByRole('button',{name:'Agregar acceso'}).click();
  await page.getByLabel('Correo de la cuenta Google').fill('invitado@example.invalid');
  await page.getByLabel('Colonia',{exact:true}).check();
  await page.getByRole('button',{name:'Habilitar acceso y enviar correo'}).click();
  await page.getByText('Correo en cola',{exact:true}).waitFor({state:'visible'});
  await page.getByRole('dialog').waitFor({state:'hidden'});
  assert.deepEqual((await fixture.call('invitado',{},'/api/me')).profile.areas,['Colonia']);
  await fixture.call('viejo',{},'/api/me');
  await page.locator('#search').fill('viejo@example.invalid');
  await page.getByRole('button',{name:'Actualizar',exact:true}).click();
  page.on('dialog',dialog=>dialog.accept());
  await page.getByRole('button',{name:'Archivar acceso'}).click();
  await page.getByText('Acceso archivado. Lo podés recuperar desde Archivados.',{exact:true}).waitFor();
  await page.locator('#filter').selectOption('archivado');
  await page.getByRole('button',{name:'Restaurar',exact:true}).click();
  await page.getByText('Acceso restaurado como suspendido.',{exact:true}).waitFor();
  assert.equal((await fixture.call('viejo',{},'/api/me')).profile.status,'suspendido');
  await context.close();console.log(JSON.stringify({ok:true,report,ownerAdmin:true,apiCalls:calls.length,realGoogle:false},null,2));
 }finally{await browser.close();server.close();await fixture.db.close();}
})().catch(error=>{console.error(error);server.close();process.exitCode=1;});
