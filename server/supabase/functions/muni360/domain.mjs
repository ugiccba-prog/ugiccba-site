'use strict';
import {randomUUID,createHash,createHmac} from 'node:crypto';
import {AccessError,equipoRestringido,equipoAsignado,evaluacionesHabilitadas} from './policy.mjs';
const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const sha=v=>createHash('sha256').update(typeof v==='string'?v:JSON.stringify(canonical(v))).digest('hex');
const copy=v=>JSON.parse(JSON.stringify(v));
const same=(a,b)=>String(a||'').trim().toLocaleLowerCase('es')===String(b||'').trim().toLocaleLowerCase('es');
const resource=d=>['DUA','LEGAJO','RECONOCIMIENTO'].includes(d.tipo)?JSON.stringify([d.tipo==='DUA'?'DUA':'LEGAJO',d.subjectId]):JSON.stringify([d.tipo,String(d.categoria||'').trim().toLowerCase(),String(d.equipo||'').trim().toLowerCase(),d.fecha||'',String(d.jugador||'').trim().toLowerCase()]);
const empty=()=>({padron:[],asistencia:[],evaluaciones:[],fichas:{},gestos:[],email:'',sesiones:[]});
const activo=r=>r.activo!==false;
const MANAGERS=['Coordinación','Dirección UGI'];
function invalid(message){throw new AccessError('VALIDACION',message,400);}
// --- Padrón desde Sheets (CargaPadron) -------------------------------------
// Compara la planilla con el padrón guardado. No escribe nada: devuelve el plan.
const fold=v=>String(v??'').normalize('NFD').replace(/\p{M}/gu,'').toLocaleLowerCase('es').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const nameKey=v=>fold(v).split(' ').filter(Boolean).sort().join(' ');
const tidy=v=>String(v??'').replace(/\s+/g,' ').trim();
function padronRow(r,i){
  const apellido=tidy(r?.apellido),nombre=tidy(r?.nombre),jugador=tidy(apellido||nombre?apellido+' '+nombre:r?.jugador);
  return {fila:Number.isInteger(r?.fila)?r.fila:i+2,categoria:tidy(r?.categoria),equipo:tidy(r?.equipo)||'General',jugador,dni:String(r?.dni??'').replace(/[.\s]/g,''),key:nameKey(jugador)};
}
function planPadron(state,rawRows){
  const rows=(Array.isArray(rawRows)?rawRows:[]).map(padronRow),people=state.padron,errores=[],items=[],seen=new Set(),used=new Set(),dniRows=new Map(),nameRows=new Map();
  const err=(row,motivo)=>errores.push({fila:row.fila,jugador:row.jugador,motivo});
  const looseSeen=row=>{const m=people.filter(p=>nameKey(p.jugador)===row.key);if(row.key&&m.length===1)seen.add(m[0].id);};
  const byDni=new Map(people.filter(p=>p.dni).map(p=>[p.dni,p]));
  let sinCambios=0;
  for(const row of rows){
    if(!row.jugador){err(row,'Falta el nombre y apellido.');continue;}
    if(!row.categoria){err(row,'Falta el equipo o grupo.');looseSeen(row);continue;}
    if(row.dni&&!/^\d{7,8}$/.test(row.dni)){err(row,'DNI inválido: tiene que tener 7 u 8 números.');looseSeen(row);continue;}
    if(row.dni){if(dniRows.has(row.dni)){err(row,'DNI repetido: ya figura en la fila '+dniRows.get(row.dni)+'.');looseSeen(row);continue;}dniRows.set(row.dni,row.fila);}
    const prior=nameRows.get(row.key);
    if(prior&&(!row.dni||!prior.dni)){err(row,'Nombre repetido (fila '+prior.fila+'): agregá el DNI para distinguirlas.');looseSeen(row);continue;}
    if(!prior)nameRows.set(row.key,{fila:row.fila,dni:row.dni});
    let match=row.dni?byDni.get(row.dni)||null:null,porDni=Boolean(match);
    if(!match){
      const cands=people.filter(p=>nameKey(p.jugador)===row.key&&!(row.dni&&p.dni&&p.dni!==row.dni));
      const sameGroup=cands.filter(p=>same(p.categoria,row.categoria)&&same(p.equipo,row.equipo)),pick=sameGroup.length?sameGroup:cands;
      if(pick.length>1){err(row,'Hay más de una persona con ese nombre en el padrón. Agregá el DNI.');cands.forEach(p=>seen.add(p.id));continue;}
      match=pick[0]||null;
      if(match&&!activo(match)){err(row,'La coincidencia por nombre corresponde a una inscripción inactiva. Dirección debe verificar la identidad antes de reincorporarla.');seen.add(match.id);continue;}
    }
    if(!match){items.push({fila:row.fila,row,person:null,alta:true});continue;}
    if(used.has(match.id)){err(row,'Esa persona ya figura en otra fila.');seen.add(match.id);continue;}
    used.add(match.id);seen.add(match.id);
    const reactiva=!activo(match),mueve=!(same(match.categoria,row.categoria)&&same(match.equipo,row.equipo)),renombra=porDni&&tidy(match.jugador)!==row.jugador,agregaDni=Boolean(row.dni&&!match.dni);
    if(!reactiva&&!mueve&&!renombra&&!agregaDni){sinCambios++;continue;}
    items.push({fila:row.fila,row,person:match,reactiva,mueve,renombra,agregaDni});
  }
  // La API exige una lectura completa y reciente. Una planilla vacía o con errores nunca propone bajas.
  const confiable=rows.length>0&&errores.length===0&&items.length+sinCambios===rows.length;
  const bajasPropuestas=confiable?people.filter(p=>activo(p)&&!seen.has(p.id)).map(p=>({id:p.id,jugador:p.jugador,categoria:p.categoria,equipo:p.equipo})):[];
  const plan={items,errores,sinCambios,bajasPropuestas,totalFilas:rows.length,sinBajas:!confiable};
  plan.hash=sha({rows,items:items.map(i=>[i.fila,i.row.categoria,i.row.equipo,i.row.jugador,i.row.dni,i.person?.id||null,Boolean(i.reactiva),Boolean(i.mueve),Boolean(i.renombra),Boolean(i.agregaDni)]),bajas:bajasPropuestas.map(b=>b.id),errores,sinCambios});
  return plan;
}
function previewPadron(state,rows,actor){
  const plan=planPadron(state,rows),at=i=>({categoria:i.person.categoria,equipo:i.person.equipo}),item=i=>({fila:i.fila,jugador:i.row.jugador,categoria:i.row.categoria,equipo:i.row.equipo,conDni:Boolean(i.row.dni)});
  return {altas:plan.items.filter(i=>i.alta).map(item),movimientos:plan.items.filter(i=>i.mueve).map(i=>({...item(i),de:at(i)})),reactivaciones:plan.items.filter(i=>i.reactiva).map(item),correcciones:plan.items.filter(i=>(i.renombra||i.agregaDni)&&!i.alta).map(i=>({...item(i),antes:i.person.jugador,cambios:[i.renombra?'nombre':null,i.agregaDni?'DNI':null].filter(Boolean)})),sinCambios:plan.sinCambios,bajasPropuestas:plan.bajasPropuestas,errores:plan.errores,totalFilas:plan.totalFilas,sinBajas:plan.sinBajas,puedeConfirmarBajas:MANAGERS.includes(actor.rol),hash:plan.hash};
}
function text(v,max=160){if(typeof v!=='string'||!v.trim()||v.length>max||['__proto__','constructor','prototype'].includes(v.trim().toLowerCase()))invalid('Texto obligatorio o demasiado extenso.');return v.trim();}
function member(state,d){const matches=state.padron.filter(p=>activo(p)&&same(p.categoria,d.categoria)&&same(p.equipo,d.equipo)&&same(p.jugador,d.jugador));if(matches.length!==1)invalid('Deportista inexistente o duplicado en el grupo.');return matches[0];}
function validateDate(date){if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date)invalid('Fecha inválida.');}
function applyOperation(before,d,actor,{idSecret,now=()=>new Date().toISOString()}={}){
  // An entire Excel workbook is validated and applied to one immutable copy.
  // If any group is invalid, no operation can be committed.
  if(d.tipo==='ALTA_PADRON_LOTE'){
    if(!Array.isArray(d.grupos)||!d.grupos.length||d.grupos.length>500)invalid('Grupos de importación inválidos.');
    const total=d.grupos.reduce((n,g)=>n+(Array.isArray(g?.jugadores)?g.jugadores.length:501),0);
    if(total<1||total>500)invalid('Cargá entre 1 y 500 deportistas por archivo.');
    const groupKeys=new Set(),dniKeys=new Set();let state=copy(before);
    for(const g of d.grupos){
      text(g.categoria);text(g.equipo);
      const key=JSON.stringify([g.categoria.trim().toLocaleLowerCase('es'),g.equipo.trim().toLocaleLowerCase('es')]);
      if(groupKeys.has(key))invalid('Dos grupos tienen el mismo destino. Unificá el Excel antes de cargar.');
      groupKeys.add(key);
      for(const j of g.jugadores){
        if(j.dni){if(dniKeys.has(j.dni))invalid('Un DNI figura en dos grupos del mismo archivo. Revisá la asignación.');dniKeys.add(j.dni);}
      }
      state=applyOperation(state,{tipo:'ALTA_PADRON',categoria:g.categoria,equipo:g.equipo,jugadores:g.jugadores},actor,{idSecret,now});
    }
    return state;
  }
  if(d.tipo==='PADRON_SYNC'){
    if(!Array.isArray(d.rows)||new TextEncoder().encode(JSON.stringify(d.rows)).byteLength>2000000)invalid('El padrón completo excede la capacidad de una operación. No se aplicaron cambios.');
    const plan=planPadron(before,d.rows);
    if(d.hash!==plan.hash)throw new AccessError('CONFLICTO','La planilla o el padrón cambiaron desde que los revisaste. Volvé a revisar antes de aplicar.',409);
    const bajas=Array.isArray(d.bajas)?d.bajas:[];
    if(bajas.length>d.rows.length+before.padron.length||bajas.some(id=>typeof id!=='string'))invalid('Bajas inválidas.');
    if(bajas.length&&!MANAGERS.includes(actor.rol))throw new AccessError('PERMISOS','Solo Coordinación o Dirección autorizan una baja.');
    const proposed=new Set(plan.bajasPropuestas.map(b=>b.id));
    if(new Set(bajas).size!==bajas.length||bajas.some(id=>!proposed.has(id)))invalid('Una de las bajas ya no corresponde. Volvé a revisar.');
    const s=copy(before),byId=new Map(s.padron.map(p=>[p.id,p]));
    if(plan.items.some(i=>i.row.dni)&&!actor.capabilities.verDni)throw new AccessError('PERMISOS','No tenés permiso para cargar DNI.');
    for(const i of plan.items){
      const r=i.row;
      if(i.alta){s.padron.push({id:r.dni?createHmac('sha256',idSecret).update(r.dni).digest('hex'):randomUUID(),categoria:r.categoria,equipo:r.equipo,jugador:r.jugador,dni:r.dni});continue;}
      const p=byId.get(i.person.id);
      if(i.reactiva){delete p.activo;delete p.bajaFecha;delete p.bajaPor;}
      if(i.mueve){p.categoria=r.categoria;p.equipo=r.equipo;}
      if(i.renombra)p.jugador=r.jugador;
      if(i.agregaDni)p.dni=r.dni;
    }
    for(const id of bajas)Object.assign(byId.get(id),{activo:false,bajaFecha:now().slice(0,10),bajaPor:actor.nombre});
    return s;
  }
  const s=copy(before);d=copy(d);for(const k of ['categoria','equipo','jugador'])if(typeof d[k]==='string')d[k]=d[k].trim();
  if(['ASISTENCIA','EVALUACION','ALTA_PADRON','BAJA_PADRON','DUA','LEGAJO','RECONOCIMIENTO'].includes(d.tipo)){text(d.categoria);text(d.equipo);}
  if(['ASISTENCIA','EVALUACION','RECONOCIMIENTO'].includes(d.tipo))validateDate(d.fecha);
  let p;
  if(['EVALUACION','BAJA_PADRON','DUA','LEGAJO','RECONOCIMIENTO'].includes(d.tipo))p=member(s,d);
  if(['DUA','LEGAJO','RECONOCIMIENTO'].includes(d.tipo)&&p.id!==d.subjectId)invalid('La identidad no coincide con el padrón.');
  const inGroup=r=>same(r.categoria,d.categoria)&&same(r.equipo,d.equipo);
  if(d.tipo==='ASISTENCIA'){
    if(!d.datos||Array.isArray(d.datos)||!Object.keys(d.datos).length||Object.keys(d.datos).length>500)invalid('Lista inválida.');
    const roster=s.padron.filter(r=>inGroup(r)&&activo(r));
    if(roster.length!==Object.keys(d.datos).length)throw new AccessError('CONFLICTO','El plantel cambió. Revisá la lista.',409);
    const rows=Object.entries(d.datos).map(([jugador,estado])=>{
      const person=member(s,{...d,jugador});
      if(typeof estado!=='string'||!/^[PATN](?: \| 🍴 Comida)? \| Sem:[VARN]$/.test(estado))invalid('Asistencia o semáforo inválido.');
      if(estado.includes('Comida')&&(d.deporte!=='Colonia'||estado.startsWith('A')))invalid('La comida se registra solo en Colonia y para participantes presentes.');
      if(d.clima&&!['N','Vapor','Fuego','Agua'].includes(d.clima))invalid('Clima inválido.');
      if(d.puntosCiudad&&!/^\+?\d{1,3}$/.test(String(d.puntosCiudad)))invalid('Puntos inválidos.');
      return {fecha:d.fecha,categoria:d.categoria,equipo:d.equipo,jugador,jugadorId:person.id,estado,clima:d.clima||'N',puntosCiudad:d.puntosCiudad||''};
    });
    s.asistencia=s.asistencia.filter(r=>!(inGroup(r)&&r.fecha===d.fecha)).concat(rows);
  }else if(d.tipo==='EVALUACION'){
    if (equipoRestringido(actor,d.deporte) && !evaluacionesHabilitadas(actor,d.deporte))
      throw new AccessError('PERMISOS','Tu cuenta no puede editar esta evaluación.');
    if (d.observacion!==undefined && (typeof d.observacion!=='string' || d.observacion.length>1000)) {
      invalid('La observación debe tener hasta 1000 caracteres.');
    }
    if (d.observacion!==undefined && !puedeVerObservacion(actor)) throw new AccessError('PERMISOS','Observación interna.');
    const previous=s.evaluaciones.find(r=>inGroup(r)&&r.fecha===d.fecha&&same(r.jugador,d.jugador));
    const observacion=d.observacion===undefined ? previous?.observacion : d.observacion.trim();
    if(!d.notas||Array.isArray(d.notas)||!Object.keys(d.notas).length||Object.keys(d.notas).length>60)invalid('Faltan notas.');
    for(const [k,v]of Object.entries(d.notas)){text(k);if(k.includes(' | ')||['__proto__','constructor','prototype'].includes(k)||typeof v!=='number'||!Number.isFinite(v)||v<1||v>10)invalid('Nota o variable inválida.');}
    s.evaluaciones=s.evaluaciones.filter(r=>!(inGroup(r)&&r.fecha===d.fecha&&same(r.jugador,d.jugador)));
    s.evaluaciones.push({fecha:d.fecha,categoria:d.categoria,equipo:d.equipo,jugador:d.jugador,jugadorId:p.id,notas:d.notas,...(observacion?{observacion}:{})});
  }else if(d.tipo==='ALTA_PADRON'){
    if(!Array.isArray(d.jugadores)||!d.jugadores.length||d.jugadores.length>500)invalid('Listado inválido.');
    const seen=new Set();
    for(const j of d.jugadores){
      text(j.jugador);if(Object.hasOwn(j,'dni')&&(typeof j.dni!=='string'||j.dni&&!/^\d{7,8}$/.test(j.dni)))invalid('DNI inválido.');
      const k=j.jugador.trim().toLowerCase();if(seen.has(k))invalid('Hay nombres duplicados en la carga.');seen.add(k);
      const existing=s.padron.find(r=>inGroup(r)&&same(r.jugador,j.jugador));
      if(existing){if(!activo(existing)){delete existing.activo;delete existing.bajaFecha;delete existing.bajaPor;}if(Object.hasOwn(j,'dni')){if(!actor.capabilities.verDni&&j.dni!==existing.dni)throw new AccessError('PERMISOS','No tenés permiso para modificar DNI.');existing.dni=j.dni||'';}}
      else{if(j.dni&&!actor.capabilities.verDni)throw new AccessError('PERMISOS','No tenés permiso para cargar DNI.');const id=j.dni?createHmac('sha256',idSecret).update(j.dni).digest('hex'):randomUUID();s.padron.push({id,categoria:d.categoria,equipo:d.equipo,jugador:j.jugador.trim(),dni:j.dni||''});}
    }
  }else if(d.tipo==='BAJA_PADRON'){if(!MANAGERS.includes(actor.rol))throw new AccessError('PERMISOS','Solo Coordinación o Dirección autorizan una baja.');Object.assign(s.padron.find(r=>inGroup(r)&&r.id===p.id),{activo:false,bajaFecha:now().slice(0,10),bajaPor:actor.nombre});}
  else if(d.tipo==='DUA'){
    const f={};for(const k of ['comunicacion','desborda','regula']){f[k]=String(d.ficha?.[k]||'');if(f[k].length>3000)invalid('Apoyo demasiado extenso.');}
    s.fichas[p.id]={...(s.fichas[p.id]||{}),dua:f};
  }else if(d.tipo==='LEGAJO'){
    const f=d.ficha;if(!f||!Array.isArray(f.bitacora)||f.bitacora.length>200||!Array.isArray(f.actividadesSimultaneas))invalid('Ficha inválida.');
    if(Object.hasOwn(f,'dni')){if(!actor.capabilities.verDni)throw new AccessError('PERMISOS','No tenés permiso para modificar DNI.');if(typeof f.dni!=='string'||f.dni&&!/^\d{7,8}$/.test(f.dni))invalid('DNI inválido.');p.dni=f.dni||'';}
    const old=(s.fichas[p.id]||{}).legajo||{},events=new Map((old.bitacora||[]).map(e=>[e.id,e]));
    const submittedIds=new Set();for(const e of f.bitacora){text(e.id);if(submittedIds.has(e.id))invalid('Hay eventos duplicados en la bitácora.');submittedIds.add(e.id);validateDate(e.fecha);text(e.tipo);text(e.detalle,4000);const previous=events.get(e.id);if(previous&&(previous.detalle!==e.detalle||previous.fecha!==e.fecha||previous.tipo!==e.tipo))invalid('Agregá una rectificación: los eventos previos se conservan.');if(!previous)events.set(e.id,{id:e.id,fecha:e.fecha,tipo:e.tipo,detalle:e.detalle,autor:actor.nombre+' ('+d.deporte+')',uid:actor.id});}
    if(events.size>200)invalid('El legajo admite hasta 200 eventos; requiere archivo de Dirección.');
    const legajo={estadoPlan:String(f.estadoPlan||'').slice(0,200),paseInterno:String(f.paseInterno||'').slice(0,4000),actividadesSimultaneas:f.actividadesSimultaneas.filter(a=>typeof a==='string').slice(0,30),bitacora:[...events.values()]};
    s.fichas[p.id]={...(s.fichas[p.id]||{}),legajo};
  }else if(d.tipo==='RECONOCIMIENTO'){
    text(d.motivo,300);if(d.nota!==undefined&&typeof d.nota!=='string'||String(d.nota||'').length>2000)invalid('Mensaje demasiado extenso.');
    const entry=s.fichas[p.id]||{},legajo=entry.legajo||{bitacora:[],actividadesSimultaneas:[]};
    if(legajo.bitacora.length>=200)invalid('El legajo requiere archivo de Dirección.');
    legajo.bitacora.push({id:'verde_'+d.requestId,fecha:d.fecha,tipo:'🟢 Tarjeta Verde Digital',detalle:d.motivo+(d.nota?' — '+d.nota:''),autor:actor.nombre+' ('+d.deporte+')',uid:actor.id});
    s.fichas[p.id]={...entry,legajo};
  }else if(d.tipo==='GESTOS'){
    if(!Array.isArray(d.gestos)||d.gestos.length>60)invalid('Variables inválidas.');d.gestos.forEach(g=>text(g));s.gestos=[...new Set(d.gestos)];
  }else if(d.tipo==='CONFIG'){
    if(d.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email))invalid('Email inválido.');s.email=d.email||'';
  }else if(d.tipo==='SESION_UGI'){
    text(d.foco,300);if(d.nota!==undefined&&typeof d.nota!=='string'||String(d.nota||'').length>4000)invalid('Nota demasiado extensa.');s.sesiones.push({id:d.requestId,fecha:now(),uid:actor.id,profe:actor.nombre,categoria:d.deporte,foco:d.foco,checklist:String(d.checklist||'').slice(0,500),nota:d.nota||''});
  }else if(d.tipo==='RESET_DATOS'){
    if(!['TEMPORADA','TODO'].includes(d.modo))invalid('Archivo inválido.');s.asistencia=[];s.evaluaciones=[];s.sesiones=[];if(d.modo==='TODO')s.padron=[];
  }else invalid('Operación desconocida.');
  return s;
}
const puedeVerObservacion = actor => ['Profe','Coordinación','Dirección UGI'].includes(actor.rol);

function scopeSports(state,actor,activity) {
  const assigned = row => equipoAsignado(actor,activity,row);
  const byName = row => JSON.stringify([row.categoria,row.equipo,String(row.jugador||'').trim().toLowerCase()]);
  const idsByName = new Map();
  for (const person of state.padron) {
    const key=byName(person);
    const ids=idsByName.get(key)||new Set();
    ids.add(person.id);
    idsByName.set(key,ids);
  }
  state.padron=state.padron.filter(assigned);
  state.asistencia=state.asistencia.filter(assigned);
  state.evaluaciones=evaluacionesHabilitadas(actor,activity) ? state.evaluaciones.filter(row=>{
    if(!assigned(row))return false;
    const ids=idsByName.get(byName(row));
    // Legacy rows without a stable ID must resolve to a unique roster entry.
    return Boolean(row.jugadorId || ids?.size===1);
  }) : [];
}

function visible(state,actor,activity){
  const s=copy(state);
  if(equipoRestringido(actor,activity))scopeSports(s,actor,activity);
  if(!puedeVerObservacion(actor))s.evaluaciones.forEach(row=>delete row.observacion);
  s.padron=s.padron.filter(activo);
  const ids=new Set(s.padron.map(p=>p.id));
  if(!actor.capabilities.verDni)s.padron.forEach(p=>p.dni='');
  for(const id of Object.keys(s.fichas)){
    if(!ids.has(id))delete s.fichas[id];
    else if(!actor.capabilities.verLegajo||equipoRestringido(actor,activity))s.fichas[id].legajo={};
  }
  if(!actor.capabilities.verLegajo||equipoRestringido(actor,activity))s.sesiones=s.sesiones.filter(r=>r.uid===actor.id);
  if(!actor.capabilities.administrarPadron)s.email='';
  return s;
}
function auditSlice(state,d){
  const group=r=>same(r.categoria,d.categoria)&&same(r.equipo,d.equipo);
  if(d.tipo==='ASISTENCIA')return state.asistencia.filter(r=>group(r)&&r.fecha===d.fecha);
  if(d.tipo==='EVALUACION')return state.evaluaciones.filter(r=>group(r)&&r.fecha===d.fecha&&same(r.jugador,d.jugador));
  if(['ALTA_PADRON','BAJA_PADRON'].includes(d.tipo))return state.padron.filter(group);
  if(d.tipo==='PADRON_SYNC')return {total:state.padron.length,activos:state.padron.filter(activo).length,inactivos:state.padron.filter(r=>!activo(r)).length};
  if(d.tipo==='ALTA_PADRON_LOTE')return {total:state.padron.length,grupos:d.grupos.map(g=>({categoria:g.categoria,equipo:g.equipo,cantidad:g.jugadores.length}))};
  if(d.tipo==='DUA')return state.fichas[d.subjectId]?.dua||{};
  if(d.tipo==='LEGAJO')return {legajo:state.fichas[d.subjectId]?.legajo||{},dni:state.padron.find(p=>p.id===d.subjectId)?.dni||''};
  if(d.tipo==='RECONOCIMIENTO')return (state.fichas[d.subjectId]?.legajo?.bitacora||[]).filter(e=>e.id==='verde_'+d.requestId);
  if(d.tipo==='SESION_UGI')return state.sesiones.filter(r=>r.id===d.requestId);
  if(d.tipo==='RESET_DATOS')return {padron:state.padron.length,asistencia:state.asistencia.length,evaluaciones:state.evaluaciones.length};
  return d.tipo==='GESTOS'?state.gestos:{email:state.email};
}
function records(state){
  const result=new Map(),grouped=(kind,rows,keys)=>{for(const row of rows){const id=kind+'_'+sha(keys.map(k=>row[k]||''));if(!result.has(id))result.set(id,{kind,rows:[]});result.get(id).rows.push(row);}};
  grouped('padron',state.padron,['categoria','equipo']);grouped('asistencia',state.asistencia,['fecha','categoria','equipo']);grouped('evaluaciones',state.evaluaciones,['fecha','categoria','equipo','jugador']);grouped('sesiones',state.sesiones,['id']);result.set('config',{kind:'config',gestos:state.gestos,email:state.email});return result;
}
function fromRecords(docs,fichas=[]){const s=empty();for(const doc of docs){const r=typeof doc.data==='function'?doc.data():doc;if(r.kind==='config'){s.gestos=r.gestos||[];s.email=r.email||'';}else if(s[r.kind])s[r.kind].push(...r.rows);}for(const doc of fichas){s.fichas[doc.id]=typeof doc.data==='function'?doc.data():doc.value;}return s;}
export {activo,planPadron,previewPadron,sha,copy,resource,empty,applyOperation,visible,auditSlice,records,fromRecords,puedeVerObservacion};
