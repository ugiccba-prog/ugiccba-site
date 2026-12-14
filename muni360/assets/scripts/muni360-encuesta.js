(function () {
 'use strict';
 const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
 const root = document.getElementById('root');
 const params = new URLSearchParams(location.search);
 if (params.has('h')) return;
 const code = (params.get('c') || location.hash.replace(/^#/, '') || '').trim();
 const isDemo = params.get('demo') === '1' || code.startsWith('demo_');
 const base = (window.MUNI_CONFIG && window.MUNI_CONFIG.apiBaseUrl) || '';
 const DEMO_KEY = 'muni360_demo_surveys_v1';

 async function api(path, body) {
  if (isDemo) {
   let list = [];
   try { const raw = localStorage.getItem(DEMO_KEY); if (raw) list = JSON.parse(raw) || []; } catch (_) {}
   const idx = list.findIndex(x => x.public_code === body.code);
   if (idx < 0) throw new Error('Cuestionario de demostración no encontrado. Abrí primero el Modo Demo en Muni360.');
   const s = list[idx];
   if (path === '/api/surveys/public') {
    if (s.status === 'draft') throw new Error('Cuestionario no disponible.');
    return { ok: true, closed: s.status === 'closed', survey: s };
   }
   if (path === '/api/surveys/submit') {
    if (s.status !== 'active') throw new Error('Este cuestionario ya no recibe respuestas.');
    s.responses = Array.isArray(s.responses) ? s.responses : [];
    s.responses.unshift(body.answers || {});
    s.updated_at = new Date().toISOString();
    try { localStorage.setItem(DEMO_KEY, JSON.stringify(list)); } catch (_) {}
    return { ok: true };
   }
  }
  const res = await fetch(base, {
   method: 'POST',
   credentials: 'omit',
   referrerPolicy: 'no-referrer',
   signal: AbortSignal.timeout(20000),
   headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
   body: JSON.stringify({ ...body, path })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) throw new Error(data.error || data.message || 'No se pudo completar la operación.');
  return data;
 }

 if (!code || (!isDemo && !base)) {
  root.innerHTML = '<span class="anon-pill">Cuestionario anónimo</span><h1>Enlace incompleto</h1><p class="desc">Pedile a tu coordinador/a el enlace completo del cuestionario.</p>';
  return;
 }

 const anonLabel = isDemo ? 'Modo Demo · 100% anónimo (respuesta local)' : '100% anónimo · No pide nombre ni DNI';

 api('/api/surveys/public', { code }).then(data => {
  const s = data.survey || {};
  const scope = [s.activity, s.categoria, s.equipo].filter(Boolean).join(' · ');
  if (data.closed) {
   root.innerHTML = '<span class="anon-pill">Cuestionario cerrado</span><p class="meta">' + esc(scope) + '</p><h1>' + esc(s.title) + '</h1><p class="desc">Este cuestionario ya finalizó y no recibe más respuestas.</p>';
   return;
  }
  const answers = {};
  const questions = Array.isArray(s.questions) ? s.questions : [];
  root.innerHTML =
   '<span class="anon-pill">' + esc(anonLabel) + '</span>' +
   '<p class="meta">' + esc(scope) + '</p>' +
   '<h1>' + esc(s.title) + '</h1>' +
   (s.description ? '<p class="desc">' + esc(s.description) + '</p>' : '') +
   '<form id="survey-form" novalidate>' +
    questions.map(q => {
     const req = q.required ? ' *' : '';
     if (q.type === 'scale') {
      return '<fieldset class="q" data-qid="' + esc(q.id) + '"><legend>' + esc(q.label + req) + '</legend><div class="scale">' + [1, 2, 3, 4, 5].map(n => '<button type="button" data-val="' + n + '" aria-pressed="false">' + n + '</button>').join('') + '</div></fieldset>';
     }
     if (q.type === 'single' || q.type === 'multi') {
      const inputType = q.type === 'single' ? 'radio' : 'checkbox';
      return '<fieldset class="q" data-qid="' + esc(q.id) + '"><legend>' + esc(q.label + req) + '</legend><div class="opts">' + (q.options || []).map(o => '<label><input type="' + inputType + '" name="' + esc(q.id) + '" value="' + esc(o) + '"><span>' + esc(o) + '</span></label>').join('') + '</div></fieldset>';
     }
     return '<div class="q" data-qid="' + esc(q.id) + '"><label class="q-title" for="t-' + esc(q.id) + '">' + esc(q.label + req) + '</label><textarea id="t-' + esc(q.id) + '" maxlength="500" placeholder="Escribí tu respuesta breve…"></textarea></div>';
    }).join('') +
    '<button class="submit" type="submit">Enviar respuesta anónima</button>' +
    '<p class="status" id="err" role="status"></p>' +
   '</form>';

  root.querySelectorAll('.scale button').forEach(btn => {
   btn.onclick = () => {
    const fs = btn.closest('fieldset');
    fs.querySelectorAll('button').forEach(b => {
     b.classList.remove('selected');
     b.setAttribute('aria-pressed', 'false');
    });
    btn.classList.add('selected');
    btn.setAttribute('aria-pressed', 'true');
    fs.removeAttribute('aria-invalid');
    answers[fs.dataset.qid] = Number(btn.dataset.val);
   };
  });

  const form = document.getElementById('survey-form');
  form.querySelectorAll('input, textarea').forEach(el => {
   el.addEventListener('change', () => el.closest('[data-qid]')?.removeAttribute('aria-invalid'));
   el.addEventListener('input', () => el.removeAttribute('aria-invalid'));
  });

  form.onsubmit = async e => {
   e.preventDefault();
   const err = document.getElementById('err');
   err.textContent = '';
   form.querySelectorAll('[aria-invalid="true"]').forEach(el => el.removeAttribute('aria-invalid'));
   for (const q of questions) {
    if (q.type === 'single') {
     const checked = form.querySelector('input[name="' + CSS.escape(q.id) + '"]:checked');
     if (checked) answers[q.id] = checked.value;
    } else if (q.type === 'multi') {
     answers[q.id] = [...form.querySelectorAll('input[name="' + CSS.escape(q.id) + '"]:checked')].map(x => x.value);
    } else if (q.type === 'text') {
     answers[q.id] = (document.getElementById('t-' + q.id)?.value || '').trim();
    }
    if (q.required) {
     const val = answers[q.id];
     const empty = val == null || val === '' || (Array.isArray(val) && !val.length);
     if (empty) {
      const box = form.querySelector('[data-qid="' + CSS.escape(q.id) + '"]');
      const target = box?.querySelector('textarea, input, button') || box;
      if (target) {
       target.setAttribute('aria-invalid', 'true');
       target.focus?.();
      }
      err.textContent = 'Respondé las preguntas obligatorias (*).';
      return;
     }
    }
   }
   const btn = form.querySelector('.submit');
   btn.disabled = true;
   try {
    await api('/api/surveys/submit', { code, answers });
    root.innerHTML = '<div class="done"><h2>¡Gracias por responder!</h2><p class="desc">Tu respuesta anónima quedó registrada.</p></div>';
   } catch (ex) {
    err.textContent = ex.message || 'No se pudo enviar la respuesta.';
    btn.disabled = false;
   }
  };
 }).catch(ex => {
  root.innerHTML = '<span class="anon-pill">Cuestionario anónimo</span><h1>Cuestionario no disponible</h1><p class="desc">' + esc(ex.message || 'Verificá el enlace con tu coordinador/a.') + '</p>';
 });
})();
