// Local demo only: isolated browser, fictitious records, no authenticated Google traffic.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),os=require('node:os'),assert=require('node:assert/strict');
const {chromium}=require(process.env.MUNI360_PLAYWRIGHT_MODULE||'playwright'),root=path.resolve(__dirname,'..');
const output=process.env.MUNI360_UI_OUTPUT||path.join(os.tmpdir(),'muni360-ui-check');fs.mkdirSync(output,{recursive:true});
const mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.png':'image/png','.svg':'image/svg+xml'};
const server=http.createServer((req,res)=>{
 try{
  let name=decodeURIComponent(new URL(req.url,'http://localhost').pathname).replace(/^\//,'');if(name.endsWith('/'))name+='index.html';
  const file=path.resolve(root,name),first=name.split('/')[0];
  if(!file.startsWith(root+path.sep)||!['muni360','assets','escudo-ccba.png'].includes(first)){res.writeHead(403);return res.end();}
  const bytes=fs.readFileSync(file);res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream'});res.end(bytes);
 }catch{res.writeHead(404);res.end();}
});
(async()=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const browser=await chromium.launch({headless:true,...(process.env.MUNI360_BROWSER_PATH?{executablePath:process.env.MUNI360_BROWSER_PATH}:{})});
 const results=[];
 try{
  for(const portal of ['muni360','muni360/deportes','muni360/colonia','muni360/coyfd'])for(const width of [360,390,1440])for(const profile of ['direccion','profe']){
   const height=width===1440?1000:844,context=await browser.newContext({viewport:{width,height},deviceScaleFactor:1}),page=await context.newPage(),errors=[],businessRequests=[];
   page.on('dialog',dialog=>dialog.accept('360,demo'));page.on('pageerror',error=>errors.push(error.message));
   await page.route('**/*',route=>{
    const host=new URL(route.request().url()).hostname;
    if(/script\.google|identitytoolkit|accounts\.google/.test(host))businessRequests.push(host);
    return host==='127.0.0.1'?route.continue():route.abort();
   });
   await page.goto('http://127.0.0.1:'+server.address().port+'/'+portal+'/?demo=1',{waitUntil:'load'});
   await page.locator('#demo-password').fill('360,demo');
   await page.locator('#demo-form button[type=submit]').click();
   await page.locator('#app-screen').waitFor({state:'visible'});
   const category=page.locator('#sel-categoria'),team=page.locator('#sel-equipo');
   const baseArea=['muni360/colonia','muni360/coyfd'].includes(portal);
   const demoCategory={'muni360/colonia':'Grupo 8 años','muni360/coyfd':'Grupo 9-10 años'};
   await category.selectOption(demoCategory[portal]||'Sub-14');
   await team.selectOption(baseArea?'General':'A');
   await page.waitForFunction(()=>{const el=document.getElementById('toast');return !el||getComputedStyle(el).opacity==='0'||getComputedStyle(el).display==='none';},{},{timeout:6000});
   if(profile==='profe')await page.evaluate(()=>{sesion.rol='Profe';sesion.esAdminTotal=false;sesion.canManageUsers=false;sesion.capabilities={};actualizarCabeceraYPestanas();renderAsistencia();});
   if(profile==='profe'){
    if(width<1050){
     const mTabs=page.locator('#portal-mobile-nav button:visible');assert.equal(await mTabs.count(),4);
     const mBounds=await mTabs.evaluateAll(els=>els.map(el=>{const r=el.getBoundingClientRect();return {x:r.x,right:r.right,y:r.y};}));
     assert.ok(mBounds.every(r=>r.x>=0&&r.right<=width));
     assert.ok(mBounds.every(r=>Math.abs(r.y-mBounds[0].y)<1),'four mobile nav buttons on one row');
     await page.locator('#portal-menu').click();
    }
    assert.equal(await page.locator('#tab-btn-auditoria').isVisible(),false,'professor audit tab hidden');
    assert.equal(await page.locator('#tab-btn-padron').isVisible(),false,'professor padron tab hidden');
    assert.equal(await page.locator('#nav-tabs .tab:visible').count(),5,'menú compacto para Profe');
    if(width<1050)await page.locator('#portal-backdrop').click({position:{x:width-10,y:10}});
    await page.evaluate(()=>cambiarTab('auditoria'));assert.equal(await page.locator('#tab-auditoria').isVisible(),false);
   }else if(profile==='direccion'&&width>=1050)assert.equal(await page.locator('#tab-btn-auditoria').isVisible(),true,'management retains changes');
   assert.equal(await page.locator('#nav-tabs .tab').first().getAttribute('data-tab'),'inicio');
   if(width<1050)await page.locator('#portal-menu').click();
   await page.locator('#nav-tabs [data-tab="asistencia"]').click();
   const rows=page.locator('#lista-asist .asist-row');
   await rows.first().waitFor({state:'visible'});
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'page overflow');
   assert.equal(await page.locator('#modo-cancha').count(),0,'removed mode button');
   const firstRowTop=(await rows.first().boundingBox()).y;
   assert.equal(await page.locator('#kpis-asist-dia').isVisible(),false,'summary starts collapsed');
   await page.locator('.ayuda-asistencia summary').click();
   const help=await page.locator('#sub-lista-asist').boundingBox();
   assert.ok(help.x>=0&&help.x+help.width<=width,'legend fits viewport');
   await page.locator('.ayuda-asistencia summary').click();
   assert.equal(await page.locator('#btn-guardar-asist').evaluate(el=>getComputedStyle(el).position),'static');
   const tiny=await page.locator('#lista-asist .sem-btn,#lista-asist .pat button').evaluateAll(els=>els.filter(el=>{const r=el.getBoundingClientRect();return r.width>0&&(r.width<44||r.height<44);}).length);
   assert.equal(tiny,0,'attendance targets must be at least 44px');
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'cancha overflow');
   const first=rows.first(),playerKey=await first.getAttribute('data-jugador');
   const playerName=await first.locator('.asist-name > span:not([aria-hidden])').textContent();
   await page.locator('#buscar-alumno-asist').fill(playerName);
   assert.equal(await rows.count(),1,'busca por nombre visible en '+portal);
   assert.equal(await rows.first().getAttribute('data-jugador'),playerKey);
   await rows.first().locator('[data-e="A"]').click();assert.equal(await rows.first().locator('[data-e="A"]').getAttribute('aria-pressed'),'true');
   await rows.first().locator('[data-e="P"]').click();
   await rows.first().locator('[data-sem="A"]').click();assert.equal(await rows.first().locator('[data-sem="A"]').getAttribute('aria-pressed'),'true');
   await rows.first().locator('[data-sem="V"]').click();assert.equal(await rows.first().locator('[data-sem="V"]').getAttribute('aria-pressed'),'true');
   const green=rows.first().locator('[data-sem="V"]');
   await green.click();assert.equal(await green.getAttribute('aria-pressed'),'false');
   await green.click();assert.equal(await green.getAttribute('aria-pressed'),'true');
   await page.locator('#buscar-alumno-asist').fill('');
   await rows.last().locator('[data-e="P"]').scrollIntoViewIfNeeded();
   const target=await rows.last().locator('[data-e="P"]').boundingBox(),save=await page.locator('#btn-guardar-asist').boundingBox();
   assert.ok(target.y+target.height<=save.y||target.y>=save.y+save.height,'fixed save overlaps last controls');
   await page.locator('.resumen-jornada summary').click();assert.equal(await page.locator('#kpis-asist-dia').isVisible(),true);
   await page.locator('.resumen-jornada summary').click();
   await page.locator('#btn-toggle-filtros').click();assert.equal(await page.locator('#card-filtros').isVisible(),true);
   await page.locator('#btn-listo-filtros').click();
   if(width<1050)await page.locator('#portal-menu').click();
   await page.locator('#nav-tabs [data-tab="evaluacion"]').click();
   assert.equal(await page.locator('#btn-guardar-asist').isVisible(),false);
   await page.locator('#lista-eval button').first().click();
   assert.equal(await page.locator('#panel-gestos').isVisible(),true);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'evaluation overflow');
   if(width<1050)await page.locator('#portal-menu').click();
   await page.locator('[data-tab="asistencia"]').click();await page.evaluate(()=>scrollTo(0,0));
   await page.screenshot({path:path.join(output,portal.replaceAll('/','-')+'-'+profile+'-'+width+'.png'),fullPage:false});
   await rows.first().scrollIntoViewIfNeeded();await page.screenshot({path:path.join(output,portal.replaceAll('/','-')+'-'+profile+'-controls-'+width+'.png'),fullPage:false});
   assert.deepEqual(errors,[]);assert.deepEqual(businessRequests,[]);
   results.push({portal,profile,width,firstRowTop:Math.round(firstRowTop),rows:await rows.count(),overflow:false,touchTargets:true,attendance:true,filters:true,evaluation:true,errors:0});
   await context.close();
  }
  fs.writeFileSync(path.join(output,'results.json'),JSON.stringify(results,null,2));console.log(JSON.stringify(results,null,2));
 }finally{await browser.close();server.close();}
})().catch(error=>{console.error(error);server.close();process.exitCode=1;});
