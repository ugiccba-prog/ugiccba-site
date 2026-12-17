(function () {
 'use strict';
 // Autoevaluación por jornada. Hockey Damas tiene cuestionario propio; el resto de los deportes, el general.
 const defaultSport = 'Hockey sobre Césped Damas';
 const withoutSelfEvaluation = ['Colonia', 'COYFD'];
 const route = '/api/hockey-eval/';
 const esc = value => String(value ?? '').replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
 const date = iso => iso.split('-').reverse().join('/');
 const jornadaLabel = jornada => (jornada.rival ? 'Partido vs. ' + jornada.rival :
  jornada.tipo === 'partido' ? 'Partido' : 'Entrenamiento') + ' · ' + date(jornada.fecha);
 const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date());
 const activityLabel = jornada => jornadaLabel(jornada).split(' · ')[0];
 const dayLabel = iso => {
  const [year, month, day] = iso.split('-');
  const weekday = new Date(iso + 'T12:00:00Z').toLocaleDateString('es-AR', { weekday: 'long', timeZone: 'UTC' });
  return weekday + ' ' + day + '/' + month + (year === today().slice(0,4) ? '' : '/' + year);
 };
 const stateTag = jornada => '<span class="pill hockey-eval-state' + (jornada.abierta ? ' v' : '') + '">' +
  (jornada.abierta ? 'Abierta' : 'Cerrada') + '</span>';
 const countLabel = count => count + (count === 1 ? ' respuesta' : ' respuestas');
 const groupLabel = group => [group.categoria, group.equipo === 'General' ? '' : group.equipo].filter(Boolean).join(' ');
 const option = (value, label) => '<option value="' + esc(value) + '">' + esc(label) + '</option>';
 const levels = [[1,'1 · Muy bajo'],[2,'2 · Bajo'],[3,'3 · Intermedio'],[4,'4 · Alto'],[5,'5 · Muy alto'],['na','No tuve oportunidad de evaluarlo']];
 const reflection = '¿Qué quiero mejorar para el próximo partido o entrenamiento y qué acción concreta puedo probar?';
 // positions llega como lista [{id,label}] para conservar el orden.
 const positionList = template => Array.isArray(template.positions) ? template.positions :
  Object.entries(template.positions || {}).map(([id, label]) => ({ id, label }));
 const positionName = (template, id) => positionList(template).find(item => item.id === id)?.label || '';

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
  // El enlace fijo anterior (?h=damas) no identifica una jornada.
  if (!/^[0-9a-f-]{36}$/i.test(code)) {
   root.innerHTML = '<h1>Autoevaluación</h1><p role="status">Este enlace ya no se usa. ' +
    'Pedile el enlace de la jornada a tu entrenador.</p>';
   return;
  }
  root.innerHTML = '<h1>Autoevaluación</h1><p>Cargando el formulario…</p>';
  try {
   const data = await api('jornada-open');
   const { template, jugadoras: roster } = data;
   const sport = data.activity || defaultSport;
   const positionsHere = positionList(template);
   root.innerHTML = '<p class="meta">' + esc(sport) + '</p><h1>Autoevaluación</h1>' +
    '<p data-jornada-title><strong>' + esc(groupLabel(data) + ' · ' + jornadaLabel(data)) + '</strong></p>' +
    '<p class="desc">Tu técnico y Coordinación usarán tus respuestas para preparar las próximas jornadas.</p>' +
    '<form>' +
    '<label class="q q-title" data-player>Tu nombre<input type="search" data-player-search ' +
    'placeholder="Escribí para buscar" aria-label="Buscar tu nombre" autocomplete="off" maxlength="60">' +
    '<select name="jugadora" required aria-label="Elegí tu nombre"></select>' +
    '<span class="desc" data-player-hint></span></label>' +
    '<p class="q desc" data-remembered hidden><span></span> <button type="button" data-forget>No soy yo</button></p>' +
    '<label class="q q-title" data-free-name hidden>Nombre y apellido<input name="nombre" autocomplete="name" maxlength="120" disabled></label>' +
    (positionsHere.length ? '<label class="q q-title">Posición<select name="posicion" required>' + option('', 'Elegí tu posición') +
     positionsHere.map(item => option(item.id, item.label)).join('') + '</select></label>' : '') +
    '<fieldset class="q"' + (positionsHere.length ? ' disabled hidden' : '') + ' data-questions><h2>Registro individual</h2><div data-position></div>' +
    '<h3>Preparación física y mental</h3>' + questionList(template.sections.individual, true) +
    ((template.sections.equipo || []).length ? '<h2>Registro colectivo</h2><p class="desc">Contanos cómo viste al equipo. Este bloque es opcional.</p>' +
     questionList(template.sections.equipo, false) : '') +
    '<label class="q q-title">' + esc(template.reflexion || reflection) + '<textarea name="reflexion" maxlength="500"></textarea></label>' +
    '<button class="submit" type="submit">Enviar autoevaluación</button><p class="status" role="status"></p></fieldset></form>';
   const form = root.querySelector('form');
   const position = form.elements.posicion;
   const questionPanel = form.querySelector('[data-questions]');
   const requestId = crypto.randomUUID();
   const notListed = 'fuera';
   const playerSelect = form.elements.jugadora;
   const playerSearch = form.querySelector('[data-player-search]');
   const playerHint = form.querySelector('[data-player-hint]');
   const freeName = form.querySelector('[data-free-name]');
   const renderPlayers = () => {
    const query = playerSearch.value.trim().toLocaleLowerCase('es')
     .normalize('NFD').replace(/[̀-ͯ]/g, '');
    const plain = text => text.toLocaleLowerCase('es').normalize('NFD').replace(/[̀-ͯ]/g, '');
    const current = playerSelect.value;
    const visible = roster.filter(player => !query || plain(player.nombre).includes(query));
    playerSelect.innerHTML = option('', visible.length ? 'Elegí tu nombre' : 'No hay coincidencias') +
     visible.map(player => option(player.id, player.nombre)).join('') + option(notListed, 'No encuentro mi nombre');
    if ([...playerSelect.options].some(item => item.value === current)) playerSelect.value = current;
   };
   const toggleFreeName = () => {
    const free = playerSelect.value === notListed;
    freeName.hidden = !free;
    form.elements.nombre.disabled = !free;
    form.elements.nombre.required = free;
   };
   playerHint.textContent = roster.length ? 'Si no aparecés, elegí «No encuentro mi nombre».' :
    'La lista de este equipo todavía no está cargada. Elegí «No encuentro mi nombre».';
   renderPlayers();
   // Al filtrar puede desaparecer la opción elegida: el campo de nombre tiene que acompañar.
   playerSearch.oninput = () => {
    renderPlayers();
    toggleFreeName();
    if (!playerSelect.value) form.querySelector('[data-remembered]').hidden = true;
   };
   // El dispositivo recuerda solo el id opaco y la etiqueta visible, por categoría y tira.
   // Hockey Damas conserva la clave anterior para no olvidar los nombres ya recordados.
   const memoryKey = 'muni360-hockey-jugadora:' + (sport === defaultSport ? '' : sport + ':') + groupLabel(data);
   const remember = player => {
    try {
     if (player) localStorage.setItem(memoryKey, JSON.stringify({ id: player.id, nombre: player.nombre }));
     else localStorage.removeItem(memoryKey);
    } catch (_) { /* Sin almacenamiento disponible se elige el nombre cada vez. */ }
   };
   const remembered = form.querySelector('[data-remembered]');
   let saved = null;
   try { saved = JSON.parse(localStorage.getItem(memoryKey)); } catch (_) { /* Recuerdo ilegible: se ignora. */ }
   const known = roster.find(player => player.id === saved?.id);
   if (known) {
    playerSelect.value = known.id;
    remembered.querySelector('span').textContent = 'Recordamos tu nombre: ' + known.nombre;
    remembered.hidden = false;
   }
   form.querySelector('[data-forget]').onclick = () => {
    remember(null);
    remembered.hidden = true;
    playerSearch.value = '';
    renderPlayers();
    playerSelect.value = '';
    toggleFreeName();
    playerSelect.focus();
   };
   playerSelect.onchange = () => {
    remembered.hidden = true;
    toggleFreeName();
   };
   if (position) position.onchange = () => {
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
    const posicion = values.get('posicion') || null;
    const valoraciones = {};
    for (const q of [...(posicion ? template.sections[posicion] : []), ...template.sections.individual, ...(template.sections.equipo || [])]) {
     const value = values.get(q.id);
     if (value) valoraciones[q.id] = value === 'na' ? value : Number(value);
    }
    send.disabled = true;
    status.textContent = 'Enviando…';
    try {
     const free = values.get('jugadora') === notListed;
     const result = await api('jornada-submit', {
      ...(free ? { fueraPadron: true, nombre: values.get('nombre') } : { jugadora: values.get('jugadora') }),
      ...(posicion ? { posicion } : {}), valoraciones,
      reflexion: values.get('reflexion'), requestId });
     remember(free ? null : roster.find(player => player.id === values.get('jugadora')));
     root.innerHTML = '<h1>Autoevaluación registrada</h1><p>' + (result.reemplazo ?
      'Actualizamos tu autoevaluación de esa jornada. Queda la última que enviaste.' : 'Gracias por responder.') + '</p>';
    } catch (error) {
     status.textContent = error.message;
     send.disabled = false;
    }
   };
  } catch (error) {
   root.innerHTML = '<h1>Autoevaluación no disponible</h1><p role="status">' + esc(error.message) + '</p>';
  }
 }

 const when = iso => new Date(iso).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires',
  day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
 function marks(row) {
  const tags = [];
  if (row.baja) tags.push('Revisar: valoración personal de 1 o 2');
  if (row.bajaTecnica) tags.push('Técnica o equipo con 1 o 2');
  if (row.descenso) tags.push('Revisar: bajó al menos un punto');
  if (row.anulada) tags.push('Anulada');
  if (row.origen === 'fuera_padron') tags.push('Fuera de padrón');
  if (row.origen === 'anterior') tags.push('Anterior al padrón');
  if (row.reemplazada) tags.push('Reemplazada');
  if (row.restauraciones?.length && !row.reemplazada) tags.push('Restaurada');
  return tags.length ? ' · ' + tags.join(' · ') : '';
 }

 function showResponses(target, result, onManage) {
  const { template, puedeAnular } = result;
  const respuestas = result.respuestas.filter(row => !row.anulada && !row.reemplazada);
  const reemplazadas = result.respuestas.filter(row => row.reemplazada)
   .sort((a,b) => a.nombre.localeCompare(b.nombre,'es') || b.enviada.localeCompare(a.enviada));
  const anuladas = result.respuestas.filter(row => row.anulada);
  const all = Object.values(template.sections).flat();
  const detailRow = row => '<details><summary>' + esc([row.nombre, positionName(template, row.posicion)].filter(Boolean).join(' · ') + marks(row)) +
   '</summary><ul>' + all.filter(q => Object.hasOwn(row.valoraciones,q.id)).map(q =>
    '<li>' + esc(q.label) + ' <strong>' + esc(row.valoraciones[q.id] === 'na' ? 'Sin ocasión' : row.valoraciones[q.id] + '/5') +
    '</strong></li>').join('') + '</ul>' +
   (row.reflexion ? '<p><strong>Reflexión</strong> ' + esc(row.reflexion) + '</p>' : '') +
   '<p class="hint">Enviada ' + esc(when(row.enviada)) +
   (row.reemplazada ? '. Reemplazada ' + esc(when(row.reemplazadaAt)) : '') + '</p>' +
   (row.restauraciones || []).map(item => '<p class="hint">Restaurada por ' + esc(item.por) + ' el ' + esc(when(item.cuando)) +
    '. Motivo: ' + esc(item.motivo) + '</p>').join('') +
   (row.anulada ? '<p class="hint">Anulada por ' + esc(row.anuladaPor) + ' el ' + esc(when(row.anuladaAt)) +
    '. Motivo: ' + esc(row.anuladaMotivo) + '</p>' :
    puedeAnular && row.id ? '<form data-manage="' + (row.reemplazada ? 'restore' : 'annul') + '" data-id="' + esc(row.id) +
     '"><label>' + (row.reemplazada ? 'Motivo para restaurarla' : 'Motivo de la anulación') +
     '<input name="motivo" required minlength="3" maxlength="300"></label><button type="submit" class="btn-sec">' +
     (row.reemplazada ? 'Dejar vigente este envío' : 'Anular envío') + '</button></form>' : '') + '</details>';
  const stats = all.map(q => {
   const ratings = respuestas.map(row => row.valoraciones[q.id]).filter(Number.isInteger);
   return ratings.length ? '<li>' + esc(q.label) + ' <strong>' +
    (ratings.reduce((sum,n) => sum+n, 0) / ratings.length).toFixed(1).replace('.',',') + '/5</strong> (' +
    ratings.length + ')</li>' : '';
  }).join('');
  target.innerHTML = '<h4>Respuestas de la jornada (' + respuestas.length + ')</h4>' +
   (stats ? '<details><summary>Promedios por criterio</summary><ul>' + stats + '</ul></details>' : '') +
   respuestas.map(detailRow).join('') +
   (reemplazadas.length ? '<h4>Envíos reemplazados (' + reemplazadas.length + ')</h4>' +
    '<p class="hint">No cuentan en los promedios.</p>' + reemplazadas.map(detailRow).join('') : '') +
   (anuladas.length ? '<h4>Anuladas (' + anuladas.length + ')</h4>' + anuladas.map(detailRow).join('') : '');
  target.querySelectorAll('[data-manage]').forEach(form => {
   form.onsubmit = event => {
    event.preventDefault();
    onManage(form.dataset.manage, form.dataset.id, form.elements.motivo.value, form.querySelector('button'));
   };
  });
 }

 // QR versión 5-L en el navegador: el enlace no sale a ningún servicio externo. Admite hasta 106 bytes.
 function qrMatrix(text) {
  const size = 37, dataLength = 108, ecLength = 26;
  const bytes = [...new TextEncoder().encode(text)];
  if (bytes.length > dataLength - 2) return null;
  const data = [0x40 | bytes.length >> 4, (bytes.length & 15) << 4];
  bytes.forEach(byte => {
   data[data.length - 1] |= byte >> 4;
   data.push((byte & 15) << 4);
  });
  for (let pad = 0xec; data.length < dataLength; pad ^= 0xfd) data.push(pad);
  const times = (a, b) => {
   let result = 0;
   for (; b; b >>= 1) {
    if (b & 1) result ^= a;
    a = a << 1 ^ (a & 128 ? 0x11d : 0);
   }
   return result;
  };
  let generator = [1];
  for (let i = 0, root = 1; i < ecLength; i++, root = times(root, 2)) {
   const next = [...generator, 0];
   for (let k = 0; k < generator.length; k++) next[k + 1] ^= times(generator[k], root);
   generator = next;
  }
  const rest = [...data, ...Array(ecLength).fill(0)];
  for (let i = 0; i < dataLength; i++) {
   const factor = rest[i];
   for (let k = 0; k <= ecLength; k++) rest[i + k] ^= times(generator[k], factor);
  }
  const words = [...data, ...rest.slice(dataLength)];
  const cells = Array.from({ length: size }, () => Array(size).fill(null));
  const square = (row, col, reach, dark) => {
   for (let y = -reach; y <= reach; y++) for (let x = -reach; x <= reach; x++) {
    if (cells[row + y] && col + x >= 0 && col + x < size) cells[row + y][col + x] = dark(Math.max(Math.abs(y), Math.abs(x)));
   }
  };
  [[3, 3], [3, size - 4], [size - 4, 3]].forEach(([row, col]) => square(row, col, 4, ring => ring !== 2 && ring !== 4));
  square(30, 30, 2, ring => ring !== 1);
  for (let i = 8; i < size - 8; i++) cells[6][i] = cells[i][6] = i % 2 === 0;
  // Formato fijo: corrección L, máscara 0.
  const format = 0x77c4;
  for (let i = 0; i < 15; i++) {
   const dark = (format >> i & 1) === 1;
   cells[i < 6 ? i : i < 8 ? i + 1 : size - 15 + i][8] = dark;
   cells[8][i < 8 ? size - 1 - i : i < 9 ? 7 : 14 - i] = dark;
  }
  cells[size - 8][8] = true;
  let bit = 0;
  for (let right = size - 1, up = true; right > 0; right -= 2, up = !up) {
   if (right === 6) right--;
   for (let step = 0; step < size; step++) {
    const row = up ? size - 1 - step : step;
    for (let col = right; col > right - 2; col--) {
     if (cells[row][col] !== null) continue;
     const value = (words[bit >> 3] >> 7 - (bit & 7) & 1) === 1;
     cells[row][col] = value !== ((row + col) % 2 === 0);
     bit++;
    }
   }
  }
  return cells;
 }
 function qrSvg(text) {
  const cells = qrMatrix(text);
  if (!cells) return '';
  const side = cells.length + 8;
  return '<svg data-qr role="img" aria-label="Código QR del enlace" width="150" height="150" shape-rendering="crispEdges" viewBox="0 0 ' +
   side + ' ' + side + '"><path fill="#fff" d="M0 0h' + side + 'v' + side + 'H0z"/><path fill="#000" d="' +
   cells.map((line, y) => line.map((dark, x) => dark ? 'M' + (x + 4) + ' ' + (y + 4) + 'h1v1h-1z' : '').join('')).join('') +
   '"/></svg>';
 }
 async function downloadQr(text, title, detail) {
  const cells = qrMatrix(text);
  if (!cells) throw new Error('No se pudo generar el QR.');
  const scale = 16, side = (cells.length + 8) * scale;
  const canvas = document.createElement('canvas');
  canvas.width = side;
  canvas.height = side + 110;
  const draw = canvas.getContext('2d');
  draw.fillStyle = '#fff';
  draw.fillRect(0, 0, canvas.width, canvas.height);
  draw.fillStyle = '#000';
  cells.forEach((line, y) => line.forEach((dark, x) => {
   if (dark) draw.fillRect((x + 4) * scale, (y + 4) * scale, scale, scale);
  }));
  draw.textAlign = 'center';
  draw.font = '700 40px sans-serif';
  draw.fillText(title, side / 2, side, side - 40);
  draw.font = '30px sans-serif';
  draw.fillText(detail, side / 2, side + 50, side - 40);
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('No se pudo generar el QR.');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = ('autoevaluacion ' + title + ' ' + detail).normalize('NFKD').replace(/[^\w]+/g, '-').toLowerCase() + '.png';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
 }

 // Editor del cuestionario. Los cambios valen para las jornadas que se creen después; las anteriores conservan sus preguntas.
 function templateEditor(box, call, setStatus) {
  const sectionTitle = (name, template) => name === 'individual' ? 'Registro individual' : name === 'equipo' ?
   'Registro colectivo (opcional)' : 'Preguntas para ' + (positionName(template, name) || name);
  let editable = false;
  const questionRow = (name, q) => !editable ? '<li data-q><input aria-label="Pregunta" readonly value="' + esc(q.label) + '">' +
   (name === 'individual' && q.personal ? '<span class="hockey-eval-count">Personal</span>' : '') + '</li>' : '<li data-q' + (q.id ? ' data-id="' + esc(q.id) + '"' : '') + '><input aria-label="Pregunta" ' +
   'maxlength="200" required minlength="3" value="' + esc(q.label) + '">' + (name === 'individual' ?
    '<label class="hockey-eval-check"><input type="checkbox" data-personal' + (q.personal ? ' checked' : '') +
    '> Personal</label>' : '') + '<button type="button" class="btn-sec" data-up aria-label="Subir pregunta">↑</button>' +
   '<button type="button" class="btn-sec hockey-eval-danger" data-remove aria-label="Quitar pregunta">Quitar</button></li>';
  async function load() {
   box.innerHTML = '<p>Cargando el cuestionario…</p>';
   const data = await call('template-get');
   const { template, puedeEditar } = data;
   editable = puedeEditar;
   const names = [...positionList(template).map(item => item.id), 'individual', 'equipo']
    .filter(name => Array.isArray(template.sections[name]));
   const scope = data.alcance === 'general' ? 'Este deporte usa el cuestionario general.' +
    (puedeEditar ? ' Si lo guardás para este deporte, pasa a tener su propio cuestionario.' : '') :
    'Este deporte tiene un cuestionario propio.';
   box.innerHTML = '<p class="hint">' + esc(scope) + ' Versión ' + esc(data.version) +
    (data.por ? ', modificada por ' + esc(data.por) : '') + '.</p>' +
    (puedeEditar ? '<p class="hint">Los cambios se usan en las jornadas que se creen desde ahora. Las anteriores conservan sus preguntas. ' +
     'No incluyas preguntas sobre el cuerpo técnico: los profes del equipo ven estas respuestas. Para eso está el cuestionario anónimo. ' +
     '«Personal» marca las preguntas en las que un 1 o un 2 pide revisar a la persona.</p>' :
     '<p class="hint">Solo Coordinación o Dirección modifica el cuestionario.</p>') +
    '<form data-template class="hockey-eval-template"><fieldset' + (puedeEditar ? '' : ' disabled') + '>' +
    (positionList(template).length ? '<h5>Posiciones</h5>' + positionList(template).map(item =>
     '<label>Nombre de la posición<input data-position-id="' + esc(item.id) + '" maxlength="40" required value="' + esc(item.label) + '"></label>').join('') : '') +
    names.map(name => '<section data-section="' + esc(name) + '"><h5>' + esc(sectionTitle(name, template)) + '</h5><ol>' +
     template.sections[name].map(q => questionRow(name, q)).join('') + '</ol>' +
     (puedeEditar ? '<button type="button" class="btn-sec" data-add>Agregar pregunta</button>' : '') + '</section>').join('') +
    '<label>Pregunta abierta<input name="reflexion" maxlength="300" required minlength="3" value="' + esc(template.reflexion || reflection) + '"></label>' +
    (data.puedeEditarGeneral ? '<label>Guardar para<select name="destino">' + option('deporte', 'Solo este deporte') +
     option('general', 'Todos los deportes que usan el cuestionario general') + '</select></label>' : '') +
    (puedeEditar ? '<button type="submit" class="btn">Guardar cuestionario</button>' : '') +
    '<p class="hint" role="status" data-template-status></p></fieldset></form>';
   const showStatus = text => {
    setStatus(text);
    const bottom = box.querySelector('[data-template-status]');
    if (bottom) {
     bottom.textContent = text;
     if (typeof bottom.scrollIntoView === 'function') bottom.scrollIntoView({ block: 'nearest' });
    }
   };
   const form = box.querySelector('form');
   form.onclick = event => {
    const button = event.target.closest('button');
    if (!button || button.type === 'submit') return;
    const item = button.closest('li');
    if (button.hasAttribute('data-remove')) item.remove();
    if (button.hasAttribute('data-up') && item.previousElementSibling) item.previousElementSibling.before(item);
    if (button.hasAttribute('data-add')) {
     const list = button.closest('section').querySelector('ol');
     list.insertAdjacentHTML('beforeend', questionRow(button.closest('section').dataset.section, { label: '' }));
     list.lastElementChild.querySelector('input').focus();
    }
   };
   form.onsubmit = async event => {
    event.preventDefault();
    const send = form.querySelector('button[type="submit"]');
    send.disabled = true;
    try {
     const sections = Object.fromEntries([...form.querySelectorAll('[data-section]')].map(section =>
      [section.dataset.section, [...section.querySelectorAll('li')].map(item => ({
       ...(item.dataset.id ? { id: item.dataset.id } : {}), label: item.querySelector('input').value,
       personal: !!item.querySelector('[data-personal]')?.checked,
      }))]));
     const positions = [...form.querySelectorAll('[data-position-id]')].map(input => ({ id: input.dataset.positionId, label: input.value }));
     const result = await call('template-save', { version: data.version, alcance: data.alcance,
      general: form.elements.destino?.value === 'general',
      template: { positions, sections, reflexion: form.elements.reflexion.value } });
     await load();
     showStatus(result.nueva ? 'Cuestionario guardado. Se usa en las jornadas nuevas.' : 'No había cambios para guardar.');
    } catch (error) {
     showStatus(error.message);
     send.disabled = false;
    }
   };
  }
  return load;
 }

 function staffPanel(card, api, manages, sport) {
  // Lista en pantalla. La usan la tarjeta del enlace y las filas.
  let team = null;
  const linkFor = code => {
   const link = new URL('/muni360/encuesta/', location.origin);
   link.searchParams.set('h', code);
   return link.href;
  };
  card.innerHTML = '<h3>Autoevaluaciones de ' + esc(sport) + '</h3>' +
   '<button type="button" class="btn-sec" data-open>Abrir autoevaluaciones</button> ' +
   '<button type="button" class="btn-sec" data-questions-open>Ver cuestionario</button>' +
   '<p class="hint" role="status"></p><div data-questions-box></div><div data-panel></div>';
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
  const call = (action, values) => api(route + action, { ...values, activity: sport });
  const questionsBox = card.querySelector('[data-questions-box]');
  const loadQuestions = templateEditor(questionsBox, call, text => { status.textContent = text; });
  const questionsButton = card.querySelector('[data-questions-open]');
  questionsButton.onclick = guarded(questionsButton, async () => {
   if (questionsBox.childElementCount) {
    questionsBox.replaceChildren();
    questionsButton.textContent = 'Ver cuestionario';
    return;
   }
   await loadQuestions();
   questionsButton.textContent = 'Ocultar cuestionario';
  });

  const copyLink = async (href, button) => {
   try {
    await navigator.clipboard.writeText(href);
   } catch (_) {
    throw new Error('No se pudo copiar. Mantené apretado el enlace para copiarlo: ' + href);
   }
   status.textContent = 'Enlace copiado.';
   button.textContent = '¡Copiado!';
   setTimeout(() => {
    button.textContent = 'Copiar enlace';
    if (status.textContent === 'Enlace copiado.') status.textContent = '';
   }, 2000);
  };

  // Confirmación en el lugar: reemplaza los botones de la fila o de la tarjeta.
  function confirmInline(button, { title, text, yes, reason }, run) {
   const actions = button.parentElement;
   const ask = document.createElement('form');
   ask.className = 'hockey-eval-confirm';
   ask.setAttribute('aria-label', title);
   ask.innerHTML = '<p>' + esc(text) + '</p>' + (reason ?
    '<label>Motivo<input name="motivo" required minlength="3" maxlength="300" autocomplete="off"></label>' : '') +
    '<button type="submit" class="btn-sec' + (reason ? ' hockey-eval-danger' : '') + '" data-yes>' + esc(yes) +
    '</button><button type="button" class="btn-sec" data-no>Cancelar</button>';
   actions.hidden = true;
   actions.after(ask);
   ask.querySelector('[data-no]').onclick = () => {
    ask.remove();
    actions.hidden = false;
    button.focus();
   };
   ask.onsubmit = guarded(ask.querySelector('[data-yes]'), () => run(ask.elements.motivo?.value));
   (ask.elements.motivo || ask.querySelector('[data-no]')).focus();
  }
  function askDelete(button, jornada) {
   if (!team) {
    status.textContent = 'Esperá a que se carguen las jornadas.';
    return;
   }
   const { grupo, jornadas, reload } = team;
   const count = jornadas.find(item => item.id === jornada.id)?.respuestas ?? 0;
   confirmInline(button, {
    title: 'Confirmar eliminación',
    text: 'Se eliminará la jornada con ' + countLabel(count) + '. ' + (jornada.code ? 'El enlace dejará de funcionar. ' : '') + 'Podés restaurarla después.',
    yes: 'Sí, eliminar', reason: true,
   }, async motivo => {
    await call('delete', { grupo, jornada: jornada.id, motivo });
    panel.querySelector('[data-link]').replaceChildren();
    await reload(jornada.id);
    status.textContent = 'Jornada eliminada.';
   });
  }

  function showLink(jornada, name, note) {
   const box = panel.querySelector('[data-link]');
   const href = linkFor(jornada.code);
   const detail = activityLabel(jornada) + ' · ' + dayLabel(jornada.fecha);
   const message = 'Autoevaluación de ' + (sport === defaultSport ? 'Hockey Damas' : sport) + ', ' + name + '. ' + detail + '. Completala acá:';
   box.innerHTML = '<section class="hockey-eval-link" aria-label="Enlace de la jornada"><div class="hockey-eval-title"><div><h4 tabindex="-1">' + esc(name) +
    '</h4><p>' + esc(detail) + '</p></div>' + stateTag(jornada) + '</div>' + (note ? '<p class="hint">' + esc(note) + '</p>' : '') +
    (jornada.abierta ? '<div class="hockey-eval-share"><div class="hockey-eval-qr">' + qrSvg(href) + '</div><div class="hockey-eval-actions">' +
     '<button type="button" class="btn" data-copy-new>Copiar enlace</button>' +
     (navigator.share ? '<button type="button" class="btn-sec" data-share>Compartir</button>' :
      '<a class="btn-sec" data-share target="_blank" rel="noopener noreferrer" href="https://wa.me/?text=' +
       encodeURIComponent(message + ' ' + href) + '">Compartir por WhatsApp</a>') +
     '<button type="button" class="btn-sec" data-download>Descargar QR</button></div></div>' : '') +
    (manages ? '<div class="hockey-eval-remove"><button type="button" class="btn-sec hockey-eval-danger" data-delete-new>Eliminar jornada</button></div>' : '') +
    '</section>';
   const on = (selector, action) => {
    const button = box.querySelector(selector);
    if (button) button.onclick = guarded(button, () => action(button));
   };
   on('[data-copy-new]', button => copyLink(href, button));
   on('[data-download]', () => downloadQr(href, name, detail));
   const remove = box.querySelector('[data-delete-new]');
   if (remove) remove.onclick = () => askDelete(remove, jornada);
   if (navigator.share) on('[data-share]', async () => {
    try { await navigator.share({ title: 'Autoevaluación · ' + name, text: message, url: href }); }
    catch (error) { if (error.name !== 'AbortError') throw new Error('No se pudo compartir. Probá con «Copiar enlace».'); }
   });
  }

  async function loadTeam(grupo, content, name, focus) {
   team = null;
   content.innerHTML = '<p>Cargando jornadas…</p>';
   try {
    const data = await call('list',{grupo});
    // Se eligió otro equipo mientras cargaba.
    if (!content.isConnected) return;
    const jornadas = [...data.jornadas].sort((a,b) => b.fecha.localeCompare(a.fecha));
    const eliminadas = data.eliminadas || [];
    team = { grupo, jornadas, reload: next => loadTeam(grupo, content, name, next) };
    const action = (kind, jornada, label) => '<button type="button" class="btn-sec' +
     (kind === 'delete' ? ' hockey-eval-danger' : '') + '" data-' + kind + '="' + esc(jornada.id) +
     '" aria-label="' + esc(label + ': ' + activityLabel(jornada) + ' ' + dayLabel(jornada.fecha)) + '">' + label + '</button>';
    const summary = j => '<div><strong>' + esc(activityLabel(j)) + '</strong><span>' + esc(dayLabel(j.fecha)) + '</span></div>' +
     '<span class="hockey-eval-count">' + countLabel(j.respuestas) + '</span>';
    content.innerHTML = '<h4 tabindex="-1">Jornadas</h4>' + (jornadas.length ? '<ul class="hockey-eval-list">' + jornadas.map(j =>
     '<li data-row="' + esc(j.id) + '">' + summary(j) + stateTag(j) +
     '<div class="hockey-eval-row-actions">' + action('jornada', j, 'Ver respuestas') + (j.code ?
      (j.abierta ? action('copy', j, 'Copiar enlace') + action('qr', j, 'Ver QR') : '') +
      (data.canManage ? action('toggle', j, j.abierta ? 'Cerrar' : 'Reabrir') : '') : '<span class="hockey-eval-count">Sin enlace</span>') +
     (data.canManage ? action('delete', j, 'Eliminar') : '') + '</div></li>').join('') + '</ul>' :
     '<p class="hint">Todavía no hay jornadas para este equipo.</p>') + '<div data-responses></div>' +
     (eliminadas.length ? '<details class="hockey-eval-deleted"><summary>Eliminadas (' + eliminadas.length + ')</summary>' +
      '<ul class="hockey-eval-list">' + eliminadas.map(j => '<li>' + summary(j) + '<span class="pill hockey-eval-state">Eliminada</span>' +
       '<div class="hockey-eval-row-actions">' + action('undelete', j, 'Restaurar') + '</div><p class="hint">Eliminada por ' + esc(j.por) +
       ' el ' + esc(when(j.cuando)) + '. Motivo: ' + esc(j.motivo) + '</p></li>').join('') + '</ul></details>' : '');
    const find = id => jornadas.find(j => j.id === id);
    content.querySelectorAll('[data-copy]').forEach(button => {
     button.onclick = guarded(button, () => copyLink(linkFor(find(button.dataset.copy).code), button));
    });
    content.querySelectorAll('[data-qr]').forEach(button => {
     button.onclick = () => {
      showLink(find(button.dataset.qr), name);
      const title = panel.querySelector('[data-link] h4');
      title.focus({ preventScroll: true });
      title.closest('section').scrollIntoView({ block: 'nearest' });
     };
    });
    const setOpen = async (id, abierta) => {
     await call('status', { grupo, jornada: id, abierta });
     panel.querySelector('[data-link]').replaceChildren();
     await team.reload(id);
     status.textContent = abierta ? 'Jornada reabierta.' : 'Jornada cerrada.';
    };
    content.querySelectorAll('[data-toggle]').forEach(button => {
     const id = button.dataset.toggle;
     if (!find(id).abierta) {
      button.onclick = guarded(button, () => setOpen(id, true));
      return;
     }
     button.onclick = () => confirmInline(button, {
      title: 'Confirmar cierre', text: '¿Cerrar la jornada? Deja de recibir respuestas.', yes: 'Sí, cerrar',
     }, () => setOpen(id, false));
    });
    content.querySelectorAll('[data-delete]').forEach(button => {
     button.onclick = () => askDelete(button, find(button.dataset.delete));
    });
    content.querySelectorAll('[data-undelete]').forEach(button => {
     button.onclick = guarded(button, async () => {
      await call('undelete', { grupo, jornada: button.dataset.undelete });
      await team.reload(button.dataset.undelete);
      status.textContent = 'Jornada restaurada.';
     });
    });
    if (focus) (content.querySelector('[data-toggle="' + CSS.escape(focus) + '"]') || content.querySelector('h4')).focus();
    content.querySelectorAll('[data-jornada]').forEach(button => {
     const jornada = button.dataset.jornada;
     const target = content.querySelector('[data-responses]');
     const show = async () => showResponses(target, await call('detail', { grupo, jornada }),
      async (action, respuesta, motivo, submit) => {
       if (submit.disabled) return;
       submit.disabled = true;
       status.textContent = '';
       try {
        await call(action, { grupo, jornada, respuesta, motivo });
        status.textContent = action === 'restore' ? 'Envío restaurado.' : 'Envío anulado.';
        await show();
       } catch (error) {
        status.textContent = error.message;
        submit.disabled = false;
       }
      });
     button.onclick = guarded(button, show);
    });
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
   const now = today();
   panel.innerHTML = '<form data-create class="hockey-eval-form"><label>Categoría y equipo<select name="grupo" required>' +
    option('', 'Elegí un equipo') +
    grupos.map(group => option(group.id,[group.categoria,group.equipo].filter(Boolean).join(' · '))).join('') +
    '</select></label><label>Día<input type="date" name="fecha" required max="' + now + '" value="' + now + '"></label>' +
    '<label>Actividad<select name="tipo" required>' + option('', 'Elegí la actividad') +
    option('partido', 'Partido') + option('entrenamiento', 'Entrenamiento') + '</select></label>' +
    '<button type="submit" class="btn">Generar enlace</button></form><div data-link></div><div data-team></div>';
   const form = panel.querySelector('form');
   const linkBox = panel.querySelector('[data-link]');
   const select = form.elements.grupo;
   const teamName = () => groupLabel(grupos.find(group => group.id === select.value));
   const showTeam = () => {
    const updated = document.createElement('div');
    updated.dataset.team = '';
    panel.querySelector('[data-team]').replaceWith(updated);
    return select.value ? loadTeam(select.value, updated, teamName()) : undefined;
   };
   select.onchange = () => {
    status.textContent = '';
    linkBox.replaceChildren();
    showTeam();
   };
   form.elements.fecha.onchange = form.elements.tipo.onchange = () => linkBox.replaceChildren();
   form.onsubmit = guarded(form.querySelector('button'), async () => {
    const grupo = select.value;
    const team = teamName();
    linkBox.replaceChildren();
    const { jornada, nueva } = await call('create', { grupo, fecha: form.elements.fecha.value, tipo: form.elements.tipo.value });
    if (select.value !== grupo) return;
    showLink(jornada, team, !jornada.abierta ? 'Esta jornada está cerrada. Coordinación puede reabrirla.' :
     nueva ? '' : 'Esta jornada ya existía. Es el mismo enlace.');
    await showTeam();
   });
  });
 }

 // Legajo: autoevaluaciones vigentes de la persona en este deporte (Coordinación, Dirección o permiso de legajo).
 async function legajo(target, { api, area, persona, resumen }) {
  if (!target || !area || withoutSelfEvaluation.includes(area) || !persona) return;
  const summary = text => { if (resumen?.isConnected) resumen.textContent = text; };
  const score = n => String(n).replace('.', ',');
  target.innerHTML = '<p class="hint">Cargando autoevaluaciones…</p>';
  try {
   const { respuestas } = await api(route + 'persona', { activity: area, persona });
   if (!target.isConnected) return;
   const values = respuestas.slice(0, 5).map(row => row.promedio).filter(n => typeof n === 'number');
   summary(values.length ? score((values.reduce((sum, n) => sum + n, 0) / values.length).toFixed(1)) + '/5' : 'S/D');
   const kind = row => row.tipo === 'partido' ? 'Partido' : 'Entrenamiento';
   const tone = n => typeof n !== 'number' ? 'na' : n < 2.5 ? 'bad' : n < 3.2 ? 'warn' : 'ok';
   target.innerHTML = respuestas.length ? '<p class="legajo-autoeval-meta">' + esc(respuestas.length + (respuestas.length === 1 ? ' respuesta registrada' : ' respuestas registradas')) + '</p>' +
    '<div class="legajo-autoeval-list">' + respuestas.map(row =>
    '<details class="legajo-autoeval-item"><summary><time>' + esc(date(String(row.fecha))) + '</time><span>' +
     esc([kind(row), [row.categoria, row.equipo === 'General' ? '' : row.equipo].filter(Boolean).join(' '), row.posicion].filter(Boolean).join(' · ')) +
     '</span><b data-tono="' + tone(row.promedio) + '">' + esc(typeof row.promedio === 'number' ? score(row.promedio.toFixed(1)) : 'S/D') + '</b></summary>' +
    '<dl>' + row.criterios.map(item => '<div><dt>' + esc(item.label) + '</dt><dd>' +
     esc(item.valor === 'na' ? 'Sin ocasión' : item.valor + '/5') + '</dd></div>').join('') + '</dl>' +
    (row.reflexion ? '<p class="legajo-autoeval-reflexion"><strong>Reflexión</strong> ' + esc(row.reflexion) + '</p>' : '') + '</details>').join('') + '</div>' :
    '<p class="legajo-vacio">Todavía no tiene autoevaluaciones vinculadas a su nombre del padrón.</p>';
  } catch (error) {
   summary('S/D');
   if (target.isConnected) target.innerHTML = '<p class="hint">' + esc(error.message) + '</p>';
  }
 }

 let panelSession = null;
 let panelArea = null;
 window.MuniHockeyEval = {
  qrMatrix,
  legajo,
  mount({ area, session, tab, api }) {
   const card = document.getElementById('card-hockey-eval');
   if (!card) return;
   const allowed = !!area && !withoutSelfEvaluation.includes(area) && session && !session.modoDemo &&
    ['Dirección UGI','Coordinación','Analista','Profe'].includes(session.rol);
   card.classList.toggle('hidden', !allowed);
   if (!allowed) {
    card.replaceChildren();
    panelSession = null;
    panelArea = null;
    return;
   }
   const host = document.getElementById(tab === 'encuestas' ? 'tab-encuestas' : 'tab-analisis');
   if (host && card.parentElement !== host) host.prepend(card);
   if (session !== panelSession || area !== panelArea) {
    panelSession = session;
    panelArea = area;
    staffPanel(card, api, session.rol !== 'Profe', area);
   }
  },
 };
 const root = document.getElementById('root');
 const code = new URLSearchParams(location.search).get('h');
 if (root && code !== null) publicForm(root, code);
})();
