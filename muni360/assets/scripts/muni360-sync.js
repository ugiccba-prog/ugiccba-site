(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Muni360Sync = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  class ApiError extends Error {
    constructor(message, code) { super(message); this.code = code; }
  }
  const normalized = v => String(v||'').trim().toLowerCase();
  // Grupo vigente de una carga pendiente: por su grupoId o por su nombre; si el grupo se
  // renombró y la carga no trae ID, por las personas de la lista.
  const grupoActual = (snapshot,payload) => {
    const padron=snapshot.padron||[],porNombre=r=>normalized(r.categoria)===normalized(payload.categoria)&&normalized(r.equipo)===normalized(payload.equipo);
    let filas=payload.grupoId?padron.filter(p=>p.grupoId===payload.grupoId):[];
    if(!filas.length)filas=padron.filter(porNombre);
    if(!filas.length&&payload.datos){
      const claves=Object.keys(payload.datos).map(k=>k.startsWith('@id:')?k.slice(4):normalized(k)),cuenta={};
      padron.filter(p=>p.grupoId&&(claves.includes(p.id)||claves.includes(normalized(p.jugador)))).forEach(p=>{cuenta[p.grupoId]=(cuenta[p.grupoId]||0)+1;});
      const id=Object.keys(cuenta).sort((a,b)=>cuenta[b]-cuenta[a])[0];if(id)filas=padron.filter(p=>p.grupoId===id);
    }
    return filas.length?{categoria:filas[0].categoria,equipo:filas[0].equipo,filas}:null;
  };
  // Conserva las marcas de quienes siguen en el grupo; quien ya no está, sale de la lista.
  const adaptarAsistencia = (payload,filas) => {
    const porId={},porNombre={},repetidos={};
    Object.entries(payload.datos||{}).forEach(([k,v])=>{if(k.startsWith('@id:'))porId[k.slice(4)]=v;else porNombre[normalized(k)]=v;});
    filas.forEach(p=>{repetidos[normalized(p.jugador)]=(repetidos[normalized(p.jugador)]||0)+1;});
    const datos={},faltan=[];
    filas.forEach(p=>{const v=porId[p.id]??(repetidos[normalized(p.jugador)]===1?porNombre[normalized(p.jugador)]:undefined);if(v===undefined)faltan.push(p.jugador);else datos[repetidos[normalized(p.jugador)]>1?'@id:'+p.id:p.jugador]=v;});
    if(faltan.length)throw new ApiError('La lista pendiente se adaptó al grupo actual, pero falta marcar a: '+faltan.join(', ')+'. Abrí la lista de esa fecha, completala y guardá.','CONFLICTO');
    payload.datos=datos;
  };
  const rosterFor = (snapshot,payload) => (snapshot.padron||[]).filter(p=>normalized(p.categoria)===normalized(payload.categoria) && normalized(p.equipo)===normalized(payload.equipo)).map(p=>[p.id,p.jugador]);
  const keyFor = d => ['DUA','LEGAJO','RECONOCIMIENTO'].includes(d.tipo) ? JSON.stringify([d.tipo==='DUA'?'DUA':'LEGAJO',d.subjectId]) : JSON.stringify([d.tipo, normalized(d.categoria), normalized(d.equipo), d.fecha || '', normalized(d.tipo==='EVALUACION'&&d.subjectId?d.subjectId:d.jugador)]);
  const splitAverage = (evaluaciones, comunes) => {
    const groups = { tecnico: [], formativo: [] };
    evaluaciones.forEach(e => Object.entries(e.notas || {}).forEach(([g, n]) => {
      if (typeof n === 'number' && Number.isFinite(n) && n >= 1 && n <= 10) groups[comunes.includes(g) ? 'formativo' : 'tecnico'].push(n);
    }));
    return Object.fromEntries(Object.entries(groups).map(([g, vals]) => [g, vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null]));
  };
  const readQueue = (storage, key, onCorrupt) => {
    const raw = storage.getItem(key);
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) throw Error('Formato inválido');
      return parsed;
    } catch (_) {
      try { storage.setItem(`${key}_corrupt_${Date.now()}`, raw); storage.setItem(key, '[]'); } catch (__) {}
      onCorrupt?.();
      return [];
    }
  };
  class Client {
    constructor({ url, fetch: fetcher, storage, session, onStatus = () => {}, id = () => crypto.randomUUID(), lock, getToken, transport = 'http', now = () => Date.now(), random = Math.random }) {
      this.url = url; this.fetch = fetcher; this.storage = storage; this.session = session; this.onStatus = onStatus; this.id = id; this.getToken = getToken; this.transport = transport;
      this.storageKey = (transport==='supabase'?'muni360_supabase_v1_pending_':'muni360_v2_pending_') + session.usuario;
      const stored=storage.getItem(this.storageKey);
      let corruptMessage='';
      this.queue = readQueue(storage, this.storageKey, () => { corruptMessage = 'Se aisló una cola local dañada para evitar bloqueos.'; });
      if(transport==='supabase'&&stored===null){
        const previous=readQueue(storage, 'muni360_v2_pending_'+session.usuario, () => { corruptMessage = 'Se aisló una cola local anterior dañada.'; });
        this.queue=previous.map(e=>({...e,error:'Carga del sistema anterior. Actualizá los datos y revisá antes de reenviarla.',code:'CONFLICTO'}));
        storage.setItem(this.storageKey,JSON.stringify(this.queue));
      }
      this.snapshots = {}; this.readVersions = {}; this.running = null; this.stopped = false;
      this.now=now;this.random=random;this.retryFailures=0;this.nextRetryAt=0;
      if (corruptMessage) this.status(corruptMessage);
      this.lock = lock || (fn => {
        if (typeof navigator !== 'undefined' && navigator.locks) return navigator.locks.request(this.storageKey, fn);
        throw new ApiError('Este navegador no permite guardar pendientes de forma segura entre pestañas. Actualizalo.', 'NAVEGADOR');
      });
    }
    async request(payload, query) {
      if (this.stopped || this.session.expiresAt <= Date.now()) throw new ApiError('La sesión venció. Volvé a ingresar para enviar pendientes.', 'SESION');
      const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 25000);
      let response;
      try {
        let token;try{token=this.getToken?await this.getToken():this.session.token;}catch(e){throw new ApiError('No se pudo verificar Google. Reintentá con conexión.',String(e.code||'').includes('network')?'RED':'SESION');}
        const data=query?{...query,tipo:'LECTURA'}:{...payload};delete data.token;
        if(['apps-script','supabase'].includes(this.transport)){
          response=await this.fetch(this.url,{method:'POST',credentials:'omit',referrerPolicy:'no-referrer',signal:controller.signal,headers:{'Content-Type':'text/plain;charset=UTF-8'},body:JSON.stringify({...data,path:'/api/operations',idToken:token,accessVersion:this.session.versionUsuario})});
        }else response=await this.fetch(this.url,{method:'POST',signal:controller.signal,headers:{'Content-Type':'application/json','Authorization':'Bearer '+token},body:JSON.stringify(data)});
      } finally { clearTimeout(timer); }

      let result;
      try { result = await response.json(); } catch (_) { throw new ApiError('Respuesta inválida del servidor.', 'RED'); }
      if (!response.ok && !result.codigo) throw new ApiError('No se pudo contactar al servidor.','RED');
      if (result.apiVersion !== 2 || ['apps-script','supabase'].includes(this.transport) && result.backendVersion!==(this.transport==='supabase'?'supabase-1.0.0':'apps-script-3.0.0')) throw new ApiError('La actualización de Google todavía no está instalada. Contactá a Dirección UGI.', 'VERSION');
      if (!result.ok) throw new ApiError(result.error || 'El servidor rechazó la carga.', result.codigo || 'SERVIDOR');
      return result;
    }
    async read(deporte, temporada) {
      const sequence=temporada?null:(this.readVersions[deporte]||0)+1;
      if(!temporada)this.readVersions[deporte]=sequence;
      const result = await this.request(null, { deporte, ...(temporada ? { temporada } : {}) });
      if (!temporada && !this.stopped && this.readVersions[deporte]===sequence) this.snapshots[deporte] = result;
      return result;
    }
    persist() { this.storage.setItem(this.storageKey, JSON.stringify(this.queue)); }
    status(message) {
      const blocked=this.queue.find(x=>x.error)||null;
      if(blocked)message=(message===blocked.error?'':message+' ')+ 'Pendiente de '+blocked.payload.deporte+': '+blocked.error;
      this.onStatus({count:this.queue.length,message,blocked});
    }
    async enqueue(payload) {
      if(this.session.rol==='Consulta')throw new ApiError('Tu acceso es de consulta.','PERMISOS');
      if(this.session.rol==='Analista'&&['ASISTENCIA','EVALUACION','SESION_UGI','RECONOCIMIENTO','GESTOS','CONFIG','ALTA_PADRON','ALTA_PADRON_LOTE','PADRON_SYNC','BAJA_PADRON','RESET_DATOS'].includes(payload.tipo))throw new ApiError('El rol Analista no registra cargas de cancha ni administra el padrón.','PERMISOS');
      if (this.stopped) throw new ApiError('Volvé a ingresar.', 'SESION');
      const snapshot = this.snapshots[payload.deporte];
      if (!snapshot) throw new ApiError('Primero conectá y actualizá esta actividad.', 'SIN_DATOS');
      let entry;
      await this.lock(async () => {
        this.queue = readQueue(this.storage, this.storageKey);
        if (payload.tipo === 'RESET_DATOS' && this.queue.length) throw new ApiError('Enviá las cargas pendientes antes de archivar.', 'PENDIENTES');
        const key = keyFor(payload), preceding = this.queue.filter(x => x.payload.deporte === payload.deporte && keyFor(x.payload) === key).length;
        entry = { payload: { ...payload, requestId: this.id(), revision: (snapshot.versiones[key] || 0) + preceding, temporada: snapshot.temporada, ...(['apps-script','supabase'].includes(this.transport)?{roster:rosterFor(snapshot,payload),rosterRevision:snapshot.versiones[keyFor({tipo:'PADRON',categoria:payload.categoria,equipo:payload.equipo})]||0}:{}) }, usuarioVersion: this.session.versionUsuario };
        this.queue.push(entry);
        try { this.persist(); } catch (e) { this.queue.pop(); throw new ApiError('No hay espacio para guardar la carga pendiente. No cierres esta pantalla.', 'ALMACENAMIENTO'); }
        this.status('Carga pendiente de confirmación.');
      });
      await this.flush();
      return !this.queue.some(x => x.payload.requestId === entry.payload.requestId);
    }
    async flush() {
      if (this.running) return this.running;
      this.running = this.lock(async () => {
        this.queue = readQueue(this.storage, this.storageKey);
        return this.drain();
      }).finally(() => { this.running = null; });
      return this.running;
    }
    async drain() {
      const blockedAreas=new Set();
      while (!this.stopped && this.queue.length) {
        const index=this.queue.findIndex(x=>!blockedAreas.has(x.payload.deporte));
        if(index<0)break;
        const entry = this.queue[index];
        if (entry.error) { blockedAreas.add(entry.payload.deporte);this.status(entry.error);continue; }
        if (entry.usuarioVersion !== this.session.versionUsuario) {
          entry.error = 'Cambió tu acceso. Revisá esta carga antes de reenviarla.'; entry.code = 'CONFLICTO'; this.persist(); this.status(entry.error); blockedAreas.add(entry.payload.deporte);continue;
        }
        try {
          const result = await this.request(entry.payload);
          if (this.stopped) return;
          if (result.requestId !== entry.payload.requestId) throw new ApiError('No se pudo verificar la confirmación.', 'VERSION');
          const snap = this.snapshots[entry.payload.deporte];
          if (snap) snap.versiones[keyFor(entry.payload)] = result.revision;
          this.queue.splice(index,1); this.persist(); this.retryFailures=0;this.nextRetryAt=0;this.status(result.sheetsStatus==='pending'?(this.transport==='supabase'?'Guardado en la base. Copia a Sheets pendiente.':'Guardado en Sheets privado. Vistas de actividad pendientes de actualización.'):'Guardado y confirmado.');
        } catch (e) {
          if (e.code && !['RED', 'SERVIDOR'].includes(e.code)) {
            entry.error = e.message; entry.code = e.code; this.persist(); this.status(e.message); blockedAreas.add(entry.payload.deporte);continue;
          }
          this.retryFailures++;
          this.nextRetryAt=this.now()+Math.min(300000,30000*Math.pow(2,Math.min(this.retryFailures-1,4))+Math.floor(this.random()*5000));
          this.status('Sin confirmar. Se reintentará automáticamente; no borres los datos del navegador.'); return;
        }
      }
    }
    async retry({automatic=false}={}) {
      if(automatic&&this.now()<this.nextRetryAt)return false;
      await this.lock(async () => {
        this.queue = readQueue(this.storage, this.storageKey);
        if (this.session.expiresAt <= Date.now()) return;
        const expiredEntries = this.queue.filter(entry => entry.code === 'SESION');
        if (!expiredEntries.length) return;
        expiredEntries.forEach(entry => {
          delete entry.error;
          delete entry.code;
        });
        this.persist();
      });
      return this.flush();
    }
    async reviewAndRetry(requestId) {
      await this.lock(async () => {
      this.queue = readQueue(this.storage, this.storageKey);
      const byId = requestId ? this.queue.findIndex(x => x.payload?.requestId === requestId) : -1;
      const idx = byId >= 0 ? byId : this.queue.findIndex(x => x.error);
      const targetIdx = idx >= 0 ? idx : 0;
      const entry = this.queue[targetIdx]; if (!entry) return;
      if(['apps-script','supabase'].includes(this.transport)){
        const receipt=await this.request({tipo:'RESULTADO',deporte:entry.payload.deporte,requestId:entry.payload.requestId});
        if(receipt.committed){const snap=this.snapshots[entry.payload.deporte];if(snap&&receipt.result?.revision)snap.versiones[keyFor(entry.payload)]=receipt.result.revision;this.queue.splice(targetIdx,1);this.persist();this.status('La carga ya estaba confirmada en Google.');return;}
      }
      const snapshot = await this.read(entry.payload.deporte);
      if (entry.payload.temporada !== snapshot.temporada) throw new ApiError('La carga pertenece a una temporada anterior. Descartala después de copiar los datos que necesites.', 'CONFLICTO');
      // Si el grupo cambió de nombre o de plantel, la carga se adapta al grupo vigente. El nombre
      // con que se tomó queda en la carga: el servidor lo guarda como «nombre al registrar».
      const actual=['ASISTENCIA','EVALUACION','RECONOCIMIENTO'].includes(entry.payload.tipo)?grupoActual(snapshot,entry.payload):null;
      if(actual&&entry.payload.tipo==='ASISTENCIA')adaptarAsistencia(entry.payload,actual.filas);
      if(actual&&actual.filas[0].grupoId)entry.payload.grupoId=actual.filas[0].grupoId;
      const ref=actual?{...entry.payload,categoria:actual.categoria,equipo:actual.equipo}:entry.payload;
      if(['apps-script','supabase'].includes(this.transport)){entry.payload.roster=actual?actual.filas.map(p=>[p.id,p.jugador]):rosterFor(snapshot,entry.payload);entry.payload.rosterRevision=snapshot.versiones[keyFor({tipo:'PADRON',categoria:ref.categoria,equipo:ref.equipo})]||0;}
      entry.payload.revision = snapshot.versiones[keyFor(ref)] || 0;
      entry.payload.requestId = this.id(); entry.usuarioVersion = this.session.versionUsuario;
      delete entry.error; delete entry.code;
      // Mantener la secuencia de las siguientes operaciones sobre el mismo recurso.
      let rev = entry.payload.revision;
      this.queue.forEach(x => { if (x.payload.deporte === entry.payload.deporte && keyFor(x.payload) === keyFor(entry.payload)) x.payload.revision = rev++; });
      this.persist();
      });
      return this.flush();
    }
    async discardFirst(requestId) {
      await this.lock(async () => {
      this.queue = readQueue(this.storage, this.storageKey);
      const byId = requestId ? this.queue.findIndex(x => x.payload?.requestId === requestId) : -1;
      const idx = byId >= 0 ? byId : this.queue.findIndex(x => x.error);
      const targetIdx = idx >= 0 ? idx : 0;
      const [discarded] = this.queue.splice(targetIdx, 1);
      if (discarded) this.queue.slice(targetIdx).forEach(x => { if (x.payload.deporte === discarded.payload.deporte && keyFor(x.payload) === keyFor(discarded.payload)) x.payload.revision--; });
      this.persist(); this.status('Carga descartada por el usuario.');
      });
    }
    stop() { this.stopped = true; this.snapshots = {}; }
  }
  return { Client, ApiError, keyFor, splitAverage };
});
