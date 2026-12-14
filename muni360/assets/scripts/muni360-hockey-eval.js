(function () {
 'use strict';
 const sport = 'Hockey sobre Césped Damas';
 const route = '/api/hockey-eval/';
 const esc = value => String(value ?? '').replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
 const date = iso => iso.split('-').reverse().join('/');
 const jornadaLabel = jornada => (jornada.rival ? 'Partido vs. ' + jornada.rival : 'Entrenamiento') + ' · ' + date(jornada.fecha);
 const option = (value, label) => '<option value="' + esc(value) + '">' + esc(label) + '</option>';
 const levels = [[1,'1 · Muy bajo'],[2,'2 · Bajo'],[3,'3 · Intermedio'],[4,'4 · Alto'],[5,'5 · Muy alto'],['na','No tuve oportunidad de evaluarlo']];
 const reflection = '¿Qué quiero mejorar para el próximo partido o entrenamiento y qué acción concreta puedo probar?';

 function questionList(questions, required) {
  return questions.map(q => '<label class="q q-title">' + esc(q.label) +
   '<select name="' + esc(q.id) + '"' + (required ? ' required' : '') + '>' +
   option('', 'Elegí una opción') + levels.map(level => option(...level)).join('') + '</select></label>').join('');
 }

 async function publicForm(root, code) {
  const api = async (action, data) => {
   const response = await fetch(window.MUNI_CONFIG.apiBaseUrl, {
    method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer',
    headers: { 'Content-Type': 'text/plain;charset=UTF-8' }, signal: AbortSignal.timeout(20000),
    body: JSON.stringify({ ...data, code, path: route + action }),
   });
   const result = await response.json();
   if (!response.ok || !result.ok) throw new Error(result.error || 'No se pudo completar la operación.');
   return result;
  };
  root.innerHTML = '<h1>Autoevaluación</h1><p>Cargando jornadas…</p>';
  try {
   const data = await api('open');
   const { template } = data;
   const category = [data.categoria, data.equipo === 'General' ? '' : data.equipo].filter(Boolean).join(' · ');
   root.innerHTML = '<p class="meta">' + esc(sport) + '</p><h1>Autoevaluación</h1>' +
    '<p class="desc">Tu técnico y Coordinación usarán tus respuestas para preparar las próximas jornadas.</p>';
   if (!data.jornadas.length) {
    root.insertAdjacentHTML('beforeend', '<p>Todavía no hay jornadas abiertas para responder.</p>');
    return;
   }
   root.insertAdjacentHTML('beforeend',
    '<form><label class="q q-title">Categoría<select name="categoria" required>' +
    option('', 'Elegí tu categoría') + option(data.categoria, category) + '</select></label>' +
    '<label class="q q-title">Nombre y apellido<input name="nombre" autocomplete="name" required maxlength="120"></label>' +
    '<label class="q q-title">Partido o entrenamiento · Fecha<select name="jornada" required>' +
    option('', 'Elegí la jornada') + data.jornadas.map(item => option(item.id,jornadaLabel(item))).join('') + '</select></label>' +
    '<label class="q q-title">Posición<select name="posicion" required>' + option('', 'Elegí tu posición') +
    Object.entries(template.positions).map(([id, label]) => option(id,label)).join('') + '</select></label>' +
    '<fieldset class="q" disabled hidden data-questions><h2>Registro individual</h2><div data-position></div>' +
    '<h3>Preparación física y mental</h3>' + questionList(template.sections.individual, true) +
    '<h2>Registro colectivo</h2><p class="desc">Contanos cómo viste al equipo. Este bloque es opcional.</p>' +
    questionList(template.sections.equipo, false) +
    '<label class="q q-title">' + esc(reflection) + '<textarea name="reflexion" maxlength="500"></textarea></label>' +
    '<button class="submit" type="submit">Enviar autoevaluación</button><p class="status" role="status"></p></fieldset></form>');
   const form = root.querySelector('form');
   const position = form.elements.posicion;
   const questionPanel = form.querySelector('[data-questions]');
   const requestId = crypto.randomUUID();
   position.onchange = () => {
    form.querySelector('[data-position]').innerHTML = position.value ?
     questionList(template.sections[position.value], true) : '';
    questionPanel.hidden = !position.value;
    questionPanel.disabled = !position.value;
   };
   form.onsubmit = async event => {
    event.preventDefault();
    const status = form.querySelector('[role="status"]');
    const send = form.querySelector('button[type="submit"]');
    const values = new FormData(form);
    const posicion = values.get('posicion');
    const valoraciones = {};
    for (const q of [...template.sections[posicion], ...template.sections.individual, ...template.sections.equipo]) {
     const value = values.get(q.id);
     if (value) valoraciones[q.id] = value === 'na' ? value : Number(value);
    }
    send.disabled = true;
    status.textContent = 'Enviando…';
    try {
     await api('submit', { nombre: values.get('nombre'), jornada: values.get('jornada'), posicion, valoraciones,
      reflexion: values.get('reflexion'), requestId });
     root.innerHTML = '<h1>Autoevaluación registrada</h1><p>Gracias por responder.</p>';
    } catch (error) {
     status.textContent = error.message;
     send.disabled = false;
    }
   };
  } catch (error) {
   root.innerHTML = '<h1>Autoevaluación no disponible</h1><p role="status">' + esc(error.message) + '</p>';
  }
 }

 function showResponses(target, result) {
  const { respuestas, template } = result;
  const all = Object.values(template.sections).flat();
  const stats = all.map(q => {
   const ratings = respuestas.map(row => row.valoraciones[q.id]).filter(Number.isInteger);
   return ratings.length ? '<li>' + esc(q.label) + ' <strong>' +
    (ratings.reduce((sum,n) => sum+n, 0) / ratings.length).toFixed(1).replace('.',',') + '/5</strong> (' +
    ratings.length + ')</li>' : '';
  }).join('');
  target.innerHTML = '<h4>Respuestas de la jornada (' + respuestas.length + ')</h4>' +
   (stats ? '<details><summary>Promedios por criterio</summary><ul>' + stats + '</ul></details>' : '') +
   respuestas.map(row => '<details><summary>' + esc(row.nombre + ' · ' + template.positions[row.posicion]) +
    '</summary><ul>' + all.filter(q => Object.hasOwn(row.valoraciones,q.id)).map(q =>
     '<li>' + esc(q.label) + ' <strong>' + esc(row.valoraciones[q.id] === 'na' ? 'Sin ocasión' : row.valoraciones[q.id] + '/5') +
     '</strong></li>').join('') + '</ul>' +
    (row.reflexion ? '<p><strong>Reflexión</strong> ' + esc(row.reflexion) + '</p>' : '') + '</details>').join('');
 }

 function staffPanel(card, api) {
  card.innerHTML = '<h3>Autoevaluaciones de Hockey sobre Césped Damas</h3>' +
   '<button type="button" class="btn-sec" data-open>Abrir autoevaluaciones</button>' +
   '<p class="hint" role="status"></p><div data-panel></div>';
  const status = card.querySelector('[role="status"]');
  const panel = card.querySelector('[data-panel]');
  const guarded = (button, action) => async event => {
   event?.preventDefault();
   if (button.disabled) return;
   button.disabled = true;
   status.textContent = '';
   try { await action(); } catch (error) { status.textContent = error.message; }
   finally { button.disabled = false; }
  };
  const call = (action, values) => api(route + action, values);

  async function loadTeam(grupo, content) {
   content.innerHTML = '<p>Cargando jornadas…</p>';
   try {
    const data = await call('list',{grupo});
    const link = data.code ? new URL('/muni360/encuesta/', location.origin) : null;
    if (link) link.searchParams.set('h', data.code);
    content.innerHTML = (link ? '<p><a target="_blank" rel="noopener noreferrer" href="' + esc(link.href) +
     '">Abrir formulario para jugadoras</a> <button type="button" class="btn-sec" data-copy>Copiar enlace</button></p>' :
     '<p class="hint">El enlace se crea al habilitar la primera jornada.</p>') +
     (data.canManage ? '<form data-training><label>Fecha de entrenamiento<input type="date" name="fecha" required></label>' +
      '<button class="btn-sec">Habilitar entrenamiento</button></form>' +
      '<form data-manual><label>Partido vs.<input name="rival" required maxlength="160"></label>' +
      '<label>Fecha del partido<input type="date" name="fecha" required></label>' +
      '<button class="btn-sec">Habilitar partido por fecha</button></form>' +
      (data.partidos.length ? '<form data-match><label>Partido finalizado<select name="partido" required>' +
       option('', 'Elegí el partido') + data.partidos.map(j => option(j.id,jornadaLabel(j))).join('') +
       '</select></label><button class="btn-sec">Habilitar partido</button></form>' : '') : '') +
     '<div>' + data.jornadas.map(j =>
      '<p><button type="button" class="btn-sec" data-jornada="' + esc(j.id) + '">' + esc(jornadaLabel(j)) +
      ' · ' + j.respuestas + ' respuestas</button> ' + (j.abierta ? 'Abierta' : 'Cerrada') +
      (data.canManage ? ' <button type="button" class="btn-sec" data-close="' + esc(j.id) + '" data-open-value="' +
       !j.abierta + '">' + (j.abierta ? 'Cerrar' : 'Reabrir') + '</button>' : '') + '</p>').join('') +
     '</div><div data-responses></div>';
    const copy = content.querySelector('[data-copy]');
    if (copy) copy.onclick = guarded(copy, async () => {
     await navigator.clipboard.writeText(link.href);
     status.textContent = 'Enlace copiado.';
    });
    for (const [selector, field] of [['[data-training]','fecha'],['[data-match]','partido']]) {
     const form = content.querySelector(selector);
     if (form) form.onsubmit = guarded(form.querySelector('button'), async () => {
      await call('create', { grupo, [field]: form.elements[field].value });
      await loadTeam(grupo, content);
     });
    }
    const manual = content.querySelector('[data-manual]');
    if (manual) manual.onsubmit = guarded(manual.querySelector('button'), async () => {
     await call('create', { grupo, fecha:manual.elements.fecha.value, rival:manual.elements.rival.value });
     await loadTeam(grupo, content);
    });
    for (const button of content.querySelectorAll('[data-close]')) {
     button.onclick = guarded(button, async () => {
      await call('status', { grupo, jornada: button.dataset.close, abierta: button.dataset.openValue === 'true' });
      await loadTeam(grupo, content);
     });
    }
    for (const button of content.querySelectorAll('[data-jornada]')) {
     button.onclick = guarded(button, async () => {
      const result = await call('detail', { grupo, jornada: button.dataset.jornada });
      showResponses(content.querySelector('[data-responses]'), result);
     });
    }
   } catch (error) {
    content.innerHTML = '';
    status.textContent = error.message;
   }
  }

  const open = card.querySelector('[data-open]');
  open.onclick = guarded(open, async () => {
   const { grupos } = await call('groups');
   if (!grupos.length) {
    panel.textContent = 'Todavía no hay categorías y equipos habilitados para tu cuenta.';
    return;
   }
   panel.innerHTML = '<label>Categoría y equipo<select>' + option('', 'Elegí un equipo') +
    grupos.map(group => option(group.id,[group.categoria,group.equipo].filter(Boolean).join(' · '))).join('') +
    '</select></label><div data-team></div>';
   const select = panel.querySelector('select');
   select.onchange = () => {
    const current = panel.querySelector('[data-team]');
    const updated = document.createElement('div');
    updated.dataset.team = '';
    current.replaceWith(updated);
    status.textContent = '';
    if (select.value) loadTeam(select.value,updated);
   };
  });
 }

 let panelSession = null;
 window.MuniHockeyEval = {
  mount({ area, session, tab, api }) {
   const card = document.getElementById('card-hockey-eval');
   if (!card) return;
   const allowed = area === sport && session && !session.modoDemo &&
    ['Dirección UGI','Coordinación','Profe'].includes(session.rol);
   card.classList.toggle('hidden', !allowed);
   if (!allowed) {
    card.replaceChildren();
    panelSession = null;
    return;
   }
   const host = document.getElementById(tab === 'encuestas' ? 'tab-encuestas' : 'tab-analisis');
   if (host && card.parentElement !== host) host.prepend(card);
   if (session !== panelSession) {
    panelSession = session;
    staffPanel(card,api);
   }
  },
 };
 const code = new URLSearchParams(location.search).get('h');
 const root = document.getElementById('root');
 if (root && code) publicForm(root,code);
})();
