(function(){
  'use strict';
  const $=id=>document.getElementById(id),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const demo=new URLSearchParams(location.search).get('demo')==='1';
  const labels={verDni:'Ver y modificar DNI',verLegajo:'Consultar y registrar bitácora privada',administrarPadron:'Administrar padrón y variables',editarDua:'Editar apoyos DUA',exportar:'Exportar reportes',archivar:'Archivar temporadas',publicarComunidad:'Publicar avisos en Comunidad'};
  let users=[],catalog={},editing=null,cursor=null,history=[],listRequest=0;
  const defaultCaps=role=>Object.fromEntries(Object.keys(labels).map(k=>[k,['Coordinación','Dirección UGI'].includes(role)||(role==='Analista'&&['verDni','verLegajo','editarDua','exportar'].includes(k))]));
  const lockedCaps=role=>role==='Consulta'?Object.keys(labels):role==='Analista'?['administrarPadron','archivar']:[];
  const canPublishComunidad=u=>accessState(u)==='activo'&&(u.rol==='Dirección UGI'||(u.capabilities?.publicarComunidad??u.rol==='Coordinación'));
  const noticeLabels={pending:'Correo en cola',sending:'Enviando correo',sent:'Correo enviado',review:'Correo pendiente de revisión'};
  function accessBadges(user){
    const badges=[user.awaitingLogin?'Pendiente de primer ingreso':'',noticeLabels[user.noticeStatus]].filter(Boolean);
    return badges.map(label=>' <span class="badge">'+esc(label)+'</span>').join('');
  }
  const archivedView=()=>$('filter').value==='archivado';
  const accessState=user=>user.archivedAt?'archivado':user.status==='activo'&&Date.parse(user.expiresAt)<=Date.now()?'vencido':user.status;
  const canArchive=user=>user.rol!=='Dirección UGI'&&['pendiente','suspendido','vencido'].includes(accessState(user));
  function accessActions(user){
    const uid=esc(user.uid);
    if(user.archivedAt)return `<button type="button" data-archive="${uid}">Restaurar</button>`;
    if(user.rol==='Dirección UGI')return '';
    const archive=canArchive(user)?`<button type="button" data-archive="${uid}">Archivar acceso</button>`:'';
    return `<div class="row"><button type="button" data-edit="${uid}">Revisar acceso</button>${archive}</div>`;
  }
  function render(){
    const q=$('search').value.trim().toLowerCase(),status=$('filter').value;
    const filtered=users.filter(u=>{
      const state=accessState(u);
      return (!q||(u.nombre+' '+u.email).toLowerCase().includes(q))&&(status?status===state:state!=='archivado');
    });
    $('users').innerHTML=filtered.length?filtered.map(u=>`<article class="person"><div><strong>${esc(u.nombre)}</strong><span class="muted">${esc(u.email)}</span><p class="muted">${esc(u.rol)} · ${u.areas.length} actividad(es) · ${u.rol==='Profe'?'Equipos asignados en Deportes':'Acceso por actividad'}</p><span class="badge">${esc(accessState(u))}</span>${accessBadges(u)}${canPublishComunidad(u)?' <span class="badge">Publica en Comunidad</span>':''}</div>${accessActions(u)}</article>`).join(''):'<p>No hay usuarios para este filtro.</p>';
    $('more').classList.toggle('hidden',!cursor);
  }
  function capsRender(values,role=$('role').value){const locked=new Set(lockedCaps(role));const note=role==='Consulta'?'<p class="muted">El rol Consulta es solo lectura: no habilita legajos, DUA ni acciones.</p>':role==='Analista'?'<p class="muted">Analista no administra padrón, variables técnicas ni archivo de temporadas.</p>':'';$('caps').innerHTML=Object.entries(labels).map(([key,label])=>`<label class="check"><input type="checkbox" data-cap="${key}" ${!locked.has(key)&&values[key]?'checked':''} ${locked.has(key)?'disabled':''}>${label}</label>`).join('')+note;}
  function openEditor(user=null){
    editing=user;
    const isNew=!user,role=user?.rol||'Profe';
    $('editor-name').textContent=user?.nombre||'Agregar acceso';
    $('editor-email').textContent=user?.email||'';
    $('editor-email').classList.toggle('hidden',isNew||user.nombre===user.email);
    $('new-email-field').classList.toggle('hidden',!isNew);
    $('new-email').value='';
    $('new-email').required=isNew;
    $('new-email').disabled=!isNew;
    $('state-field').classList.toggle('hidden',isNew);
    $('save').textContent=isNew?'Habilitar acceso y enviar correo':'Guardar permisos';
    $('role').innerHTML=catalog.roles.filter(r=>r!=='Dirección UGI').map(r=>`<option>${esc(r)}</option>`).join('');
    $('role').value=role;
    $('state').value=user?.status||'activo';
    $('expires').value=user?.expiresAt?Muni360Time.toInput(user.expiresAt):'';
    capsRender({...defaultCaps(role),...user?.capabilities},role);
    $('areas').innerHTML=catalog.areas.map(a=>`<label class="check"><input type="checkbox" data-area="${esc(a)}" ${user?.areas.includes(a)?'checked':''}>${esc(a)}</label>`).join('');
    $('form-error').classList.add('hidden');
    $('editor').showModal();
    if(isNew)$('new-email').focus();
  }
  function renderHistory(){$('history').innerHTML=history.length?history.map(e=>`<details><summary>${esc(Muni360Time.format(e.fecha))} · ${esc(e.autor)} · ${esc(e.target)}${e.motivo?' · '+esc(e.motivo):''}</summary><pre>${esc(Muni360Time.displayJson({antes:e.antes,despues:e.despues}))}</pre></details>`).join(''):'<p class="muted">Aún no hay cambios de permisos registrados.</p>';}
  async function load(append=false){
    const request=++listRequest;
    try{
      const result=await MuniGoogle.call('/api/users/list',{cursor:append?cursor:null,archived:archivedView()});
      if(request!==listRequest)return;
      let allUsers=result.users||[],next=result.nextCursor,pages=1;
      while(!append&&next&&pages<5){
        const more=await MuniGoogle.call('/api/users/list',{cursor:next,archived:archivedView()});
        if(request!==listRequest)return;
        allUsers=allUsers.concat(more.users||[]);
        next=more.nextCursor;
        pages++;
      }
      users=append?[...new Map(users.concat(allUsers).map(u=>[u.uid,u])).values()]:allUsers;
      cursor=next;render();
      const report=await MuniGoogle.call('/api/users/history');
      if(request!==listRequest)return;
      history=report.events;renderHistory();
      $('status').textContent='Administración habilitada. Cada modificación queda registrada.';
    }catch(error){if(request===listRequest)$('status').textContent=error.message;}
  }
  async function changeArchive(user,button){
    const archived=!user.archivedAt;
    const message=archived
      ? '¿Archivar el acceso de '+user.email+'? Se moverá a Archivados y quedará suspendido.'
      : '¿Restaurar el acceso de '+user.email+'? Volverá al listado como suspendido.';
    if(!window.confirm(message))return;
    button.disabled=true;
    try{
      if(demo){
        const before={...user};
        if(archived)user.archivedAt=new Date().toISOString();
        else delete user.archivedAt;
        user.status='suspendido';user.revision+=1;
        if(user.noticeStatus==='pending')delete user.noticeStatus;
        history.unshift({fecha:new Date().toISOString(),autor:'Dirección · Demostración',target:user.email,antes:before,despues:{...user},motivo:archived?'Acceso archivado':'Acceso restaurado como suspendido'});
        renderHistory();render();
      }else{
        await MuniGoogle.call('/api/users/archive',{uid:user.uid,revision:user.revision,archived});
        users=users.filter(entry=>entry.uid!==user.uid);render();
        await load();
      }
      $('status').textContent=archived?'Acceso archivado. Lo podés recuperar desde Archivados.':'Acceso restaurado como suspendido.';
    }catch(error){$('status').textContent=error.message;}
    finally{button.disabled=false;}
  }
  $('users').addEventListener('click',e=>{
    const button=e.target.closest('[data-edit], [data-archive]');
    if(!button)return;
    const user=users.find(u=>u.uid===(button.dataset.edit??button.dataset.archive));
    if(!user)return;
    if(button.dataset.edit)openEditor(user);
    else changeArchive(user,button);
  });
  $('add-user').onclick=()=>openEditor();
  $('search').oninput=render;
  let showingArchive=false;
  $('filter').onchange=()=>{
    const showing=archivedView();
    if(!demo&&showing!==showingArchive){
      users=[];cursor=null;render();load();
    }else render();
    showingArchive=showing;
  };
  $('cancel').onclick=()=>$('editor').close();
  $('role').onchange=()=>capsRender(defaultCaps($('role').value),$('role').value);
  $('reload').onclick=()=>demo?render():load();$('more').onclick=()=>load(true);$('google').onclick=()=>MuniGoogle.login().catch(e=>$('status').textContent=e.message);
  $('editor').addEventListener('cancel',e=>{if($('save').disabled)e.preventDefault();});
  $('access-form').onsubmit=async e=>{
    e.preventDefault();const expires=$('expires').value;let expiresAt;
    try{expiresAt=expires?Muni360Time.fromInput(expires):null;}catch(error){$('form-error').textContent=error.message;$('form-error').classList.remove('hidden');return;}
    const roleSel=$('role').value,locked=new Set(lockedCaps(roleSel));
    const value={...(editing?{uid:editing.uid,revision:editing.revision}:{email:$('new-email').value.trim().toLowerCase()}),rol:roleSel,status:$('state').value,expiresAt,areas:[...document.querySelectorAll('[data-area]:checked')].map(x=>x.dataset.area),capabilities:Object.fromEntries([...document.querySelectorAll('[data-cap]')].map(x=>[x.dataset.cap,locked.has(x.dataset.cap)?false:x.checked]))};
    $('save').disabled=true;$('cancel').disabled=true;
    try{
      if(value.rol==='Reemplazante'&&!expiresAt)throw Error('Definí el vencimiento del reemplazo.');if(value.status==='activo'&&value.rol!=='Dirección UGI'&&!value.areas.length)throw Error('Elegí al menos una actividad.');
      if(!editing){
        if(demo){
          const existing=users.find(u=>u.email===value.email);
          if(existing&&existing.status!=='pendiente')throw Error('El correo ya está en Usuarios y permisos. Usá Revisar acceso.');
          const before=existing?{...existing}:null;
          const user=existing||{uid:'demo-invite-'+value.email,nombre:value.email,awaitingLogin:true,revision:0};
          Object.assign(user,value,{noticeStatus:'pending'});
          if(!existing)users.unshift(user);
          history.unshift({fecha:new Date().toISOString(),autor:'Dirección · Demostración',target:value.email,antes:before,despues:{...user}});
          renderHistory();render();
          $('status').textContent='Acceso habilitado en la demostración. Correo simulado.';
        }else{
          const result=await MuniGoogle.call('/api/users/add',value);
          $('search').value=value.email;
          $('filter').value='';showingArchive=false;
          await load();
          if(!users.some(u=>u.uid===result.user.uid||u.email.toLowerCase()===value.email)){
            users.unshift({...result.user,noticeStatus:'pending'});render();
          }
          $('status').textContent='Acceso habilitado. El aviso por correo quedó en cola.';
        }
      }
      else if(demo){const before={rol:editing.rol,status:editing.status,areas:editing.areas,capabilities:editing.capabilities};Object.assign(editing,value,{revision:editing.revision+1});history.unshift({fecha:new Date().toISOString(),autor:'Dirección · Demostración',target:editing.email,antes:before,despues:value});renderHistory();render();$('status').textContent='Cambio de demostración. No se guardó en Google.';}
      else{const result=await MuniGoogle.call('/api/users/update',value);await load();if(result.authorizationUpdated)$('status').textContent='Permisos guardados. La autorización nueva rige en cada solicitud.';else if(!result.revoked)$('status').textContent='Permisos guardados; no se pudo completar la revocación adicional de tokens. El servidor ya aplica los permisos nuevos.';}
      $('editor').close();
    }catch(err){$('form-error').textContent=err.message;$('form-error').classList.remove('hidden');}finally{$('save').disabled=false;$('cancel').disabled=false;}
  };
  function renderReset(){$('reset-area').innerHTML='<option value="">Todas las actividades</option>'+(catalog.areas||[]).map(a=>`<option>${esc(a)}</option>`).join('');}
  function mostrarEstadoReset(r){
    const out=$('reset-result');out.classList.remove('hidden');
    $('reset-go').disabled=!r.enabled||!r.backupReady||r.status==='pending';
    $('reset-cancel').classList.toggle('hidden',r.status!=='pending'||r.cancelRequested);
    if(r.status==='pending'&&r.cancelRequested){out.textContent='Cancelación solicitada. Las actividades siguen bloqueadas hasta que Apps Script confirme que terminó cualquier vaciado en curso. '+(r.clearing?'Vaciado sin confirmar: '+r.clearing+'. ':'')+(r.errorAt?'Revisar el vaciado y el respaldo; no editar las planillas. ':'')+'Consultá el estado nuevamente.';return;}
    if(!r.enabled){out.textContent='Borrado de pruebas deshabilitado.';return;}
    if(r.status==='pending'){out.textContent='Borrado en curso · respaldo de base '+(r.backup?'verificado':'pendiente')+' · '+r.cleared+'/'+r.total+' planillas de entrada verificadas. '+(r.errorAt?'Se detectó un error; revisar respaldo o planillas. ':'')+'No edites las planillas hasta finalizar.';return;}
    if(r.status==='cancelled'){out.textContent='Borrado cancelado: '+r.alcance+'. No se borró nada de la base. '+(r.cleared?r.cleared+'/'+r.total+' planillas de entrada ya estaban vaciadas; su respaldo quedó en la carpeta privada de Drive.':'Las planillas de entrada no se tocaron.')+' Las actividades ya se pueden editar.';return;}
    if(r.status==='complete'){out.textContent='Borrado finalizado: '+r.alcance+' · '+(r.conteos?.personas??0)+' identidades eliminadas · '+r.cleared+'/'+r.total+' entradas de Sheets vaciadas. '+(r.projectionPending?r.projectionPending+' proyecciones de resultados pendientes.':'Proyecciones de resultados actualizadas.');return;}
    out.textContent=r.backupReady?'No hay borrados pendientes. Respaldo privado verificado.':'El puente todavía no verificó la carpeta exclusiva de respaldo. Consultá nuevamente después de la próxima sincronización.';
  }
  async function consultarReset(){
    if(demo)return;
    try{mostrarEstadoReset(await MuniGoogle.call('/api/admin/reset-status'));}
    catch(e){$('reset-go').disabled=true;$('reset-result').classList.remove('hidden');$('reset-result').textContent=e.message;}
  }
  $('reset-check').onclick=consultarReset;
  $('reset-cancel').onclick=async()=>{
    const out=$('reset-result');out.classList.remove('hidden');
    if(demo){out.textContent='Demostración: no se cancela nada.';return;}
    if(!confirm('Se solicita cancelar el borrado pendiente. Si la base aún no fue borrada, quedará intacta. Las actividades solo se habilitan cuando Apps Script confirme que terminó cualquier vaciado en curso. Las planillas que el puente ya vació quedan vacías (el respaldo está en tu carpeta privada de Drive). ¿Confirmás?'))return;
    $('reset-cancel').disabled=true;out.textContent='Cancelando borrado…';
    try{mostrarEstadoReset(await MuniGoogle.call('/api/admin/reset-cancelar'));}
    catch(err){out.textContent=err.message;await consultarReset();}
    finally{$('reset-cancel').disabled=false;}
  };
  $('reset-form').onsubmit=async e=>{
    e.preventDefault();const out=$('reset-result'),area=$('reset-area').value,frase=$('reset-confirm').value.trim();
    out.classList.remove('hidden');
    if(demo){out.textContent='Demostración: no se borra nada.';return;}
    if(frase!=='BORRAR TODO'){out.textContent='Escribí BORRAR TODO, en mayúsculas, para confirmar.';return;}
    if(!confirm(`Se van a borrar todos los datos de personas de ${area||'TODAS las actividades'}. No se puede deshacer. ¿Confirmás?`))return;
    $('reset-go').disabled=true;out.textContent='Solicitando borrado seguro…';
    try{const r=await MuniGoogle.call('/api/admin/reset-pruebas',{confirmacion:frase,...(area?{deporte:area}:{})});
      mostrarEstadoReset(r);$('reset-confirm').value='';}
    catch(err){out.textContent=err.message;await consultarReset();}
  };
  if(demo){$('back-portal').href='../?demo=1';catalog={roles:['Profe','Coordinación','Dirección UGI','Analista','Consulta','Reemplazante'],areas:['Hockey sobre Patines Caballeros','Hockey sobre Patines Damas','Colonia','COYFD','Básquet Caballeros']};users=[{uid:'demo-pending',nombre:'Profe de ejemplo',email:'profe@example.invalid',rol:'Profe',status:'pendiente',areas:[],revision:0},{uid:'demo-active',nombre:'Coordinación de ejemplo',email:'coordinacion@example.invalid',rol:'Coordinación',status:'activo',areas:catalog.areas.slice(0,2),revision:0}];$('login').classList.add('hidden');$('panel').classList.remove('hidden');$('status').textContent='DEMOSTRACIÓN · Usuarios ficticios · Ningún cambio se envía a Google.';render();renderHistory();renderReset();}
  else {
   let authSeq=0;
   MuniGoogle.observe(async(user,error)=>{
    const seq=++authSeq;listRequest++;$('panel').classList.add('hidden');$('login').classList.remove('hidden');users=[];$('users').textContent='';$('history').textContent='';
    if(error){$('status').textContent=error.message;return;}
    if(!user){$('status').textContent='Ingresá con Google para verificar permisos.';return;}
    try{
     const me=await MuniGoogle.call('/api/me');if(seq!==authSeq)return;
     if(!me.profile.canManageUsers||me.profile.status!=='activo')throw Error('Esta cuenta no puede administrar permisos.');
     catalog=me.catalog;if(Array.isArray(catalog.capabilities)&&!catalog.capabilities.includes('publicarComunidad'))catalog.capabilities=[...catalog.capabilities,'publicarComunidad'];
     $('login').classList.add('hidden');$('panel').classList.remove('hidden');renderReset();await load();if(seq!==authSeq)return;await consultarReset();
    }catch(e){if(seq===authSeq)$('status').textContent=e.message;}
   });
  }
})();
