// Read-only projection of the current season. Included in both bridge variants.
function tablasAsistenciaHorizontalUGI(state,activity){
 var groups=new Map(),out={},activityDates=new Set(),food=activity==='Colonia',inactive=new Set();
 var norm=function(v){return String(v||'').trim().toLocaleLowerCase('es');};
 // Cada pestaña sigue a un grupo por su ID (grupoId); sin ID, por el nombre.
 var porNombre=new Map(),porGrupo={};
 function ensure(r){
  var cat=String(r.categoria||'Sin categoría').trim(),eq=String(r.equipo||'General').trim()||'General',nombre=JSON.stringify([cat,eq]);
  var key=r.grupoId?'id:'+r.grupoId:(porNombre.get(nombre)||nombre);
  if(!groups.has(key))groups.set(key,{cat:cat,eq:eq,grupoId:r.grupoId||'',people:new Map(),aliases:new Map(),dates:new Set(),rows:[]});
  if(!porNombre.has(nombre))porNombre.set(nombre,key);
  return groups.get(key);
 }
 (state.padron||[]).forEach(function(p){
  // Una baja no figura en el plantel; si tiene registros, aparece con su historial marcada como baja.
  if(p.activo===false){if(p.id)inactive.add('id:'+p.id);return;}
  var g=ensure(p),name=String(p.jugador||'').trim();if(!name)return;
  var id=p.id?'id:'+p.id:'nombre:'+norm(name);
  if(!g.people.has(id))g.people.set(id,{name:name,marks:new Map()});
  if(!g.aliases.has(norm(name)))g.aliases.set(norm(name),new Set());g.aliases.get(norm(name)).add(id);
 });
 (state.asistencia||[]).forEach(function(r){
  var date=r.fecha;
  if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date+'T12:00:00Z'))||new Date(date+'T12:00:00Z').toISOString().slice(0,10)!==date)return;
  var g=ensure(r),name=String(r.jugador||'').trim();if(!name)return;
  var aliases=g.aliases.get(norm(name)),id=r.jugadorId?'id:'+r.jugadorId:aliases&&aliases.size===1?Array.from(aliases)[0]:'nombre:'+norm(name);
  if(!g.people.has(id))g.people.set(id,{name:inactive.has(id)?name+' (baja)':name,marks:new Map()});
  g.dates.add(date);activityDates.add(date);
  var match=String(r.estado||'').match(/^([PAT])(?:\s*\||\s+Sem:[VARN]\s*$|\s*$)/);if(!match)return;
  var marks=g.people.get(id).marks;if(!marks.has(date))marks.set(date,new Set());var withFood=food&&['P','T'].indexOf(match[1])>=0&&/(?:^|\|)\s*(?:🍴\s*)?(?:Comida|Comedor)\s*(?:\||$)/i.test(String(r.estado||''));marks.get(date).add(match[1]+(withFood?' 🍴':''));
 });
 Array.from(groups.values()).sort(function(a,b){return a.cat.localeCompare(b.cat,'es',{numeric:true})||a.eq.localeCompare(b.eq,'es',{numeric:true});}).forEach(function(g){
  var label='Asist · '+g.cat+(g.eq==='General'?'':' · '+g.eq),clean=label.replace(/[\[\]:*?\/\\]/g,'-');
  // Append a stable suffix if sanitizing/truncating can otherwise merge tab names.
  if(clean!==label||clean.length>95){var hash=2166136261;for(var i=0;i<label.length;i++)hash=Math.imul(hash^label.charCodeAt(i),16777619);clean=clean.slice(0,85)+' · '+(hash>>>0).toString(16);}
  var title=clean,suffix=2;while(Object.prototype.hasOwnProperty.call(out,title))title=clean.slice(0,90)+' · '+suffix++;
  var dates=Array.from(activityDates).sort(),people=Array.from(g.people.values()).sort(function(a,b){return a.name.localeCompare(b.name,'es',{numeric:true});});
  var rows=[['Jugador'].concat(dates.map(function(d){return d.slice(8,10)+'/'+d.slice(5,7)+'/'+d.slice(0,4);}))];
  people.forEach(function(p){rows.push([p.name].concat(dates.map(function(d){var marks=p.marks.get(d);return !marks||!marks.size?'':marks.size>1?'Revisar':Array.from(marks)[0];})));});
  var totals=dates.map(function(d){
   var t={valid:0,present:0,meals:0,without:0,conflict:false};
   people.forEach(function(p){var marks=p.marks.get(d);if(!marks||!marks.size)return;if(marks.size>1){t.conflict=true;return;}t.valid++;var mark=Array.from(marks)[0];if(mark.charAt(0)==='P'||mark.charAt(0)==='T'){t.present++;if(mark.indexOf('🍴')>=0)t.meals++;else t.without++;}});
   return t;
  });
  function totalRow(label,key){return [label].concat(totals.map(function(t){return t.conflict?'Revisar':t.valid?t[key]:'Sin registros';}));}
  rows.push(totalRow('Total presentes','present'));
  if(food){rows.push(totalRow('Total comedor','meals'));rows.push(totalRow('Total vianda','without'));}
  out[title]=rows;if(g.grupoId)porGrupo[g.grupoId]=title;
 });
 Object.defineProperty(out,'gruposAsist',{value:porGrupo,enumerable:false});
 return out;
}
// Renombra en el lugar la pestaña de un grupo (identificada por el metadato muni360.grupoId) y marca
// con su ID las pestañas que todavía no lo tienen. Devuelve la cantidad de cambios.
function pestanasAsistPorGrupoUGI(sheet,porGrupo){
 var ids=Object.keys(porGrupo||{});if(!ids.length)return 0;
 var info=Sheets.Spreadsheets.get(sheet,{fields:'sheets(properties(sheetId,title),developerMetadata(metadataId,metadataKey,metadataValue))'}).sheets||[];
 var porId={},porTitulo={},req=[];
 info.forEach(function(s){porTitulo[s.properties.title]=s;(s.developerMetadata||[]).forEach(function(m){if(m.metadataKey==='muni360.grupoId')porId[m.metadataValue]=s;});});
 function marcada(s){return (s.developerMetadata||[]).some(function(m){return m.metadataKey==='muni360.grupoId';});}
 ids.forEach(function(id){
  var title=porGrupo[id],tab=porId[id],ocupada=porTitulo[title];
  if(tab){
   if(tab.properties.title===title)return;
   // Una pestaña vieja sin ID con el nombre nuevo se aparta para no perder datos.
   if(ocupada&&ocupada!==tab){if(marcada(ocupada))return;req.push({updateSheetProperties:{properties:{sheetId:ocupada.properties.sheetId,title:(title.slice(0,85)+' · anterior')},fields:'title'}});}
   req.push({updateSheetProperties:{properties:{sheetId:tab.properties.sheetId,title:title},fields:'title'}});
   porTitulo[title]=tab;
  }else if(ocupada&&!marcada(ocupada)){
   req.push({createDeveloperMetadata:{developerMetadata:{metadataKey:'muni360.grupoId',metadataValue:id,location:{sheetId:ocupada.properties.sheetId},visibility:'DOCUMENT'}}});
  }
 });
 if(req.length)Sheets.Spreadsheets.batchUpdate({requests:req},sheet);
 return req.length;
}
