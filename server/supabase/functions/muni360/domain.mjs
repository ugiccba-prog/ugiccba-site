'use strict';
import {randomUUID,createHash,createHmac} from 'node:crypto';
import {AccessError,equipoRestringido,equipoAsignado,evaluacionesHabilitadas} from './policy.mjs';
const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const sha=v=>createHash('sha256').update(typeof v==='string'?v:JSON.stringify(canonical(v))).digest('hex');
const copy=v=>JSON.parse(JSON.stringify(v));
const same=(a,b)=>String(a||'').trim().toLocaleLowerCase('es')===String(b||'').trim().toLocaleLowerCase('es');
const resource=d=>['DUA','LEGAJO','RECONOCIMIENTO'].includes(d.tipo)?JSON.stringify([d.tipo==='DUA'?'DUA':'LEGAJO',d.subjectId]):JSON.stringify([d.tipo,String(d.categoria||'').trim().toLowerCase(),String(d.equipo||'').trim().toLowerCase(),d.fecha||'',String(d.tipo==='EVALUACION'&&d.subjectId?d.subjectId:d.jugador||'').trim().toLowerCase()]);
const empty=()=>({padron:[],asistencia:[],evaluaciones:[],fichas:{},gestos:[],email:'',sesiones:[]});
const activo=r=>r.activo!==false;
const MANAGERS=['Coordinación','Dirección UGI'];
function invalid(message){throw new AccessError('VALIDACION',message,400);}
// --- Padrón desde Sheets (CargaPadron) -------------------------------------
// Compara la planilla con el padrón guardado. No escribe nada: devuelve el plan.
const fold=v=>String(v??'').normalize('NFD').replace(/\p{M}/gu,'').toLocaleLowerCase('es').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const nameKey=v=>fold(v).split(' ').filter(Boolean).sort().join(' ');
const tidy=v=>String(v??'').replace(/\s+/g,' ').trim();
// Equipos/grupos: el ID es permanente y el nombre es único dentro de la actividad
// (sin distinguir mayúsculas, tildes ni signos). Misma clave que mc_private.grupo_clave.
const grupoClave=(categoria,equipo)=>fold(categoria)+'|'+fold(tidy(equipo)||'General');
function grupoDelCatalogo(grupos,categoria,equipo){if(!Array.isArray(grupos))return null;const k=grupoClave(categoria,equipo);return grupos.find(g=>grupoClave(g.equipoGrupo,g.tira)===k)||null;}
// Busca un grupo por su nombre vigente o, si no hay ninguno, por un nombre anterior
// (renombres) que corresponda a un único grupo. Así una fila de CargaPadron o una
// carga sin conexión con el nombre anterior conserva el mismo grupoId.
function catalogoResolver(grupos){
  const vigentes=new Map(),anteriores=new Map();
  for(const g of grupos||[]){
    vigentes.set(grupoClave(g.equipoGrupo,g.tira),g);
    for(const a of g.anteriores||[]){const k=grupoClave(a.equipoGrupo,a.tira);if(!anteriores.has(k))anteriores.set(k,new Map());anteriores.get(k).set(g.id,g);}
  }
  return (categoria,equipo)=>{
    const k=grupoClave(categoria,equipo);
    if(vigentes.has(k))return {g:vigentes.get(k),anterior:false};
    const candidatos=anteriores.get(k);
    return candidatos&&candidatos.size===1?{g:[...candidatos.values()][0],anterior:true}:null;
  };
}
// Plan de la pestaña Equipos frente al catálogo: altas (ID nuevo), renombres (mismo
// ID, otro nombre), archivos y reactivaciones. Nunca borra: un grupo que falta en la
// planilla queda igual y el puente restaura su fila.
const estadoGrupo=v=>{const f=fold(v);return !f||f==='activo'?'activo':f==='archivado'?'archivado':null;};
function planGrupos(catalogo,filas){
  const final=(Array.isArray(catalogo)?catalogo:[]).map(g=>({...g,anteriores:[...(g.anteriores||[])]}));
  const plan={activo:Array.isArray(filas),altas:[],renombres:[],archivos:[],reactivaciones:[],errores:[],faltantes:[],final};
  if(!plan.activo)return plan;
  const byId=new Map(final.map(g=>[g.id,g])),ids=new Map(),keys=new Map(),validas=[];
  const err=(f,motivo)=>plan.errores.push({fila:f.fila,grupoId:f.id||null,equipoGrupo:f.equipoGrupo,tira:f.tira,motivo});
  for(const raw of filas){
    const f={fila:raw?.fila,id:tidy(raw?.grupoId).toLowerCase(),equipoGrupo:tidy(raw?.equipoGrupo),tira:tidy(raw?.tira)||'General',estado:estadoGrupo(raw?.estado)};
    if(!rowIdValid(f.id)){err(f,'Identificador técnico inválido. Consultá a Dirección.');continue;}
    if(ids.has(f.id)){err(f,'La fila repite el identificador de la fila '+ids.get(f.id)+'. Para un equipo/grupo nuevo escribí el nombre en una fila vacía, sin copiar filas.');continue;}
    ids.set(f.id,f.fila);
    if(!f.equipoGrupo){err(f,'Falta el nombre del equipo/grupo.');continue;}
    if(f.equipoGrupo.length>160||f.tira.length>160||['__proto__','constructor','prototype'].includes(f.equipoGrupo.toLowerCase())){err(f,'Nombre inválido o demasiado extenso.');continue;}
    if(!f.estado){err(f,'Estado inválido: elegí Activo o Archivado.');continue;}
    const k=grupoClave(f.equipoGrupo,f.tira);
    if(keys.has(k)){const otra=keys.get(k);err(f,'Nombre repetido (fila '+otra.fila+')'+(otra.estado==='archivado'?': ese equipo/grupo está archivado. Para volver a usarlo, cambiá a Activo el Estado de esa fila.':'.'));continue;}
    keys.set(k,{fila:f.fila,estado:f.estado});
    const prev=byId.get(f.id);
    if(!prev&&f.estado==='archivado'){err(f,'Un equipo/grupo nuevo se crea activo.');continue;}
    validas.push({f,prev,k});
  }
  // Los nombres finales no pueden repetirse, contando los grupos que no cambian.
  let cambio=true;const malas=new Set();
  while(cambio){
    cambio=false;
    const ocupados=new Map();
    for(const g of final)if(!validas.some(v=>!malas.has(v)&&v.f.id===g.id))ocupados.set(grupoClave(g.equipoGrupo,g.tira),g);
    for(const v of validas){
      if(malas.has(v))continue;
      const otro=ocupados.get(v.k);
      if(otro&&otro.id!==v.f.id){
        err(v.f,'Ya existe «'+otro.equipoGrupo+' · '+otro.tira+'»'+(otro.estado==='archivado'?' (archivado): para volver a usarlo, cambiá a Activo el Estado de su fila.':' en esta actividad.'));
        malas.add(v);cambio=true;
      }
    }
  }
  for(const v of validas){
    if(malas.has(v))continue;
    const {f,prev}=v;
    if(!prev){
      plan.altas.push({fila:f.fila,id:f.id,equipoGrupo:f.equipoGrupo,tira:f.tira});
      final.push({id:f.id,equipoGrupo:f.equipoGrupo,tira:f.tira,estado:'activo',anteriores:[],personasActivas:0,nuevo:true});
      continue;
    }
    if(prev.equipoGrupo!==f.equipoGrupo||prev.tira!==f.tira){
      plan.renombres.push({fila:f.fila,id:f.id,de:{equipoGrupo:prev.equipoGrupo,tira:prev.tira},a:{equipoGrupo:f.equipoGrupo,tira:f.tira}});
      prev.anteriores.push({equipoGrupo:prev.equipoGrupo,tira:prev.tira});prev.equipoGrupo=f.equipoGrupo;prev.tira=f.tira;
    }
    if(f.estado!==prev.estado){(f.estado==='archivado'?plan.archivos:plan.reactivaciones).push({fila:f.fila,id:f.id,equipoGrupo:f.equipoGrupo,tira:f.tira});prev.estado=f.estado;}
  }
  plan.faltantes=final.filter(g=>!g.nuevo&&!ids.has(g.id)).map(g=>({id:g.id,equipoGrupo:g.equipoGrupo,tira:g.tira,estado:g.estado}));
  return plan;
}
// Las listas de trabajo muestran el nombre nuevo; cada asistencia o evaluación
// conserva en nombreRegistro el nombre con que se tomó.
function aplicarRenombres(state,renombres){
  if(!renombres?.length)return state;
  const s=copy(state),byId=new Map(renombres.map(r=>[r.id,r]));
  for(const kind of ['padron','asistencia','evaluaciones'])for(const row of s[kind]||[]){
    const r=byId.get(row.grupoId);if(!r)continue;
    if(kind!=='padron'&&!row.nombreRegistro)row.nombreRegistro={categoria:row.categoria,equipo:row.equipo};
    row.categoria=r.a.equipoGrupo;row.equipo=r.a.tira;
  }
  return s;
}
// Revisión completa: primero la pestaña Equipos, después el padrón sobre los nombres
// nuevos. Un archivo que dejaría personas activas en el grupo se descarta con error.
function planRevision(state,rawRows,decisiones={},registry={}){
  const gp=planGrupos(registry.grupos,registry.equipos),descartados=new Map();
  for(let vuelta=0;vuelta<5;vuelta++){
    const g2={...gp,errores:[...gp.errores],archivos:gp.archivos.filter(a=>!descartados.has(a.id)).map(a=>({...a})),final:gp.final.map(g=>descartados.has(g.id)?{...g,estado:'activo'}:g)};
    for(const [id,motivo] of descartados){const a=gp.archivos.find(x=>x.id===id);g2.errores.push({fila:a.fila,grupoId:id,equipoGrupo:a.equipoGrupo,tira:a.tira,motivo});}
    const state2=aplicarRenombres(state,g2.renombres);
    const plan=planPadron(state2,rawRows,decisiones,{...registry,...(Array.isArray(registry.grupos)?{grupos:g2.final}:{}),equiposActiva:g2.activo,nombresPrevios:new Map(g2.renombres.map(r=>[grupoClave(r.de.equipoGrupo,r.de.tira),r.id]))});
    const movidos=new Set(plan.items.filter(i=>i.person&&i.mueve).map(i=>i.person.id)),bajas=new Set(plan.bajasPropuestas.map(b=>b.id));
    let nuevos=0;
    for(const a of g2.archivos){
      const restantes=state2.padron.filter(p=>activo(p)&&p.grupoId===a.id&&!movidos.has(p.id));
      if(!restantes.length)continue;
      if(restantes.every(p=>bajas.has(p.id))){a.requiereBajas=restantes.map(p=>p.id);continue;}
      descartados.set(a.id,'«'+a.equipoGrupo+' · '+a.tira+'» tiene '+restantes.length+' persona(s) activa(s). Pasalas a otro equipo/grupo en CargaPadron antes de archivarlo'+(plan.sinBajas?'. Si dejaron de figurar en la planilla, primero corregí las filas con errores: así se pueden confirmar sus bajas.':'.'));nuevos++;
    }
    if(!nuevos){
      const resumen={altas:g2.altas.map(a=>[a.id,a.equipoGrupo,a.tira]),renombres:g2.renombres.map(r=>[r.id,r.a.equipoGrupo,r.a.tira]),archivos:g2.archivos.map(a=>[a.id,a.requiereBajas||[]]),reactivaciones:g2.reactivaciones.map(a=>a.id),errores:g2.errores.map(e=>[e.fila,e.motivo])};
      return {gp:g2,state2,plan,hash:g2.activo?sha({padron:plan.hash,grupos:resumen}):plan.hash};
    }
  }
  invalid('No se pudo resolver la pestaña Equipos. Revisá los archivos pedidos.');
}

const rowIdValid=v=>/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(v);
function padronRow(r,i){
  const apellido=tidy(r?.apellido),nombre=tidy(r?.nombre),jugador=tidy(apellido||nombre?apellido+' '+nombre:r?.jugador);
  return {fila:Number.isInteger(r?.fila)?r.fila:i+2,filaId:tidy(r?.filaId),apellido,nombre,categoria:tidy(r?.categoria),equipo:tidy(r?.equipo)||'General',jugador,dni:String(r?.dni??'').replace(/[.\s]/g,''),key:nameKey(jugador)};
}
function planPadron(state,rawRows,decisiones={},registry={}){
  const resolver=Array.isArray(registry.grupos)?catalogoResolver(registry.grupos):null;
  // Con catálogo, cada fila usa el nombre registrado del grupo (también si trae un nombre
  // anterior). Sin la pestaña Equipos, un par desconocido será un grupo nuevo; con ella,
  // el grupo tiene que estar en Equipos.
  const conGrupo=row=>{
    if(!resolver||!row.categoria)return row;
    const r=resolver(row.categoria,row.equipo),renombrado=registry.nombresPrevios?.get(grupoClave(row.categoria,row.equipo));
    // El nombre escrito era, hasta esta revisión, el de otro grupo: se revisa más abajo
    // si eso movería a la persona.
    const ambiguo=r&&!r.anterior&&renombrado&&renombrado!==r.g.id?{grupoPrevio:renombrado}:{};
    if(!r)return registry.equiposActiva?{...row,grupoFaltante:true}:{...row,grupoNuevo:true};
    return {...row,...ambiguo,categoria:r.g.equipoGrupo,equipo:r.g.tira,...(r.anterior?{nombreAnterior:{categoria:row.categoria,equipo:row.equipo}}:{}),...(r.g.estado==='archivado'?{grupoArchivado:true}:{})};
  };
  const rows=(Array.isArray(rawRows)?rawRows:[]).map(padronRow).map(conGrupo),people=state.padron,errores=[],conflictos=[],items=[],seen=new Set(),used=new Set(),dniRows=new Map(),rowIds=new Set(),groupNames=new Map();
  const err=(row,motivo)=>errores.push({fila:row.fila,jugador:row.jugador,motivo});
  const filasDeBajas=new Set(people.filter(p=>!activo(p)&&p.bajaCargaPadron).map(p=>p.bajaCargaPadron.filaId));
  const bajasPendientes=new Set(rows.filter(row=>filasDeBajas.has(row.filaId)).map(row=>row.filaId));
  const byDni=new Map(people.filter(p=>p.dni).map(p=>[p.dni,p])),byRow=new Map(people.filter(p=>p.sheetRowId).map(p=>[p.sheetRowId,p]));
  const external=new Map();for(const p of registry.candidates||[]){if(!external.has(p.key))external.set(p.key,[]);external.get(p.key).push(p);}
  const names=new Map();for(const p of people){const k=nameKey(p.jugador);if(!names.has(k))names.set(k,[]);names.get(k).push(p);}
  const conflict=(row,motivo,candidates=[],actions=[])=>{candidates.forEach(p=>seen.add(p.id));conflictos.push({fila:row.fila,filaId:row.filaId,jugador:row.jugador,motivo,actions,candidatos:candidates.map(p=>({id:p.id,jugador:p.jugador,categoria:p.categoria,equipo:p.equipo,activo:activo(p)}))});err(row,motivo);};
  let sinCambios=0;const sinCambiosItems=[];
  for(const row of rows){
    if(bajasPendientes.has(row.filaId)){err(row,'Baja manual aplicada. La fila todavía está pendiente de retiro en Sheets.');continue;}
    const modern=Boolean(row.filaId),decision=modern&&Object.hasOwn(decisiones,row.filaId)?decisiones[row.filaId]:null;
    if(modern&&!rowIdValid(row.filaId)){err(row,'Identificador técnico de fila inválido.');continue;}
    if(modern&&rowIds.has(row.filaId)){err(row,'Identificador técnico de fila repetido.');continue;}
    if(modern)rowIds.add(row.filaId);
    if(!row.jugador){err(row,'Falta el nombre y apellido.');continue;}
    if(!row.categoria){err(row,'Falta el equipo o grupo.');continue;}
    if(row.grupoFaltante){err(row,'El equipo/grupo «'+row.categoria+' · '+row.equipo+'» no está en la pestaña Equipos. Agregalo ahí o elegí uno de la lista.');continue;}
    if(row.grupoArchivado){err(row,'El equipo/grupo «'+row.categoria+' · '+row.equipo+'» está archivado. Reactivalo antes de asignarle personas.');continue;}
    if(row.dni&&!/^\d{7,8}$/.test(row.dni)){err(row,'DNI inválido: tiene que tener 7 u 8 números.');continue;}
    if(row.dni){if(dniRows.has(row.dni)){err(row,'DNI repetido: ya figura en la fila '+dniRows.get(row.dni)+'.');continue;}dniRows.set(row.dni,row.fila);}
    const groupKey=JSON.stringify([fold(row.categoria),fold(row.equipo),row.key]);
    const previousName=groupNames.get(groupKey);
    if(previousName&&(!modern||!previousName.filaId)){err(row,'Hay dos personas con el mismo nombre en este grupo. Requiere identificación individual.');continue;}
    if(previousName&&modern&&!row.dni&&!byRow.has(row.filaId)&&!['nueva','vincular'].includes(decision?.action)){
      conflict(row,'Hay un homónimo en este grupo. Confirmá que es una persona distinta o vinculá su identidad existente.',(names.get(row.key)||[]),['nueva','vincular']);continue;
    }
    groupNames.set(groupKey,row);
    const rowMatch=modern?byRow.get(row.filaId):null,dniMatch=row.dni?byDni.get(row.dni):null;
    if(rowMatch&&dniMatch&&rowMatch.id!==dniMatch.id){conflict(row,'El DNI corresponde a otra persona. Dirección debe revisar.',[rowMatch,dniMatch]);continue;}
    let match=rowMatch||dniMatch||null;
    if(match&&row.dni&&match.dni&&row.dni!==match.dni){conflict(row,'El DNI cambió. Dirección debe revisar la identidad.',[match]);continue;}
    if(rowMatch&&nameKey(rowMatch.jugador)!==row.key&&!dniMatch&&decision?.action!=='corregir'){
      conflict(row,'El nombre de esta fila cambió. Confirmá que sigue siendo la misma persona.',[rowMatch],['corregir']);continue;
    }
    if(!match){
      const candidates=(names.get(row.key)||[]).filter(p=>!(row.dni&&p.dni&&p.dni!==row.dni));
      if(modern&&candidates.length){
        if(decision?.action==='vincular')match=candidates.find(p=>p.id===decision.id)||null;
        if(!match&&decision?.action!=='nueva'){conflict(row,'Posible coincidencia de nombre. Elegí vincular o crear una persona distinta.',candidates,['vincular','nueva']);continue;}
        if(!match&&decision?.action==='nueva'&&candidates.some(p=>activo(p)&&!p.sheetRowId&&same(p.categoria,row.categoria)&&same(p.equipo,row.equipo))){conflict(row,'No se pueden guardar homónimos en el mismo grupo hasta identificarlos individualmente.',candidates);continue;}
      }else if(!modern&&candidates.length){
        // Compatibilidad para fixtures/importaciones históricas; el puente actual siempre envía filaId.
        const sameGroup=candidates.filter(p=>same(p.categoria,row.categoria)&&same(p.equipo,row.equipo)),pick=sameGroup.length?sameGroup:candidates;
        if(pick.length!==1||!activo(pick[0])){conflict(row,'Identidad sin verificar. Revisá antes de aplicar.',candidates);continue;}
        match=pick[0];
      }
    }
    if(!match){
      let institutionalId=null;
      const known=registry.dniIds?.[row.dni];
      if(known?.status==='reservado'){conflict(row,'El DNI requiere revisión de Dirección.');continue;}
      if(known?.id){institutionalId=known.id;}
      else if(modern&&(external.get(row.key)||[]).length){
        const candidates=external.get(row.key);
        if(candidates.some(p=>!p.id)){conflict(row,'Hay una posible identidad institucional. Dirección debe revisar.');continue;}
        if(decision?.action==='vincular')institutionalId=candidates.find(p=>p.id===decision.id)?.id||null;
        if(!institutionalId&&decision?.action!=='nueva'){
          conflict(row,'Existe una posible identidad institucional. Elegí vincular o crear una persona distinta.',candidates.map(p=>({...p,categoria:'Registro institucional',equipo:'Identidad existente'})),['vincular','nueva']);continue;
        }
      }
      if(institutionalId&&people.some(p=>p.id===institutionalId)){conflict(row,'La persona ya tiene una inscripción en esta actividad. Revisá su fila.');continue;}
      if(institutionalId&&used.has(institutionalId)){err(row,'Esa identidad institucional ya figura en otra fila.');continue;}
      if(institutionalId)used.add(institutionalId);
      items.push({fila:row.fila,row,person:null,alta:true,institutionalId});continue;
    }
    if(used.has(match.id)){err(row,'Esa persona ya figura en otra fila.');seen.add(match.id);continue;}
    if(modern&&match.sheetRowId&&match.sheetRowId!==row.filaId&&rowIds.has(match.sheetRowId)){conflict(row,'La inscripción ya está vinculada a otra fila.',[match]);continue;}
    used.add(match.id);seen.add(match.id);
    // Con un intercambio de nombres en la misma revisión, una fila sin actualizar
    // movería a la persona al otro grupo: no se adivina.
    if(row.grupoPrevio&&match.grupoId===row.grupoPrevio){err(row,'«'+row.categoria+' · '+row.equipo+'» cambió de equipo/grupo en esta revisión. Elegí de nuevo el equipo/grupo de la fila.');continue;}
    if(match.bajaCargaPadron&&bajasPendientes.has(match.bajaCargaPadron.filaId)){
      conflict(row,'La fila anterior todavía corresponde a una baja pendiente en Sheets.',[match]);continue;
    }
    const reactiva=!activo(match),mueve=!(same(match.categoria,row.categoria)&&same(match.equipo,row.equipo)),renombra=Boolean((rowMatch||dniMatch)&&tidy(match.jugador)!==row.jugador),agregaDni=Boolean(row.dni&&!match.dni),vincula=modern&&match.sheetRowId!==row.filaId;
    if(!reactiva&&!mueve&&!renombra&&!agregaDni&&!vincula){sinCambios++;if(row.nombreAnterior)sinCambiosItems.push({fila:row.fila,row});continue;}
    items.push({fila:row.fila,row,person:match,reactiva,mueve,renombra,agregaDni,vincula});
  }
  const confiable=rows.length>0&&errores.length===0&&items.length+sinCambios===rows.length;
  const bajasPropuestas=confiable?people.filter(p=>activo(p)&&!seen.has(p.id)).map(p=>({id:p.id,jugador:p.jugador,categoria:p.categoria,equipo:p.equipo})):[];
  const plan={items,sinCambiosItems,errores,conflictos,sinCambios,bajasPropuestas,totalFilas:rows.length,sinBajas:!confiable};
  plan.hash=sha({rows,decisiones,registryRevision:registry.revision||null,items:items.map(i=>[i.fila,i.row.filaId,i.row.categoria,i.row.equipo,i.row.jugador,i.row.dni,i.person?.id||i.institutionalId||null,Boolean(i.reactiva),Boolean(i.mueve),Boolean(i.renombra),Boolean(i.agregaDni),Boolean(i.vincula)]),bajas:bajasPropuestas.map(b=>b.id),errores,sinCambios});
  return plan;
}
function previewPadron(state,rows,actor,decisiones={},registry={}){
  const rev=planRevision(state,rows,decisiones,registry),plan=rev.plan,gp=rev.gp,at=i=>({categoria:i.person.categoria,equipo:i.person.equipo}),item=i=>({fila:i.fila,filaId:i.row.filaId,jugador:i.row.jugador,categoria:i.row.categoria,equipo:i.row.equipo,conDni:Boolean(i.row.dni)});
  const nuevos=new Map();for(const i of plan.items)if(i.row.grupoNuevo&&(i.alta||i.mueve||i.reactiva))nuevos.set(grupoClave(i.row.categoria,i.row.equipo),{categoria:i.row.categoria,equipo:i.row.equipo});
  return {gruposNuevos:[...nuevos.values()],altas:plan.items.filter(i=>i.alta).map(item),movimientos:plan.items.filter(i=>i.mueve).map(i=>({...item(i),de:at(i)})),reactivaciones:plan.items.filter(i=>i.reactiva).map(item),correcciones:plan.items.filter(i=>(i.renombra||i.agregaDni||i.vincula)&&!i.alta).map(i=>({...item(i),antes:i.person.jugador,cambios:[i.renombra?'nombre':null,i.agregaDni?'DNI':null,i.vincula?'vínculo de fila':null].filter(Boolean)})),sinCambios:plan.sinCambios,bajasPropuestas:plan.bajasPropuestas,errores:plan.errores,conflictos:plan.conflictos,totalFilas:plan.totalFilas,sinBajas:plan.sinBajas,puedeConfirmarBajas:MANAGERS.includes(actor.rol),hash:rev.hash,
    grupos:gp.activo?{altas:gp.altas,renombres:gp.renombres,archivos:gp.archivos.map(a=>({...a,requiereBajas:(a.requiereBajas||[]).length})),reactivaciones:gp.reactivaciones,errores:gp.errores,faltantes:gp.faltantes}:null,
    nombresAnteriores:plan.items.concat(plan.sinCambiosItems||[]).filter(i=>i.row.nombreAnterior).map(i=>({fila:i.fila,jugador:i.row.jugador,de:i.row.nombreAnterior,a:{categoria:i.row.categoria,equipo:i.row.equipo}}))};
}
function text(v,max=160){if(typeof v!=='string'||!v.trim()||v.length>max||['__proto__','constructor','prototype'].includes(v.trim().toLowerCase()))invalid('Texto obligatorio o demasiado extenso.');return v.trim();}
function member(state,d){const matches=state.padron.filter(p=>activo(p)&&same(p.categoria,d.categoria)&&same(p.equipo,d.equipo)&&(d.subjectId?p.id===d.subjectId:same(p.jugador,d.jugador)));if(matches.length!==1)invalid('Deportista inexistente o duplicado en el grupo.');return matches[0];}
// Older attendance rows may lack an ID. Resolve them only when the entire group,
// including inactive members, identifies exactly one person.
function rosterNames(padron){
  const names=new Map();
  for(const p of padron){
    const key=attendanceName(p);
    names.set(key,names.has(key)?null:p.id);
  }
  return names;
}
function attendanceName(row){
  return JSON.stringify([row.categoria,row.equipo||'General',row.jugador].map(v=>String(v||'').trim().toLocaleLowerCase('es')));
}
function validateDate(date){if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date)invalid('Fecha inválida.');}
function applyOperation(before,d,actor,{idSecret,now=()=>new Date().toISOString(),registry={}}={}){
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
    const rev=planRevision(before,d.rows,d.decisiones||{},{...registry,equipos:d.equipos}),plan=rev.plan;
    if(d.hash!==rev.hash)throw new AccessError('CONFLICTO','La planilla o el padrón cambiaron desde que los revisaste. Volvé a revisar antes de aplicar.',409);
    const bajas=Array.isArray(d.bajas)?d.bajas:[];
    if(bajas.length>d.rows.length+before.padron.length||bajas.some(id=>typeof id!=='string'))invalid('Bajas inválidas.');
    if(bajas.length&&!MANAGERS.includes(actor.rol))throw new AccessError('PERMISOS','Solo Coordinación o Dirección autorizan una baja.');
    const proposed=new Set(plan.bajasPropuestas.map(b=>b.id));
    if(new Set(bajas).size!==bajas.length||bajas.some(id=>!proposed.has(id)))invalid('Una de las bajas ya no corresponde. Volvé a revisar.');
    for(const a of rev.gp.archivos)if(a.requiereBajas&&a.requiereBajas.some(id=>!bajas.includes(id)))throw new AccessError('CONFLICTO','Para archivar «'+a.equipoGrupo+' · '+a.tira+'» confirmá las bajas de sus personas o pasalas a otro equipo/grupo.',409);
    registry.ultimaRevision=rev;
    const s=copy(rev.state2),byId=new Map(s.padron.map(p=>[p.id,p]));
    if(plan.items.some(i=>i.row.dni)&&!actor.capabilities.verDni)throw new AccessError('PERMISOS','No tenés permiso para cargar DNI.');
    for(const i of plan.items){
      const r=i.row;
      if(i.alta){s.padron.push({id:i.institutionalId||randomUUID(),categoria:r.categoria,equipo:r.equipo,jugador:r.jugador,dni:r.dni,apellido:r.apellido,nombre:r.nombre,...(r.filaId?{sheetRowId:r.filaId}:{})});continue;}
      const p=byId.get(i.person.id);
      if(i.reactiva){delete p.activo;delete p.bajaFecha;delete p.bajaPor;delete p.bajaCargaPadron;}
      if(i.mueve){p.categoria=r.categoria;p.equipo=r.equipo;}
      if(i.renombra){p.jugador=r.jugador;p.apellido=r.apellido;p.nombre=r.nombre;}
      if(i.vincula)p.sheetRowId=r.filaId;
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
    const marked=new Set();
    const rows=Object.entries(d.datos).map(([jugador,estado])=>{
      const person=member(s,{...d,jugador,subjectId:jugador.startsWith('@id:')?jugador.slice(4):undefined});
      if(marked.has(person.id))invalid('Una persona figura dos veces en asistencia.');marked.add(person.id);
      if(typeof estado!=='string'||!/^[PATN](?: \| 🍴 Comida)? \| Sem:[VARN]$/.test(estado))invalid('Asistencia o semáforo inválido.');
      if(estado.includes('Comida')&&(d.deporte!=='Colonia'||estado.startsWith('A')))invalid('La comida se registra solo en Colonia y para participantes presentes.');
      if(d.clima&&!['N','Vapor','Fuego','Agua'].includes(d.clima))invalid('Clima inválido.');
      if(d.puntosCiudad&&!/^\+?\d{1,3}$/.test(String(d.puntosCiudad)))invalid('Puntos inválidos.');
      return {fecha:d.fecha,categoria:d.categoria,equipo:d.equipo,jugador:person.jugador,jugadorId:person.id,estado,clima:d.clima||'N',puntosCiudad:d.puntosCiudad||'',...(d.nombreRegistro?{nombreRegistro:d.nombreRegistro}:{})};
    });
    const names=rosterNames(s.padron);
    s.asistencia=s.asistencia.filter(r=>r.fecha!==d.fecha||!inGroup(r)||!marked.has(r.jugadorId||names.get(attendanceName(r)))).concat(rows);
  }else if(d.tipo==='EVALUACION'){
    if (equipoRestringido(actor,d.deporte) && !evaluacionesHabilitadas(actor,d.deporte))
      throw new AccessError('PERMISOS','Tu cuenta no puede editar esta evaluación.');
    if (d.observacion!==undefined && (typeof d.observacion!=='string' || d.observacion.length>1000)) {
      invalid('La observación debe tener hasta 1000 caracteres.');
    }
    if (d.observacion!==undefined && !puedeVerObservacion(actor)) throw new AccessError('PERMISOS','Observación interna.');
    const sameEvaluation=r=>inGroup(r)&&r.fecha===d.fecha&&(d.subjectId?(r.jugadorId?r.jugadorId===p.id:same(r.jugador,p.jugador)&&s.padron.filter(x=>activo(x)&&inGroup(x)&&same(x.jugador,p.jugador)).length===1):same(r.jugador,d.jugador));
    const previous=s.evaluaciones.find(sameEvaluation);
    const observacion=d.observacion===undefined ? previous?.observacion : d.observacion.trim();
    if(!d.notas||Array.isArray(d.notas)||!Object.keys(d.notas).length||Object.keys(d.notas).length>60)invalid('Faltan notas.');
    for(const [k,v]of Object.entries(d.notas)){text(k);if(k.includes(' | ')||['__proto__','constructor','prototype'].includes(k)||typeof v!=='number'||!Number.isFinite(v)||v<1||v>10)invalid('Nota o variable inválida.');}
    s.evaluaciones=s.evaluaciones.filter(r=>!sameEvaluation(r));
    s.evaluaciones.push({fecha:d.fecha,categoria:d.categoria,equipo:d.equipo,jugador:p.jugador,jugadorId:p.id,...(d.nombreRegistro?{nombreRegistro:d.nombreRegistro}:{}),...(d.subjectId?{evalKey:d.subjectId}:{}),notas:d.notas,...(observacion?{observacion}:{})});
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
  }else if(d.tipo==='BAJA_PADRON'){
    if(!MANAGERS.includes(actor.rol))throw new AccessError('PERMISOS','Solo Coordinación o Dirección autorizan una baja.');
    if(d.quitarDeSheets===true){
      if(d.deporte!=='Colonia'||!d.subjectId||!registry.bajaSheets)invalid('Para quitar de la planilla, elegí un colono del plantel vigente.');
      const {sheetId,rows}=registry.bajaSheets;
      if(!rowIdValid(p.sheetRowId))throw new AccessError('CONFLICTO','El colono todavía no está vinculado a una fila oficial. Revisá y sincronizá el padrón primero.',409);
      const candidatas=rows.map(padronRow).filter(row=>row.filaId===p.sheetRowId);
      const fila=candidatas[0];
      if(candidatas.length>1||fila&&(fila.key!==nameKey(p.jugador)||fila.dni&&p.dni&&fila.dni!==p.dni))
        throw new AccessError('CONFLICTO','La fila vinculada en Sheets cambió. Revisá el padrón antes de dar de baja.',409);
      p.bajaCargaPadron={sheetId,filaId:p.sheetRowId,huella:fila?sha([fila.apellido,fila.nombre,fila.dni,fila.categoria,fila.equipo]):null};
    }
    Object.assign(p,{activo:false,bajaFecha:now().slice(0,10),bajaPor:actor.nombre});
  }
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
  const names=rosterNames(s.padron);
  for(const r of s.asistencia){
    const id=!r.jugadorId&&names.get(attendanceName(r));
    if(id)r.jugadorId=id;
  }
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
  if(d.tipo==='EVALUACION')return state.evaluaciones.filter(r=>group(r)&&r.fecha===d.fecha&&(d.subjectId?r.jugadorId===d.subjectId:same(r.jugador,d.jugador)));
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
export {grupoClave,grupoDelCatalogo,catalogoResolver,planGrupos,planRevision,aplicarRenombres,activo,nameKey,planPadron,previewPadron,sha,copy,resource,empty,applyOperation,visible,auditSlice,records,fromRecords,puedeVerObservacion};
