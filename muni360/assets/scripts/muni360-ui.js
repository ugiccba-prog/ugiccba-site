(function(root,factory){
  const api=factory(typeof module==='object'&&module.exports?require('./muni360-portal.js'):root.MuniPortal);
  if(typeof module==='object'&&module.exports)module.exports=api;else root.MuniPortal=api;
})(typeof window!=='undefined'?window:globalThis,function(base){
  'use strict';
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const fmt=n=>Number(n).toLocaleString('es-AR',{minimumFractionDigits:1,maximumFractionDigits:1});
  const percentage=(p,n)=>n?Math.round(100*p/n)+'%':'Sin datos';
  const svg=paths=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+paths+'</svg>';
  const icons={home:svg('<path d="m3 10 9-7 9 7v10H6V10M9 20v-7h6v7"/>'),users:svg('<circle cx="9" cy="8" r="3"/><path d="M3 21v-3a6 6 0 0 1 12 0v3M17 5a3 3 0 0 1 0 6m2 10v-3a6 6 0 0 0-2-4"/>'),check:svg('<rect x="4" y="5" width="16" height="16" rx="2"/><path d="M8 3v4m8-4v4m-8 7 3 3 5-6"/>'),chart:svg('<path d="M5 20V12m7 8V4m7 16V9"/>'),pie:svg('<path d="M21.21 15.89A10 10 0 1 1 8 2.83"/><path d="M22 12A10 10 0 0 0 12 2v10Z"/>'),trend:svg('<path d="m3 17 6-6 4 3 8-10m-6 0h6v6"/>'),compare:svg('<path d="M4 7h16m-4-4 4 4-4 4M20 17H4m4-4-4 4 4 4"/>'),book:svg('<path d="M12 5c-4-3-8-1-9 0v15c2-2 6-3 9-1 3-2 7-1 9 1V5c-2-2-6-3-9 0v14"/>'),calendar:svg('<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 11h18"/>'),bell:svg('<path d="M5 17h14l-2-3V9a5 5 0 0 0-10 0v5l-2 3Zm5 3h4"/>'),history:svg('<path d="M3 12a9 9 0 1 0 3-7L3 8m0-5v5h5m4-1v5l3 2"/>'),settings:svg('<circle cx="12" cy="12" r="3"/><path d="m10 3-1 3-3 1-3-1v4l3 2-1 3-2 2 3 3 3-2 3 1 2 2 3-2-1-3 2-3 3-1-1-4-3-1-2-3-4 1Z"/>')};
  function hydrate(){if(typeof document==='undefined')return;document.querySelectorAll('[data-icon]').forEach(el=>{if(icons[el.dataset.icon]&&!el.firstElementChild)el.innerHTML=icons[el.dataset.icon];});}
  const heading=(title,subtitle,controls='')=>'<div class="portal-hero"><div><h2>'+esc(title)+'</h2><p>'+esc(subtitle)+'</p></div>'+controls+'</div>';
  const period=days=>'<label class="portal-period">Período<select data-portal-period>'+[[30,'Últimos 30 días'],[90,'Últimos 90 días'],[365,'Último año'],[0,'Todo el historial']].map(([n,t])=>'<option value="'+n+'" '+(Number(days)===n?'selected':'')+'>'+t+'</option>').join('')+'</select></label>';
  const coverage=m=>{const t=m.trend.at(-1);return t&&t.pending?'<small class="portal-load-warning">Carga incompleta: '+t.total+' de '+t.expected+' · última jornada</small>':'';};
  const localize=(html,activity)=>['Colonia','COYFD'].includes(activity)?html.replaceAll('Equipos y deportistas','Grupos y participantes').replaceAll('Equipos de la actividad autorizada','Grupos de la actividad').replaceAll('Todos los equipos','Todos los grupos').replaceAll('Equipo / categoría','Grupo / categoría').replaceAll('Comparar jugadores','Comparar participantes').replaceAll('Intercambiar jugadores','Intercambiar participantes').replaceAll('Elegir jugador','Elegir participante').replaceAll('Equipo · promedio por jugador','Grupo · promedio por participante').replace(/>Jugador ([12])</g,'>Participante $1<'):html;
  const cards=m=>'<div class="portal-stats">'+[['users','Integrantes',m.roster,'#256fe5','#e7efff'],['check','Asistencia',percentage(m.present,m.total),'#17945d','#e6f6ed'],['chart','Evaluaciones',m.evaluations,'#7855bd','#efe9fc'],['trend','Observaciones',m.observed,'#0b9279','#e4f5f0']].map(([icon,label,n,color,tint])=>'<article style="--stat-color:'+color+';--stat-tint:'+tint+'"><span class="portal-stat-icon" aria-hidden="true">'+icons[icon]+'</span><div><span>'+label+'</span><strong>'+n+'</strong>'+(icon==='check'?coverage(m):'')+'</div></article>').join('')+'</div>';
  function lineChart(series,{min=0,max=100,unit='%',label='Evolución de asistencia'}={}){
    const all=series.flatMap(s=>s.points),dates=[...new Set(all.map(p=>p.date))].sort();
    if(!dates.length)return '<p class="portal-chart-empty">Sin datos registrados en este período.</p>';
    const x=date=>42+(dates.length===1?240:dates.indexOf(date)*500/(dates.length-1)),y=value=>165-(value-min)*130/(max-min);
    let html='<svg class="portal-chart" viewBox="0 0 580 205" role="img" aria-label="'+esc(label)+'">';
    for(let i=0;i<5;i++){const n=min+(max-min)*i/4;html+='<line x1="42" y1="'+y(n)+'" x2="550" y2="'+y(n)+'" stroke="#e8eff9"/><text x="4" y="'+(y(n)+4)+'" fill="#6e83a5" font-size="9">'+Math.round(n)+unit+'</text>';}
    for(const s of series){const points=s.points.filter(p=>Number.isFinite(p.value)).sort((a,b)=>a.date.localeCompare(b.date));html+='<polyline fill="none" stroke="'+s.color+'" stroke-width="2.7" stroke-linecap="round" stroke-linejoin="round" points="'+points.map(p=>x(p.date)+','+y(p.value)).join(' ')+'"/>';for(const p of points)html+='<circle cx="'+x(p.date)+'" cy="'+y(p.value)+'" r="3.5" fill="white" stroke="'+s.color+'" stroke-width="2"><title>'+esc(s.name)+' · '+esc(p.date)+' · '+fmt(p.value)+unit+'</title></circle>';}
    const tick=dates.filter((_,i)=>i===0||i===dates.length-1||i%Math.ceil(dates.length/5)===0);
    for(const date of tick)html+='<text x="'+x(date)+'" y="190" text-anchor="middle" fill="#6e83a5" font-size="9">'+esc(date.slice(8)+'/'+date.slice(5,7))+'</text>';
    return html+'</svg><div class="portal-legend">'+series.map(s=>'<span style="--player-color:'+s.color+'">'+esc(s.name)+'</span>').join('')+'</div>';
  }
  const chart=m=>lineChart([{name:'Asistencia · P y T',color:'#256fe5',points:m.trend.slice(-12).map(t=>({date:t.date,value:100*t.present/t.total}))}]);
  const action=(id,icon,text)=>'<button type="button" class="btn-sec" data-portal-tab="'+id+'"><span class="portal-icon" aria-hidden="true">'+icons[icon]+'</span>'+text+'</button>';
  const attrs=p=>' data-cat="'+esc(p.categoria)+'" data-eq="'+esc(p.equipo||'General')+'"';
  const playerAction=(p,type,text)=>'<button type="button" class="btn-sec" data-portal-player="'+esc(p.jugador)+'" data-action="'+type+'"'+attrs(p)+'>'+text+'</button>';
  function groupData(data,cat,eq){if(!cat)return data;const keep=r=>r.categoria===cat&&(r.equipo||'General')===eq;return {...data,padron:(data.padron||[]).filter(keep),asistencia:(data.asistencia||[]).filter(keep),evaluaciones:(data.evaluaciones||[]).filter(keep)};}
  function teamTable(m){return '<div class="portal-table"><table><thead><tr><th>Equipo / categoría</th><th>Integrantes</th><th>Asistencia</th><th></th></tr></thead><tbody>'+m.groups.filter(g=>g.n).map(g=>'<tr><th scope="row">'+esc(g.cat)+' · '+esc(g.eq)+'</th><td>'+g.n+'</td><td><span class="portal-tag">'+percentage(g.present,g.total)+'</span></td><td><button type="button" class="btn-sec" data-portal-team="1" data-cat="'+esc(g.cat)+'" data-eq="'+esc(g.eq)+'">Abrir lista</button></td></tr>').join('')+'</tbody></table>'+(m.roster?'':'<p class="portal-note">No hay deportistas cargados para esta actividad. El padrón se administra según los permisos de tu cuenta.</p>')+'</div>';}
  function views(data,date,activity,session,options={}){
    const {days=30,cat='',eq='General',label=v=>v,compact=false}=options,selected=groupData(data,cat,eq),m=base.summarize(selected,date,days),all=base.summarize(data,date,days),demo=session?.modoDemo;
    const subtitle=(demo?'Demostración · ':'')+activity+(cat?' · '+cat+' · '+eq:' · Todos los equipos')+' · Hasta '+date;
    const note='<p class="hint">P y T cuentan como presentes. El porcentaje usa los registros de asistencia marcados del período seleccionado.</p>';
    const sessions=m.trend.slice(-5).reverse().map(t=>'<div class="portal-session"><span class="portal-dot" aria-hidden="true"></span><div>'+esc(t.date.slice(8)+'/'+t.date.slice(5,7))+'<small>'+t.present+' presentes de '+t.total+' registros'+(t.pending?' · Carga incompleta: '+t.total+' de '+t.expected:'')+'</small></div><b>'+percentage(t.present,t.total)+'</b></div>').join('')||'<p class="hint">Todavía no hay jornadas registradas.</p>';
    const roster=compact?'':(selected.padron||[]).map(p=>{const metric=base.playerSummary(data,{player:p.jugador,cat:p.categoria,eq:p.equipo||'General',end:date,days:Number(days)});return '<tr><th scope="row">'+esc(label(p.jugador))+'</th><td>'+esc(p.categoria)+' · '+esc(p.equipo||'General')+'</td><td>'+((metric?.attendance??null)===null?'Sin datos':Math.round(metric.attendance)+'%')+'</td><td>'+playerAction(p,'evaluate','Evaluar')+' '+playerAction(p,'compare','Comparar')+'</td></tr>';}).join('');
    const rosterHtml='<div class="card"><h3>Plantel del grupo seleccionado</h3><div class="portal-table"><table><thead><tr><th>Deportista</th><th>Grupo</th><th>Asistencia</th><th>Acciones</th></tr></thead><tbody>'+roster+'</tbody></table>'+(roster?'':'<p class="hint">Elegí un grupo con deportistas para consultar sus fichas.</p>')+'</div></div>';
    const focus=(selected.padron||[]).map(p=>({p,dua:(data.fichas||{})[p.id]?.dua||options.dua?.(p.jugador),metric:base.playerSummary(data,{player:p.jugador,cat:p.categoria,eq:p.equipo||'General',end:date,days:Number(days)})})).filter(x=>Object.values(x.dua||{}).some(Boolean)||x.metric?.semaforo.A||x.metric?.semaforo.R);
    const following=focus.map(({p,dua,metric})=>'<div class="portal-session"><span class="portal-avatar-sm" aria-hidden="true">'+esc(label(p.jugador).trim().charAt(0))+'</span><div><strong>'+esc(label(p.jugador))+'</strong><small>'+esc(p.categoria)+' · '+esc(p.equipo||'General')+' · '+(metric?metric.semaforo.A+' amarillos · '+metric.semaforo.R+' rojos':'Sin observaciones')+'</small></div>'+(Object.values(dua||{}).some(Boolean)?'<button type="button" class="btn-sec" data-portal-dua="'+esc(p.jugador)+'"'+attrs(p)+'>Ver seguimiento</button>':compact?'':playerAction(p,'evaluate','Ver ficha'))+'</div>').join('');
    const result = compact?{
      inicio:base.views(data,date,activity,session,{compact:true}).inicio,
      equipos:heading('Equipos',activity)+'<div class="card">'+teamTable(all)+'</div>',
      seguimiento:heading('Alerta individual',activity)+'<div class="card">'+(following||'<p class="hint">Sin observaciones ni alertas individuales.</p>')+'</div>'
    }:{
      inicio:heading(session?.rol==='Profe'?'Hola, Profe':'Panel Muni360',subtitle,period(days))+cards(m)+'<div class="portal-grid"><section class="card"><h3>Asistencia</h3>'+chart(m)+'</section><section class="card"><h3>Últimas jornadas</h3>'+sessions+'</section></div><section class="card"><h3>Accesos rápidos</h3><div class="portal-actions">'+action('asistencia','check','Lista')+action('evaluacion','chart','Evaluar')+action('ugi','book','Herramientas')+'</div></section>',
      equipos:heading('Equipos y deportistas',subtitle,period(days))+'<div class="card"><h3>Equipos</h3>'+teamTable(all)+'</div>'+rosterHtml,
      seguimiento:heading('Alerta individual',subtitle,period(days))+cards(m)+'<div class="card"><h3>Observaciones y apoyos</h3>'+(following||'<p class="portal-note">Sin observaciones ni alertas individuales en este período.</p>')+'</div><div class="portal-actions">'+action('analisis','pie','Ver análisis')+'</div>',
      avisos:''
    };
    return Object.fromEntries(Object.entries(result).map(([key,html])=>[key,localize(html,activity)]));
  }
  function radar(series,dimensions){
    if(dimensions.length<3||dimensions.length>16)return '<p class="hint">El radar requiere entre 3 y 16 dimensiones con notas para ambos jugadores. La comparación completa está en las barras.</p>';
    const point=(i,n)=>[180+105*n/10*Math.cos(-Math.PI/2+i*2*Math.PI/dimensions.length),160+105*n/10*Math.sin(-Math.PI/2+i*2*Math.PI/dimensions.length)];
    let out='<svg class="portal-radar" viewBox="0 0 360 330" role="img" aria-label="Radar comparativo en escala de uno a diez">';
    for(const n of [2,4,6,8,10])out+='<polygon fill="none" stroke="#e3ebf7" points="'+dimensions.map((_,i)=>point(i,n).join(',')).join(' ')+'"/>';
    dimensions.forEach((d,i)=>{const p=point(i,10),l=point(i,13.1);out+='<line x1="180" y1="160" x2="'+p[0]+'" y2="'+p[1]+'" stroke="#e3ebf7"/><text x="'+l[0]+'" y="'+l[1]+'" text-anchor="middle" dominant-baseline="middle" font-size="10" fill="#52657b">'+(i+1)+'</text>';});
    for(const s of series)out+='<polygon fill="'+s.color+'18" stroke="'+s.color+'" stroke-width="2" '+(s.dashed?'stroke-dasharray="5 4"':'')+' points="'+dimensions.map((d,i)=>point(i,s.values[d]).join(',')).join(' ')+'"/>';
    return out+'</svg><p class="hint">'+dimensions.map((d,i)=>(i+1)+'. '+esc(d)).join(' · ')+'</p>';
  }
  function evaluationTrend(data,{player,cat,eq,end,days}){
    const start=Number(days)?new Date(Date.parse(end+'T12:00:00Z')-(Number(days)-1)*86400000).toISOString().slice(0,10):'0000-01-01',byDate=new Map();
    for(const r of data.evaluaciones||[]){if(r.jugador!==player||r.categoria!==cat||(r.equipo||'General')!==eq||r.fecha<start||r.fecha>end)continue;const notes=Object.values(r.notas||{}).filter(n=>typeof n==='number'&&Number.isFinite(n)&&n>=1&&n<=10);if(!notes.length)continue;if(!byDate.has(r.fecha))byDate.set(r.fecha,[]);byDate.get(r.fecha).push(...notes);}
    return [...byDate].sort(([a],[b])=>a.localeCompare(b)).map(([date,ns])=>({date,value:ns.reduce((a,b)=>a+b,0)/ns.length}));
  }
  function comparison(data,options){
    const {cat,eq,end,days=30,label=v=>v,showAvg=true}=options,roster=[...new Set((data.padron||[]).filter(p=>p.categoria===cat&&(p.equipo||'General')===eq).map(p=>p.jugador))].sort((a,b)=>a.localeCompare(b,'es'));
    const players=options.players?.length?options.players:roster.slice(0,2),a=players[0]&&base.playerSummary(data,{player:players[0],cat,eq,end,days}),b=players[1]&&base.playerSummary(data,{player:players[1],cat,eq,end,days});
    let extra='';
    if(a&&b&&players[0]!==players[1]){
      const dimensions=Object.keys(a.dimensions).filter(d=>b.dimensions[d]).sort((x,y)=>x.localeCompare(y,'es')),series=[{name:label(players[0]),color:'#326be6',values:Object.fromEntries(dimensions.map(d=>[d,a.dimensions[d].average]))},{name:label(players[1]),color:'#10a37b',values:Object.fromEntries(dimensions.map(d=>[d,b.dimensions[d].average]))}];
      if(showAvg){const summaries=roster.map(player=>base.playerSummary(data,{player,cat,eq,end,days}));const values=Object.fromEntries(dimensions.map(d=>{const ns=summaries.map(m=>m?.dimensions[d]?.average).filter(Number.isFinite);return [d,ns.reduce((x,y)=>x+y,0)/ns.length];}));series.unshift({name:'Equipo · promedio por jugador',color:'#94a3b8',values,dashed:true});}
      extra='<details class="card portal-details" open><summary>Radar y evolución comparada</summary><div class="portal-grid"><section><h3>Perfil de competencias</h3>'+radar(series,dimensions)+'<div class="portal-legend">'+series.map(s=>'<span style="--player-color:'+s.color+'">'+esc(s.name)+'</span>').join('')+'</div></section><section><h3>Evolución de evaluaciones</h3>'+lineChart(players.map((player,i)=>({name:label(player),color:i?'#10a37b':'#326be6',points:evaluationTrend(data,{player,cat,eq,end,days})})),{min:0,max:10,unit:'',label:'Evolución de notas registradas'})+'<p class="hint">Cada punto promedia las notas válidas registradas en esa fecha. La referencia de equipo promedia a los jugadores con datos en cada dimensión.</p></section></div></details>';
    }
    return localize(base.comparison(data,{...options,extra}),options.activity);
  }
  function agenda(horarios,activity){const rows=horarios.filter(h=>h.actividad===activity);return heading('Horarios y agenda',activity)+'<div class="card"><h3>Horarios habituales publicados</h3>'+(rows.length?rows.map(h=>'<div class="portal-session"><span class="portal-icon" aria-hidden="true">'+icons.calendar+'</span><div><strong>'+esc(h.categoria)+' · '+esc(h.equipo)+'</strong><small>'+esc(h.dias)+' · '+esc(h.horario)+'</small><small>'+esc(h.lugar)+'</small></div></div>').join(''):'<p class="portal-note">Todavía no hay horarios publicados en el catálogo para esta actividad.</p>')+'<p class="hint">Los cambios, partidos y suspensiones se sumarán cuando se habilite Comunidad Muni.</p><div class="portal-actions"><a href="/comunidad/">Ver qué es Comunidad Muni</a></div></div>';}
  function filterFeed(items,{activity,cat,eq}){return items.filter(a=>(a.actividad==='General'||a.actividad===activity)&&(!a.categoria||!cat||a.categoria===cat)&&(!a.equipo||!cat||a.equipo===eq)).sort((a,b)=>String(b.creado_at||b.created_at||'').localeCompare(String(a.creado_at||a.created_at||'')));}
  function feed(state,context){
    return heading('Comunidad y avisos',context.activity)+'<div class="card"><h3>Comunidad Muni · Próximamente</h3><p class="portal-note">La cartelera de avisos y notificaciones para familias y deportistas todavía no está habilitada. Cuando se active, desde acá vas a poder ver los comunicados de '+esc(context.activity)+'.</p><div class="portal-actions"><a href="/comunidad/">Ver qué va a ser Comunidad Muni</a></div></div>';
  }
  return {...base,views,comparison,agenda,feed,filterFeed,evaluationTrend,lineChart,radar,hydrate};
});
