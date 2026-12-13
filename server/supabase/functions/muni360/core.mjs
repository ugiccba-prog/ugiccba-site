import {handleCompetencia} from './competencia.mjs';
import {dashboard} from './dashboard.mjs';
import {handleInteligencia} from './inteligencia.mjs';
import {handlePublicSurveys,handleSurveys} from './surveys.mjs';
import {handleComunidad} from './comunidad.mjs';
import {AccessError,actorFrom,authorize,validateAccess,ROLES,CAPS,equipoRestringido,evaluacionesHabilitadas} from './policy.mjs';
import {sha,copy,resource,empty,applyOperation,visible,auditSlice,puedeVerObservacion,previewPadron,nameKey,grupoDelCatalogo,catalogoResolver} from './domain.mjs';
const ESTADOS_COPIA={solicitada:'La copia está solicitada y todavía no empezó.',procesando:'La copia se está procesando; todavía no se confirmó tras leer Google.',error:'La última copia falló y se reintentará.',retirando:'La planilla se está retirando.',retirada:'La planilla está retirada: no se sincroniza.',sin_planilla:'Esta actividad todavía no tiene planilla.'};
// Todo lo que la revisión del padrón propone aplicar o corregir cuenta como carga pendiente.
const pendientesDePadron=p=>{const g=p.grupos||{},n=a=>Array.isArray(a)?a.length:0,out=[];
 for(const [nombre,cantidad] of [['altas',n(p.altas)],['pasajes de grupo',n(p.movimientos)],['reactivaciones',n(p.reactivaciones)],['correcciones',n(p.correcciones)],['bajas propuestas',n(p.bajasPropuestas)],['filas con errores',n(p.errores)],['conflictos',n(p.conflictos)],['grupos nuevos',n(p.gruposNuevos)],['altas de Equipos',n(g.altas)],['renombres de Equipos',n(g.renombres)],['archivos de Equipos',n(g.archivos)],['reactivaciones de Equipos',n(g.reactivaciones)],['errores de Equipos',n(g.errores)]])if(cantidad)out.push(cantidad+' '+nombre);
 return out;};
const groupTypes=['ALTA_PADRON','BAJA_PADRON','ASISTENCIA','EVALUACION','DUA','LEGAJO','RECONOCIMIENTO'];
const norm=x=>String(x||'').trim().toLowerCase();
const rosterDnis=rows=>[...new Set((rows||[]).map(r=>String(r.dni??'').replace(/[.\s]/g,'')).filter(x=>/^\d{7,8}$/.test(x)))];
async function institutionalRegistry(rpc,actor,activity,rows,loaded){
 const keys=[...new Set(rows.map(r=>nameKey([r.apellido,r.nombre].filter(Boolean).join(' ')||r.jugador)).filter(Boolean))];
 const registry=await rpc('mc_people_candidates',{p_uid:actor.id,p_activity:activity,p_keys:keys});
 registry.dniIds=Object.fromEntries(rosterDnis(rows).map(dni=>{const known=(loaded.identities||[]).find(r=>r[0]===sha(loaded.idSecret+':'+dni));return [dni,known?{id:known[1],status:known[2]}:null];}));
 return registry;
}
// Catálogo de equipos/grupos (migración 031). Sin la migración se conserva el comportamiento anterior.
async function catalogoGrupos(rpc,actor,activity){
 try{return (await rpc('mc_grupos',{p_action:'list',p:{actorUid:actor.id,activity}})).grupos;}
 catch(e){if(e.code==='42883'||e.dbCode==='42883'||e.dbCode==='PGRST202')return null;throw e;}
}
// Las altas manuales usan el nombre registrado del grupo y no cargan personas en un grupo archivado.
function grupoCanonico(grupos,categoria,equipo){
 const g=typeof categoria==='string'&&typeof equipo==='string'?grupoDelCatalogo(grupos,categoria,equipo):null;
 if(g?.estado==='archivado')throw new AccessError('CONFLICTO','El equipo/grupo «'+g.equipoGrupo+' · '+g.tira+'» está archivado. Reactivalo antes de asignarle personas.',409);
 return g?{categoria:g.equipoGrupo,equipo:g.tira}:{categoria,equipo};
}
// Una carga hecha con el nombre anterior de un grupo (por ejemplo, sin conexión antes
// de un renombre) se guarda en el mismo grupo; la fila conserva el nombre con que se tomó.
async function resolverNombreAnterior(rpc,actor,d){
 if(!['ASISTENCIA','EVALUACION','RECONOCIMIENTO'].includes(d.tipo)||typeof d.categoria!=='string'||typeof d.equipo!=='string')return false;
 const grupos=await catalogoGrupos(rpc,actor,d.deporte);if(!grupos)return false;
 const porId=typeof d.grupoId==='string'?grupos.find(g=>g.id===d.grupoId):null,vigente=catalogoResolver(grupos)(d.categoria,d.equipo);
 const r=vigente&&!vigente.anterior?null:porId?{g:porId,anterior:true}:vigente;
 if(!r||!r.anterior||r.g.estado!=='activo')return false;
 d.nombreRegistro={categoria:d.categoria,equipo:d.equipo};d.categoria=r.g.equipoGrupo;d.equipo=r.g.tira;
 return true;
}
// Operaciones de la pestaña Equipos para la base, con el traslado de versiones del
// nombre anterior al nuevo (misma forma que resource()).
function operacionesGrupos(rev,versions){
 const lower=v=>String(v||'').trim().toLowerCase(),versiones=[];
 for(const r of rev.gp.renombres){
  const de=[lower(r.de.equipoGrupo),lower(r.de.tira)],a=[lower(r.a.equipoGrupo),lower(r.a.tira)];
  if(de[0]===a[0]&&de[1]===a[1])continue;
  for(const key of Object.keys(versions||{})){
   let k;try{k=JSON.parse(key);}catch(_){continue;}
   if(Array.isArray(k)&&['PADRON','ASISTENCIA','EVALUACION'].includes(k[0])&&k[1]===de[0]&&k[2]===de[1])versiones.push({de:key,a:JSON.stringify([k[0],a[0],a[1],...k.slice(3)])});
  }
 }
 return {altas:rev.gp.altas.map(a=>({id:a.id,equipoGrupo:a.equipoGrupo,tira:a.tira})),renombres:rev.gp.renombres.map(r=>({id:r.id,equipoGrupo:r.a.equipoGrupo,tira:r.a.tira})),
  reactivaciones:rev.gp.reactivaciones.map(a=>a.id),archivos:rev.gp.archivos.map(a=>a.id),versiones};
}
const GRUPOS_RUTAS={'/api/grupos/list':'list'};
const equal=(x,y)=>JSON.stringify(x)===JSON.stringify(y);
export function documents(state){
 const map=new Map();
 const add=(kind,rows,keys)=>{for(const row of rows){const key=keys.map(k=>kind==='evaluaciones'&&k==='jugador'?(row.evalKey||row.jugador):row[k]||''),id=JSON.stringify([kind,key]);if(!map.has(id))map.set(id,{kind,key,data:{kind,rows:[]}});map.get(id).data.rows.push(row);}};
 add('padron',state.padron,['categoria','equipo']);add('asistencia',state.asistencia,['fecha','categoria','equipo']);add('evaluaciones',state.evaluaciones,['fecha','categoria','equipo','jugador']);add('sesiones',state.sesiones,['id']);map.set('config',{kind:'config',key:[],data:{kind:'config',gestos:state.gestos,email:state.email}});return map;
}
function deltas(before,after){const b=documents(before),a=documents(after);return [...new Set([...b.keys(),...a.keys()])].filter(k=>!equal(b.get(k)?.data,a.get(k)?.data)).map(k=>({kind:(a.get(k)||b.get(k)).kind,key:(a.get(k)||b.get(k)).key,before:b.get(k)?.data||null,after:a.get(k)?.data||null}));}
export function prepare(loaded,d,actor,now=()=>new Date().toISOString(),hashBase=d){
 const {state:before,meta,versions}=loaded,key=resource(d),groupKey=resource({tipo:'PADRON',categoria:d.categoria,equipo:d.equipo});
 if(!/^[a-zA-Z0-9_-]{16,100}$/.test(d.requestId||''))throw new AccessError('VALIDACION','Identificador de operación inválido.',400);
 if(d.accessVersion!==actor.version)throw new AccessError('CONFLICTO','Cambió tu autorización. Volvé a ingresar y revisá la carga.',409);
 if(!Number.isInteger(d.revision)||d.revision!==(versions[key]||0)||d.temporada!==meta.temporada)throw new AccessError('CONFLICTO','Otra persona modificó este registro o cambió la temporada. Actualizá y revisá la carga.',409);
 if(groupTypes.includes(d.tipo)&&d.rosterRevision!==(versions[groupKey]||0))throw new AccessError('CONFLICTO','El padrón del grupo cambió. Actualizá antes de guardar.',409);
 if(groupTypes.includes(d.tipo)&&d.tipo!=='ALTA_PADRON'){
  const roster=before.padron.filter(p=>p.activo!==false&&norm(p.categoria)===norm(d.categoria)&&norm(p.equipo)===norm(d.equipo)).map(p=>[p.id,p.jugador]);
  if(!equal(roster,d.roster))throw new AccessError('CONFLICTO','El plantel cambió. Actualizá antes de guardar.',409);
 }
 const after=applyOperation(before,d,actor,{idSecret:loaded.idSecret,now,registry:loaded.registry||{}});
 if(['ALTA_PADRON','ALTA_PADRON_LOTE','PADRON_SYNC','LEGAJO'].includes(d.tipo)){
  for(const p of after.padron){if(!p.dni)continue;const known=(loaded.identities||[]).find(r=>r[0]===sha(loaded.idSecret+':'+p.dni));if(known){const previous=before.padron.find(x=>x.id===p.id);if(known[2]==='reservado'&&previous?.dni!==p.dni||previous&&previous.id!==known[1])throw new AccessError('CONFLICTO','El DNI requiere revisión de Dirección.',409);p.id=known[1];}}
  const seen=new Map();for(const p of after.padron){const k=JSON.stringify([norm(p.categoria),norm(p.equipo),p.id]);if(seen.has(k)&&seen.get(k)!==p.jugador)throw new AccessError('CONFLICTO','Hay un DNI repetido con nombres diferentes en el grupo.',409);seen.set(k,p.jugador);}
 }
 const stamp=now(),clean=copy(hashBase);delete clean.accessVersion;delete clean.rows;delete clean.equipos;delete clean.snapshotRevision;
 const rev=d.tipo==='PADRON_SYNC'?loaded.registry?.ultimaRevision:null,grupos=rev?.gp.activo?operacionesGrupos(rev,versions):null;
 const audit={id:d.requestId,fecha:stamp,uid:actor.id,autor:actor.nombre,rol:actor.rol,tipo:d.tipo,deporte:d.deporte,categoria:d.categoria||'',equipo:d.equipo||'',jugador:d.jugador||'',antes:auditSlice(before,d),despues:auditSlice(after,d)};
 if(grupos)audit.despues={...audit.despues,grupos:{altas:rev.gp.altas.map(a=>a.equipoGrupo+' · '+a.tira),renombres:rev.gp.renombres.map(r=>r.de.equipoGrupo+' · '+r.de.tira+' → '+r.a.equipoGrupo+' · '+r.a.tira),archivos:rev.gp.archivos.map(a=>a.equipoGrupo+' · '+a.tira),reactivaciones:rev.gp.reactivaciones.map(a=>a.equipoGrupo+' · '+a.tira)}};
 return {...(grupos?{grupos}:{}),uid:actor.id,actorVersion:actor.version,activity:d.deporte,...(d.tipo==='PADRON_SYNC'?{snapshotRevision:d.snapshotRevision,registryRevision:loaded.registry?.revision}:{}),...(d.tipo==='BAJA_PADRON'&&d.quitarDeSheets===true?{snapshotRevision:loaded.registry.bajaSheets.revision,bajaSheetId:loaded.registry.bajaSheets.sheetId}:{}),operation:d.rows?{...d,rows:undefined,equipos:undefined}:d,hash:sha(clean),resource:key,rosterKey:groupKey,checkRoster:groupTypes.includes(d.tipo),rosterChanged:!equal(before.padron,after.padron),baseVersion:meta.version,changes:deltas(before,after),fichas:Object.entries(after.fichas).filter(([id,f])=>!equal(f,before.fichas[id])).map(([id,f])=>({id,before:before.fichas[id]||null,after:f})),archive:d.tipo==='RESET_DATOS'?{id:'temporada_'+d.requestId,fecha:stamp,modo:d.modo,autor:actor.id,state:before,temporada:meta.temporada}:null,audit};
}
function versionesEquipos(versions,actor,activity,state){
 const rosterIds=new Set(state.padron.map(p=>p.id));
 const eligible=new Set(state.padron.flatMap(p=>[p.id,p.jugador].filter(Boolean).map(key=>JSON.stringify([norm(p.categoria),norm(p.equipo),norm(key)]))));
 const groups=new Set((actor.teams[activity]||[]).filter(p=>!p.archivado).map(p=>JSON.stringify([norm(p.categoria),norm(p.equipo)])));
 return Object.fromEntries(Object.entries(versions).filter(([key])=>{
  try{
   const [type,category,team,,name]=JSON.parse(key);
   // Recognition writes share the private record revision without reading its contents.
   if(type==='LEGAJO')return rosterIds.has(category);
   if(!['PADRON','ASISTENCIA','EVALUACION'].includes(type)||!groups.has(JSON.stringify([category,team])))return false;
   if(type!=='EVALUACION')return true;
   return evaluacionesHabilitadas(actor,activity)&&eligible.has(JSON.stringify([category,team,name]));
  }catch(_){return false;}
 }));
}
export function createHandler({rpc,verify,now=()=>Date.now(),notify,aiGenerate,geminiApiKey='',comunidadEnabled=false}){
 const service=(action,p)=>rpc('mc_service',{p_action:action,p});
 return async function handle(input){
  if(typeof input.path==='string'&&input.path.startsWith('/api/comunidad/'))return handleComunidad({rpc,verify,notify,comunidadEnabled},input);
  if(input.path==='/api/surveys/public'||input.path==='/api/surveys/submit')return handlePublicSurveys({path:input.path,body:input.body||{},rpc,now:now()});
  const identity=await verify(input.token),targetUid=input.body.uid,d={...input.body};
  for(const k of ['token','idToken','actor','uid','rol','areas','capabilities','path','nombreRegistro','equipos'])delete d[k];
  const hashBase=copy(d);let nombreAnteriorResuelto=false;
  const probarNombreAnterior=async who=>!nombreAnteriorResuelto&&(nombreAnteriorResuelto=await resolverNombreAnterior(rpc,who,d));
  const context=await service('touch',{...identity,allowCreate:input.path==='/api/me'}),{user,owner,areas}=context;
  let actor,accessStatus=user?.status;
  try{actor=actorFrom(user,areas,now(),owner);}catch(e){
   if(input.path!=='/api/me'||!(e instanceof AccessError))throw e;
   if(e.code==='VENCIDO')accessStatus='vencido';
   else if(e.code!=='PENDIENTE'||user?.status==='activo')throw e;
  }
  if(input.path==='/api/me')return {ok:true,profile:{uid:identity.uid,nombre:user.nombre,email:user.email,status:actor?'activo':accessStatus,expiresAt:user.expiresAt||null,rol:user.rol,areas:actor?.areas||[],capabilities:actor?.capabilities||{},version:user.version,canManageUsers:identity.uid===owner},catalog:{areas,roles:ROLES,capabilities:CAPS}};
  if(input.path.startsWith('/api/team-access/')){
   const action={'/api/team-access/list':'list','/api/team-access/save':'save','/api/team-access/save-team':'saveTeam'}[input.path];
   if(!action)throw new AccessError('RUTA','Ruta inexistente.',404);
   if(actor.id!==owner && actor.rol!=='Coordinación')throw new AccessError('PERMISOS','Sólo Dirección y Coordinación pueden asignar equipos.');
   if(!actor.areas.includes(d.deporte))throw new AccessError('PERMISOS','Actividad fuera de tu alcance.');
   const result=await rpc('mc_team_access',{p_action:action,p:{
    actorUid:actor.id,activity:d.deporte,targetUid,revision:d.revision,teams:d.teams,team:d.team,changes:d.changes
   }});
   return {ok:true,...result};
  }
  if(input.path.startsWith('/api/users/')){
   if(identity.uid!==owner)throw new AccessError('PERMISOS','Sólo el propietario administra permisos.');
   if(input.path==='/api/users/history')return {ok:true,...await service('permissionHistory',{uid:actor.id})};
   if(input.path==='/api/users/list'){const offset=d.cursor==null?0:Number(d.cursor);if(!Number.isSafeInteger(offset)||offset<0)throw new AccessError('VALIDACION','Página inválida.',400);const r=await service('users',{uid:actor.id,offset,archived:d.archived===true});return {ok:true,users:r.users,nextCursor:r.total>offset+200?String(offset+200):null};}
   if(input.path==='/api/users/add'){
    const email=typeof d.email==='string'?d.email.trim().toLowerCase():'';
    if(email.length>254||!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email))throw new AccessError('VALIDACION','Ingresá un correo válido.',400);
    const access=validateAccess({...input.body,revision:0,status:'activo'},areas);
    return {ok:true,...await service('addUser',{uid:actor.id,email,access})};
   }
   if(input.path==='/api/users/archive'){
    if(typeof targetUid!=='string'||!Number.isInteger(d.revision)||typeof d.archived!=='boolean')throw new AccessError('VALIDACION','Acceso inválido.',400);
    return {ok:true,...await service('archiveUser',{uid:actor.id,target:targetUid,revision:d.revision,archived:d.archived})};
   }
   if(input.path==='/api/users/update'){if(typeof targetUid!=='string')throw new AccessError('VALIDACION','Usuario inválido.',400);return {ok:true,...await service('updateUser',{uid:actor.id,target:targetUid,revision:d.revision,access:validateAccess(input.body,areas)})};}
   throw new AccessError('RUTA','Ruta inexistente.',404);
  }
  if(input.path.startsWith('/api/competencia/'))return handleCompetencia({actor,owner,path:input.path,body:d,rpc,service});
  if(input.path==='/api/dashboard')return dashboard(actor,owner,d,service,now());
  if(input.path.startsWith('/api/inteligencia/'))return handleInteligencia({actor,owner,path:input.path,body:d,rpc,now:now(),aiGenerate,geminiApiKey});
  if(input.path.startsWith('/api/surveys/'))return handleSurveys({actor,owner,path:input.path,body:d,rpc,now:now()});
  if(input.path==='/api/sheets/projection'){
   if(actor.id!==owner||actor.rol!=='Dirección UGI')throw new AccessError('PERMISOS','Sólo Dirección UGI administra las planillas.');
   authorize(actor,{deporte:d.deporte,tipo:'LECTURA'});
   return {ok:true,...await rpc('mc_request_sheet_projection',{p_uid:actor.id,p_activity:d.deporte})};
  }
  if(input.path==='/api/sheets/sync'&&actor.id!==owner)throw new AccessError('PERMISOS','Sólo el propietario administra la sincronización.');
  if(input.path==='/api/sheets/automation'){if(actor.id!==owner)throw new AccessError('PERMISOS','Sólo Dirección configura el puente.');return {ok:true,enabled:true,automatico:true,intervaloMinutos:5,mensaje:'El puente de Sheets se configura desde el proyecto de mantenimiento.'};}
  if(input.path==='/api/admin/reset-status'){
   if(actor.id!==owner)throw new AccessError('PERMISOS','Solo la cuenta propietaria puede consultar el borrado.');
   return {ok:true,...await rpc('mc_reset_status',{p_uid:actor.id})};
  }
  if(input.path==='/api/admin/reset-cancelar'){
   if(actor.id!==owner)throw new AccessError('PERMISOS','Solo la cuenta propietaria puede cancelar el borrado.');
   return {ok:true,...await rpc('mc_reset_cancel',{p_uid:actor.id})};
  }
  if(input.path==='/api/admin/reset-pruebas'){
   if(actor.id!==owner)throw new AccessError('PERMISOS','Solo la cuenta propietaria puede borrar los datos de prueba.');
   if(d.deporte!=null&&(typeof d.deporte!=='string'||!areas.includes(d.deporte)))throw new AccessError('VALIDACION','Actividad inválida.',400);
   return {ok:true,...await rpc('mc_reset_pruebas',{p_uid:actor.id,p_confirm:typeof d.confirmacion==='string'?d.confirmacion:'',p_activity:d.deporte??null})};
  }
  if(input.path.startsWith('/api/grupos/')){
   const action=GRUPOS_RUTAS[input.path];
   if(!action)throw new AccessError('RUTA','Ruta inexistente.',404);
   if(typeof d.deporte!=='string'||!actor.areas.includes(d.deporte))throw new AccessError('PERMISOS','No tenés acceso a esa actividad.');
   if(action!=='list'&&!/^[a-zA-Z0-9_-]{16,100}$/.test(d.requestId||''))throw new AccessError('VALIDACION','Identificador de operación inválido.',400);
   return {ok:true,...await rpc('mc_grupos',{p_action:action,p:{actorUid:actor.id,activity:d.deporte,id:d.id,equipoGrupo:d.equipoGrupo,tira:d.tira,requestId:d.requestId}})};
  }
  if(input.path==='/api/padron/link'){authorize(actor,{deporte:d.deporte,tipo:'PADRON_SYNC'});return {ok:true,...await rpc('mc_sheet_link',{p_uid:actor.id,p_activity:d.deporte})};}
  if(input.path==='/api/padron/colonia-planes'){
   authorize(actor,{deporte:'Colonia',tipo:'PADRON_SYNC'});
   return {ok:true,...await rpc('mc_colonia_planes',{p_uid:actor.id})};
  }
  if(input.path==='/api/padron/preview'){
   authorize(actor,{deporte:d.deporte,tipo:'PADRON_SYNC'});
   const snapshot=await rpc('mc_staging_snapshot',{p_uid:actor.id,p_activity:d.deporte}),rows=snapshot.rows,l=await service('load',{uid:actor.id,activity:d.deporte,dnis:rosterDnis(rows)}),current=actorFrom(l.actor,areas,now(),owner);authorize(current,{deporte:d.deporte,tipo:'PADRON_SYNC'});
   const registry=await institutionalRegistry(rpc,current,d.deporte,rows,l);registry.grupos=await catalogoGrupos(rpc,current,d.deporte);registry.equipos=snapshot.equipos??undefined;
   return {ok:true,...previewPadron(l.state,rows,current,d.decisiones||{},registry),updatedAt:snapshot.updatedAt,revision:l.versions[resource({tipo:'PADRON_SYNC',deporte:d.deporte})]||0,temporada:l.meta.temporada};
  }
  if(['/api/sheets/status','/api/sheets/retire','/api/sheets/retire/cancel','/api/sheets/reconnect'].includes(input.path)){
   // Retiro seguro y estado de la copia: sólo la Dirección UGI propietaria, con acceso a la actividad.
   if(actor.id!==owner||actor.rol!=='Dirección UGI')throw new AccessError('PERMISOS','Sólo Dirección UGI administra las planillas.');
   authorize(actor,{deporte:d.deporte,tipo:'LECTURA'});
   const requestId=typeof d.requestId==='string'?d.requestId:'';
   if(input.path==='/api/sheets/status')return {ok:true,...await rpc('mc_sheet_status',{p_uid:actor.id,p_activity:d.deporte})};
   if(input.path==='/api/sheets/retire/cancel')return {ok:true,...await rpc('mc_cancel_sheet_retirement',{p_uid:actor.id,p_activity:d.deporte})};
   if(!/^[a-zA-Z0-9_-]{16,100}$/.test(requestId))throw new AccessError('VALIDACION','Identificador de operación inválido.',400);
   if(input.path==='/api/sheets/reconnect')return {ok:true,...await rpc('mc_reconnect_sheet',{p_uid:actor.id,p_activity:d.deporte,p_request:requestId})};
   // Un reintento o un doble clic con el retiro ya en curso (o hecho) se resuelve sin releer ni revisar nada de nuevo.
   const actual=await rpc('mc_sheet_status',{p_uid:actor.id,p_activity:d.deporte});
   if(actual.planilla==='retiring'||actual.planilla==='retired')return {ok:true,...await rpc('mc_request_sheet_retirement',{p_uid:actor.id,p_activity:d.deporte,p_request:requestId,p_revision:''})};
   // Retiro: la lectura vigente de CargaPadron/Equipos no puede tener nada sin aplicar. Si lo tiene, no se retira.
   const snapshot=await rpc('mc_staging_snapshot',{p_uid:actor.id,p_activity:d.deporte}),rows=snapshot.rows,l=await service('load',{uid:actor.id,activity:d.deporte,dnis:rosterDnis(rows)}),current=actorFrom(l.actor,areas,now(),owner);
   const registry=await institutionalRegistry(rpc,current,d.deporte,rows,l);registry.grupos=await catalogoGrupos(rpc,current,d.deporte);registry.equipos=snapshot.equipos??undefined;
   const pendientes=pendientesDePadron(previewPadron(l.state,rows,current,{},registry));
   if(pendientes.length)throw new AccessError('PENDIENTES','CargaPadron o Equipos tienen cambios sin aplicar ('+pendientes.join(', ')+'). Revisá y aplicá el padrón, o corregí la planilla, antes de retirarla.',409);
   return {ok:true,...await rpc('mc_request_sheet_retirement',{p_uid:actor.id,p_activity:d.deporte,p_request:requestId,p_revision:String(snapshot.revision)})};
  }
  if(input.path!=='/api/operations'&&!input.path.startsWith('/api/sheets/'))throw new AccessError('RUTA','Ruta inexistente.',404);
  if(input.path==='/api/sheets/staging')throw new AccessError('RUTA','Usá la revisión del padrón desde Sheets.',410);
  if(d.tipo==='LOGOUT')return {ok:true};
  try{authorize(actor,d.tipo==='RESULTADO'||input.path==='/api/sheets/sync'?{...d,tipo:'LECTURA'}:d);}
  catch(e){
   // Un Profe con una carga hecha antes de un renombre: se resuelve por el nombre anterior.
   if(!(input.path==='/api/operations'&&e.code==='PERMISOS'&&await probarNombreAnterior(actor)))throw e;
   authorize(actor,d);
  }
  if(input.path==='/api/operations'&&['ALTA_PADRON','ALTA_PADRON_LOTE'].includes(d.tipo)){
   const grupos=await catalogoGrupos(rpc,actor,d.deporte);
   if(grupos&&d.tipo==='ALTA_PADRON')Object.assign(d,grupoCanonico(grupos,d.categoria,d.equipo));
   if(grupos&&d.tipo==='ALTA_PADRON_LOTE'&&Array.isArray(d.grupos))d.grupos=d.grupos.map(g=>g&&typeof g==='object'?{...g,...grupoCanonico(grupos,g.categoria,g.equipo)}:g);
  }
  if(input.path==='/api/sheets/sync'){
   const l=await service('load',{uid:actor.id,activity:d.deporte});
   if(l.meta.projectedVersion<l.meta.version)throw new AccessError('SINCRONIZACION','La copia se procesa en segundo plano. Actualizá en unos minutos.',409);
   // «Verificado» exige cola vacía y una confirmación posterior a releer Google; una regeneración de la misma versión no cuenta.
   const s=await rpc('mc_sheet_status',{p_uid:actor.id,p_activity:d.deporte}),aviso=ESTADOS_COPIA[s.estado];
   if(s.estado!=='sincronizado')throw new AccessError('SINCRONIZACION',(aviso||'La copia no está confirmada.')+(s.error?' Detalle: '+s.error:''),409);
   return {ok:true,verified:true,actividad:d.deporte,version:l.meta.version,confirmadaEn:s.confirmadaEn};
  }
  if(d.tipo==='EXPORTAR')return {ok:true};
  if(d.tipo==='RESULTADO'){const r=await service('receipt',{uid:actor.id,activity:d.deporte,request:d.requestId});return {ok:true,committed:!!r&&r.actor===actor.id,result:r?.actor===actor.id?r.result:null};}
  if(d.tipo==='AUDITORIA'){
   const offset=d.cursor==null?0:Number(d.cursor);if(!Number.isSafeInteger(offset)||offset<0)throw new AccessError('VALIDACION','Página inválida.',400);
   const r=await service('audit',{uid:actor.id,activity:d.deporte,offset,...(d.auditId?{auditId:d.auditId}:{})});
   if(d.auditId){if(!r||!actor.capabilities.verLegajo&&r.uid!==actor.id||r.tipo==='LEGAJO'&&!actor.capabilities.verLegajo)throw new AccessError('PERMISOS','Detalle privado.');const out=copy(r);const redact=v=>{if(v&&typeof v==='object')for(const k of Object.keys(v)){if(k==='dni'&&!actor.capabilities.verDni)v[k]='';else if(k==='observacion'&&!puedeVerObservacion(actor))delete v[k];else redact(v[k]);}};redact(out);return {ok:true,...out};}
   return {ok:true,events:r.filter(e=>actor.capabilities.verLegajo||e.uid===actor.id).slice(0,50).map(({antes,despues,...e})=>e),nextCursor:r.length>50?String(offset+50):null};
  }
  const scoped=!['LECTURA','RESET_DATOS','ALTA_PADRON_LOTE','PADRON_SYNC'].includes(d.tipo),claveRegistro=()=>d.tipo==='ASISTENCIA'?[d.fecha,d.categoria,d.equipo]:d.tipo==='EVALUACION'?[d.fecha,d.categoria,d.equipo,d.subjectId||d.jugador]:d.tipo==='SESION_UGI'?[d.requestId]:null;
  if(d.tipo!=='LECTURA'){
   const clean=copy(hashBase);delete clean.accessVersion;
   const receipt=await service('receipt',{uid:actor.id,activity:d.deporte,request:d.requestId});
   if(receipt){if(receipt.actor!==actor.id||receipt.hash!==sha(clean))throw new AccessError('CONFLICTO','Ese identificador ya se usó para otra carga.',409);return receipt.result;}
  }
  if(d.tipo==='PADRON_SYNC'){const snapshot=await rpc('mc_staging_snapshot',{p_uid:actor.id,p_activity:d.deporte});d.rows=snapshot.rows;d.equipos=snapshot.equipos??undefined;d.snapshotRevision=snapshot.revision;}
  for(let attempt=0;attempt<4;attempt++){
   if(d.tipo==='LECTURA'&&d.temporada&&equipoRestringido(actor,d.deporte))throw new AccessError('PERMISOS','No tenés acceso a temporadas archivadas.');
   const loadArgs={uid:actor.id,activity:d.deporte,...(d.temporada&&d.tipo==='LECTURA'?{archive:d.temporada}:{}),...(scoped?{scope:'operation',category:d.categoria||'',team:d.equipo||'',recordKey:claveRegistro(),...(d.tipo==='EVALUACION'&&d.subjectId?{recordKeyLegacy:[d.fecha,d.categoria,d.equipo,d.jugador]}:{})}:{}),dnis:[...(d.jugadores||[]).map(j=>j.dni).filter(Boolean),...(d.grupos||[]).flatMap(g=>(g.jugadores||[]).map(j=>j.dni).filter(Boolean)),...(d.ficha?.dni?[d.ficha.dni]:[]),...(d.rows||[]).map(r=>String(r.dni??'').replace(/[.\s]/g,'')).filter(x=>/^\d{7,8}$/.test(x))]};
   const loaded=await service('load',loadArgs),current=actorFrom(loaded.actor,areas,now(),owner);
   if(['ASISTENCIA','EVALUACION','RECONOCIMIENTO'].includes(d.tipo)&&!loaded.state.padron.some(p=>p.activo!==false&&norm(p.categoria)===norm(d.categoria)&&norm(p.equipo)===norm(d.equipo))&&await probarNombreAnterior(current)){attempt--;continue;}
   authorize(current,d);
   if(d.tipo==='LECTURA'){
    const scopedCoach=equipoRestringido(current,d.deporte);
    if(d.temporada&&scopedCoach)throw new AccessError('PERMISOS','No tenés acceso a temporadas archivadas.');
    const out=visible(loaded.state,current,d.deporte);out.asistencia=out.asistencia.map(r=>({...r,estado:r.estado+(r.puntosCiudad?' | Pts:'+r.puntosCiudad:'')+(r.clima&&r.clima!=='N'?' | Clima:'+r.clima:'')}));
    let backup=null,sheetsStatus=loaded.meta.projectedVersion>=loaded.meta.version?'synced':'pending';
    if(current.id===owner){
     try{backup=await rpc('mc_backup_status',{p_uid:current.id});}catch(_){/* Optional status must not block access to confirmed records. */}
     try{const st=await rpc('mc_sheet_status',{p_uid:current.id,p_activity:d.deporte});if(st&&typeof st.estado==='string')sheetsStatus=st.estado==='sincronizado'?'synced':'pending';}catch(_){/* Fallback to version comparison before migration 034. */}
    }
    return {ok:true,...out,versiones:scopedCoach?versionesEquipos(loaded.versions,current,d.deporte,out):loaded.versions,temporada:loaded.meta.temporada,version:loaded.meta.version,archivos:scopedCoach?[]:loaded.archives,...(scopedCoach?{scopeEquipos:true,evaluacionesHabilitadas:evaluacionesHabilitadas(current,d.deporte),accessVersion:current.version}:{}),sheetsStatus,backup};
   }
   const operationTimestamp=new Date(now()).toISOString();
   if(d.tipo==='PADRON_SYNC'){loaded.registry=await institutionalRegistry(rpc,current,d.deporte,d.rows,loaded);loaded.registry.grupos=await catalogoGrupos(rpc,current,d.deporte);loaded.registry.equipos=d.equipos;}
   if(d.tipo==='BAJA_PADRON'&&d.quitarDeSheets===true&&d.deporte==='Colonia'){
    const args={p_uid:current.id,p_activity:d.deporte};
    const [{sheetId},{rows,revision}]=await Promise.all([rpc('mc_sheet_link',args),rpc('mc_staging_snapshot',args)]);
    loaded.registry={...loaded.registry,bajaSheets:{sheetId,rows,revision}};
   }
   const payload=prepare(loaded,d,current,()=>operationTimestamp,hashBase),result=await rpc('mc_commit',{p:payload});if(!result.retry)return result;
  }
  throw new AccessError('RED','Hay otra carga en curso. Se reintentará con el mismo identificador.',503);
 };
}
