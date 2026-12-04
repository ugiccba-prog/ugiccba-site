/* ==========================================================================
   UGI CCBA — Gimnasio Mental: rutina de 3 minutos y modos de juego
   Archivo: apps/training/gimnasio.js · Página: apps/training/gimnasio.html
   --------------------------------------------------------------------------
   Todo corre en el celular. El récord y el historial quedan en el dispositivo
   (localStorage). Sólo sale algo a la planilla si el jugador lo pide:
   - la tabla de posiciones (opcional, con nombre que el servidor acorta), y
   - la pregunta anónima del final de la rutina.
   No hay analítica ni rastreo: lo usan chicos y chicas del club.

   El bloque NUCLEO no toca el DOM y se prueba en tests/gimnasio-rutina.test.cjs.
   ========================================================================== */
(function (root) {
  'use strict';

  /* ------------------------------------------------------------------ */
  /*  NÚCLEO (sin DOM)                                                   */
  /* ------------------------------------------------------------------ */
  const NIVELES = {
    calentamiento: { nombre: 'Calentamiento' },
    partido: { nombre: 'Partido' },
    presion: { nombre: 'Presión' }
  };

  const MODOS = {
    reaccion: {
      juego: 'reaccion', titulo: 'Reacción', sub: 'Izquierda o derecha',
      consigna: 'Tocá el lado donde aparece la pelota celeste. Si aparece la roja con X, no toques.',
      metrica: { etiqueta: 'Puntos', unidad: 'pts', mejorEs: 'alto' }, duracion: 45
    },
    'stroop-sprint': {
      juego: 'stroop', titulo: 'Stroop · Sprint', sub: 'Cuántos aciertos metés',
      consigna: 'Tocá el COLOR de la tinta, no lo que dice la palabra.',
      metrica: { etiqueta: 'Aciertos', unidad: 'aciertos', mejorEs: 'alto' }, duracion: 45
    },
    'stroop-supervivencia': {
      juego: 'stroop', titulo: 'Stroop · Supervivencia', sub: '3 vidas y cada vez más rápido',
      consigna: 'Tocá el COLOR de la tinta. Tenés 3 vidas y el tiempo por palabra se achica.',
      metrica: { etiqueta: 'Aciertos', unidad: 'aciertos', mejorEs: 'alto' }, duracion: 0
    },
    'stroop-cambio': {
      juego: 'stroop', titulo: 'Stroop · Cambio de regla', sub: 'Cuando cambia el borde, cambia la regla',
      consigna: 'Empezás por el COLOR de la tinta. Cuando cambie el borde, seguí la regla nueva.',
      metrica: { etiqueta: 'Aciertos', unidad: 'aciertos', mejorEs: 'alto' }, duracion: 60
    },
    'vision-periferica': {
      juego: 'vision', titulo: 'Visión · De reojo', sub: 'Mirá el centro, ubicá el destello',
      consigna: 'Mirá la figura del centro. Después decí cuál era y dónde apareció el punto.',
      metrica: { etiqueta: 'Destello mínimo', unidad: 'ms', mejorEs: 'bajo' }, duracion: 60
    },
    'vision-rastreo': {
      juego: 'rastreo', titulo: 'Visión · Rastreo', sub: 'Seguí a tus compañeros',
      consigna: 'Se iluminan tus compañeros. Seguilos con la vista y tocalos cuando todo se frene.',
      metrica: { etiqueta: 'Compañeros encontrados', unidad: 'aciertos', mejorEs: 'alto' }, duracion: 60
    }
  };

  /* La rutina abre siempre en Calentamiento: tres bloques de 60 segundos. */
  const RUTINA = [
    { modo: 'reaccion', linea: 'Bloque 1 de 3 · Reacción: tocá el lado de la pelota celeste, nunca la roja.' },
    { modo: 'stroop-sprint', linea: 'Bloque 2 de 3 · Stroop: el color de la tinta, no la palabra.' },
    { modo: 'vision-periferica', linea: 'Bloque 3 de 3 · Visión: mirada al centro, el punto se ve de reojo.' }
  ];
  const DURACION_BLOQUE_RUTINA = 60;

  function mediana(valores) {
    const v = valores.filter(Number.isFinite).slice().sort((a, b) => a - b);
    if (!v.length) return null;
    const m = Math.floor(v.length / 2);
    return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
  }

  /* Rango donde cayó la mitad central de los valores (cuartiles 1 y 3). */
  function rangoCentral(valores) {
    const v = valores.filter(Number.isFinite).slice().sort((a, b) => a - b);
    if (v.length < 4) return null;
    const q = p => { const i = (v.length - 1) * p, b = Math.floor(i); return v[b] + (v[Math.min(b + 1, v.length - 1)] - v[b]) * (i - b); };
    return [Math.round(q(0.25)), Math.round(q(0.75))];
  }

  /* Compara contra la MEDIANA de las últimas 5 partidas del mismo modo y
     nivel: un intento suelto varía mucho por azar y engaña. */
  function comparar(previos, valor, metrica) {
    const ultimos = (previos || []).filter(Number.isFinite).slice(-5);
    if (!Number.isFinite(valor)) return { tipo: 'sin-dato', texto: 'Esta ronda no dejó una marca para comparar.' };
    if (!ultimos.length) return { tipo: 'primera', texto: 'Primera vez en este modo: esta es tu marca base.' };
    const base = mediana(ultimos);
    const diferencia = valor - base;
    const margen = Math.max(Math.abs(base) * 0.05, metrica.unidad === 'ms' ? 10 : 1);
    const plural = ultimos.length === 1 ? 'tu partida anterior' : 'tu promedio de las últimas ' + ultimos.length;
    if (Math.abs(diferencia) < margen) return { tipo: 'igual', base, texto: 'Hoy fue un día normal: bien parejo con ' + plural + '.' };
    const mejor = metrica.mejorEs === 'alto' ? diferencia > 0 : diferencia < 0;
    const cuanto = Math.round(Math.abs(diferencia)) + ' ' + metrica.unidad;
    return mejor
      ? { tipo: 'mejor', base, texto: 'Mejor que ' + plural + ': ' + cuanto + (metrica.mejorEs === 'alto' ? ' más.' : ' menos.') }
      : { tipo: 'peor', base, texto: 'Por debajo de ' + plural + ' (' + cuanto + '). Pasa: un día no define nada.' };
  }

  function esMejor(valor, record, mejorEs) {
    if (!Number.isFinite(valor)) return false;
    if (!Number.isFinite(record)) return true;
    return mejorEs === 'alto' ? valor > record : valor < record;
  }

  function claveMarca(modo, nivel) { return modo + '|' + nivel; }

  /* Guarda la marca en el almacén local y dice si fue récord. */
  function registrarMarca(almacen, modo, nivel, valor) {
    const metrica = MODOS[modo].metrica, clave = claveMarca(modo, nivel);
    almacen.historial = almacen.historial || {};
    almacen.records = almacen.records || {};
    const previos = (almacen.historial[clave] || []).slice();
    const comparacion = comparar(previos, valor, metrica);
    const nuevoRecord = esMejor(valor, almacen.records[clave], metrica.mejorEs) && previos.length > 0;
    if (Number.isFinite(valor)) {
      almacen.historial[clave] = previos.concat([valor]).slice(-20);
      if (esMejor(valor, almacen.records[clave], metrica.mejorEs)) almacen.records[clave] = valor;
    }
    return { comparacion, nuevoRecord, record: almacen.records[clave] };
  }

  /* Escalera de Visión: si acierta todo, el destello dura menos. */
  function siguienteDuracion(actual, acierto) {
    const nueva = acierto ? actual * 0.85 : actual * 1.2;
    return Math.round(Math.min(900, Math.max(40, nueva)));
  }

  const PARAMS = {
    reaccion: {
      calentamiento: { ventana: 1300, senuelo: 0.2, espera: [700, 1400] },
      partido: { ventana: 950, senuelo: 0.3, espera: [550, 1150] },
      presion: { ventana: 720, senuelo: 0.38, espera: [400, 950] }
    },
    stroop: {
      calentamiento: { congruente: 0.45, limite: 0 },
      partido: { congruente: 0.25, limite: 2600 },
      presion: { congruente: 0.15, limite: 1900 }
    },
    supervivencia: { calentamiento: 3400, partido: 2700, presion: 2100 },
    vision: {
      calentamiento: { inicio: 600, distractores: 0 },
      partido: { inicio: 400, distractores: 0 },
      presion: { inicio: 300, distractores: 3 }
    },
    rastreo: {
      calentamiento: { pelotas: 6, companeros: 2, mover: 4000, velocidad: 0.09 },
      partido: { pelotas: 8, companeros: 3, mover: 5000, velocidad: 0.12 },
      presion: { pelotas: 10, companeros: 3, mover: 6000, velocidad: 0.15 }
    }
  };

  const COLORES = [
    { nombre: 'ROJO', hex: '#ff4b4b', simbolo: '●', forma: 'CÍRCULO' },
    { nombre: 'VERDE', hex: '#21d07a', simbolo: '▲', forma: 'TRIÁNGULO' },
    { nombre: 'AZUL', hex: '#4d8dff', simbolo: '■', forma: 'CUADRADO' },
    { nombre: 'AMARILLO', hex: '#ffd23f', simbolo: '◆', forma: 'ROMBO' }
  ];

  /* Un ensayo de Stroop: palabra e "tinta" (color o forma). Nunca repite
     la misma tinta tres veces seguidas. */
  function ensayoStroop(rng, probCongruente, anterior) {
    let tinta, palabra, intentos = 0;
    do {
      tinta = Math.floor(rng() * COLORES.length);
      intentos++;
    } while (anterior && anterior.length >= 2 && anterior[0] === tinta && anterior[1] === tinta && intentos < 10);
    if (rng() < probCongruente) palabra = tinta;
    else { palabra = Math.floor(rng() * (COLORES.length - 1)); if (palabra >= tinta) palabra++; }
    return { tinta, palabra, congruente: tinta === palabra };
  }

  function respuestaCorrecta(ensayo, regla) { return regla === 'palabra' ? ensayo.palabra : ensayo.tinta; }

  /* Textos del resultado en criollo, a partir de los datos crudos. */
  function lineasReaccion(r) {
    const lineas = [
      'Tocaste ' + r.aciertos + ' de ' + r.blancos + ' pelotas celestes' + (r.omisiones ? ' y dejaste pasar ' + r.omisiones + '.' : '.'),
      r.senuelos ? 'Te comiste ' + r.senuelosTocados + ' de ' + r.senuelos + ' señuelos rojos.' : 'No aparecieron señuelos rojos.'
    ];
    if (r.ladoEquivocado) lineas.push('Tocaste el lado equivocado ' + r.ladoEquivocado + (r.ladoEquivocado === 1 ? ' vez.' : ' veces.'));
    const rango = rangoCentral(r.tiempos);
    if (rango) lineas.push('La mitad de tus aciertos estuvo entre ' + rango[0] + ' y ' + rango[1] + ' ms.');
    else if (r.tiempos.length) lineas.push('Tiempo típico: ' + Math.round(mediana(r.tiempos)) + ' ms.');
    return lineas;
  }

  function lineasStroop(r) {
    const lineas = ['Respondiste ' + r.respondidos + ' palabras y acertaste ' + r.aciertos + '.'];
    const tc = mediana(r.tiemposCongruentes), ti = mediana(r.tiemposIncongruentes);
    if (tc !== null && ti !== null && r.incongruentes) {
      const dif = Math.round(ti - tc);
      lineas.push(dif > 15
        ? 'Con distracción tardaste ' + dif + ' ms más y acertaste ' + r.aciertosIncongruentes + ' de ' + r.incongruentes + '.'
        : 'La distracción casi no te frenó: acertaste ' + r.aciertosIncongruentes + ' de ' + r.incongruentes + ' palabras con trampa.');
    }
    if (r.cambios) {
      const despues = mediana(r.tiemposTrasCambio), resto = mediana(r.tiemposSinCambio);
      lineas.push('La regla cambió ' + r.cambios + (r.cambios === 1 ? ' vez' : ' veces') +
        (despues !== null && resto !== null ? ': justo después de cada cambio tardaste ' + Math.max(0, Math.round(despues - resto)) + ' ms más.' : '.'));
    }
    if (r.vidas !== undefined) lineas.push(r.vidas > 0 ? 'Terminaste con ' + r.vidas + ' vidas.' : 'Llegaste hasta ' + r.limiteFinal + ' ms por palabra.');
    return lineas;
  }

  function lineasVision(r) {
    const lineas = [];
    if (r.rondas) {
      lineas.push('Hiciste ' + r.rondas + ' rondas: acertaste la figura del centro en ' + r.centroOk + ' y el lugar del punto en ' + r.lugarOk + '.');
      lineas.push('Tu destello más corto bien resuelto fue de ' + (Number.isFinite(r.mejorDuracion) ? r.mejorDuracion + ' ms.' : '— (todavía ninguno).'));
      if (r.centroOk < r.rondas * 0.7) lineas.push('Ojo: si fallás mucho el centro, es que la mirada se va al punto. Volvé siempre al centro.');
    } else lineas.push('No llegaste a completar una ronda.');
    return lineas;
  }

  function lineasRastreo(r) {
    if (!r.rondas) return ['No llegaste a completar una ronda.'];
    return [
      'Encontraste ' + r.aciertos + ' de ' + r.posibles + ' compañeros en ' + r.rondas + ' rondas.',
      'Rondas perfectas: ' + r.perfectas + '. Velocidad máxima alcanzada: ' + r.velocidadMaxima + '.'
    ];
  }

  /* Valor principal de cada modo para récord, comparación y desafío. */
  function valorPrincipal(modo, r) {
    if (modo === 'reaccion') return r.puntos;
    if (modo === 'vision-periferica') return Number.isFinite(r.mejorDuracion) ? r.mejorDuracion : NaN;
    return r.aciertos;
  }

  /* Valida los parámetros de un desafío recibido por enlace. */
  function leerDesafio(busqueda) {
    let p;
    try { p = new URLSearchParams(busqueda || ''); } catch (e) { return null; }
    const modo = p.get('desafio'), nivel = p.get('nivel') || 'partido', marca = Number(p.get('marca'));
    if (!MODOS[modo] || !NIVELES[nivel] || !Number.isFinite(marca) || marca < 0 || marca > 100000) return null;
    return { modo, nivel, marca: Math.round(marca) };
  }

  function codigoJuego(modo, nivel) { return 'GM_' + modo.toUpperCase().replace(/-/g, '_') + '_' + nivel.toUpperCase(); }

  const NUCLEO = {
    NIVELES, MODOS, RUTINA, PARAMS, COLORES, DURACION_BLOQUE_RUTINA,
    mediana, rangoCentral, comparar, esMejor, registrarMarca, siguienteDuracion,
    ensayoStroop, respuestaCorrecta, lineasReaccion, lineasStroop, lineasVision, lineasRastreo,
    valorPrincipal, leerDesafio, codigoJuego, claveMarca
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = NUCLEO;
  if (!root.document) return;
  root.GimnasioNucleo = NUCLEO;

  /* ------------------------------------------------------------------ */
  /*  APLICACIÓN (DOM)                                                   */
  /* ------------------------------------------------------------------ */
  const doc = root.document;
  const $ = id => doc.getElementById(id);
  const ALMACEN_KEY = 'ugi_gimnasio_v2';
  const reducirMovimiento = root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function leerAlmacen() {
    try { const v = JSON.parse(localStorage.getItem(ALMACEN_KEY) || 'null'); if (v && typeof v === 'object') return v; } catch (e) { /* sin almacenamiento */ }
    return {};
  }
  function guardarAlmacen() { try { localStorage.setItem(ALMACEN_KEY, JSON.stringify(almacen)); } catch (e) { /* sin almacenamiento */ } }
  const almacen = leerAlmacen();
  almacen.ajustes = Object.assign({ sonido: false, vibracion: true, simbolos: false }, almacen.ajustes || {});
  almacen.vistos = almacen.vistos || {};

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  /* ---------------- Sensaciones: vibración, sonido, destellos ---------------- */
  let audio = null;
  function sonar(tipo) {
    if (!almacen.ajustes.sonido) return;
    try {
      const Contexto = root.AudioContext || root.webkitAudioContext;
      audio = audio || new Contexto();
      const o = audio.createOscillator(), g = audio.createGain();
      o.frequency.value = tipo === 'bien' ? 880 : 220;
      g.gain.value = 0.06;
      o.connect(g); g.connect(audio.destination);
      o.start(); o.stop(audio.currentTime + (tipo === 'bien' ? 0.07 : 0.14));
    } catch (e) { /* sin audio */ }
  }
  function vibrar(tipo) {
    if (!almacen.ajustes.vibracion || !root.navigator || !navigator.vibrate) return;
    try { navigator.vibrate(tipo === 'bien' ? 25 : [50, 40, 50]); } catch (e) { /* sin vibración */ }
  }
  function sentir(tipo, x, y) {
    sonar(tipo); vibrar(tipo);
    const zona = $('zona');
    if (!zona || reducirMovimiento) return;
    const d = doc.createElement('span');
    d.className = 'chispa ' + (tipo === 'bien' ? 'chispa-bien' : 'chispa-mal');
    d.style.left = (x == null ? 50 : x) + '%'; d.style.top = (y == null ? 50 : y) + '%';
    zona.appendChild(d);
    setTimeout(() => d.remove(), 450);
  }
  function racha(n) {
    const el = $('hud-racha');
    if (!el) return;
    el.textContent = n >= 3 ? 'Racha x' + n : '';
    $('pantalla-juego').classList.toggle('en-racha', n >= 5);
  }

  /* ---------------- Pantallas ---------------- */
  const PANTALLAS = ['pantalla-inicio', 'pantalla-calma', 'pantalla-intro', 'pantalla-juego', 'pantalla-resultado', 'pantalla-rutina'];
  function mostrar(id) {
    PANTALLAS.forEach(p => $(p).classList.toggle('oculta', p !== id));
    root.scrollTo(0, 0);
    const foco = $(id).querySelector('[data-foco]');
    if (foco) setTimeout(() => foco.focus({ preventScroll: true }), 30);
  }

  /* ---------------- Temporizador común ---------------- */
  const timers = new Set();
  function despues(ms, fn) { const t = setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); return t; }
  function cancelarTimers() { timers.forEach(clearTimeout); timers.clear(); }
  function activarBoton(el, fn) {
    el.addEventListener('pointerdown', e => { e.preventDefault(); fn(e); });
    el.addEventListener('click', e => { if (e.detail === 0) fn(e); });
  }

  /* ================================================================== */
  /*  JUEGOS                                                             */
  /* ================================================================== */
  function crearReaccion(zona, nivel, h) {
    const p = PARAMS.reaccion[nivel];
    const r = { puntos: 0, blancos: 0, aciertos: 0, omisiones: 0, senuelos: 0, senuelosTocados: 0, ladoEquivocado: 0, anticipadas: 0, tiempos: [] };
    let actual = null, enRacha = 0, activo = false;
    let tocarPractica = () => {};
    zona.innerHTML = '<div class="reac-lados"><button type="button" class="reac-lado" data-lado="0" aria-label="Lado izquierdo"></button>' +
      '<button type="button" class="reac-lado" data-lado="1" aria-label="Lado derecho"></button></div>' +
      '<div class="reac-estimulo oculta" id="reac-estimulo" aria-hidden="true"></div>';
    const est = $('reac-estimulo');
    function siguiente() {
      if (!activo) return;
      const espera = p.espera[0] + Math.random() * (p.espera[1] - p.espera[0]);
      despues(espera, mostrarEstimulo);
    }
    function mostrarEstimulo() {
      if (!activo) return;
      const lado = Math.random() < 0.5 ? 0 : 1, senuelo = Math.random() < p.senuelo;
      actual = { lado, senuelo, desde: performance.now(), resuelto: false };
      if (senuelo) r.senuelos++; else r.blancos++;
      est.className = 'reac-estimulo ' + (senuelo ? 'senuelo' : 'blanco') + ' lado-' + lado;
      est.textContent = senuelo ? '✕' : '';
      const id = actual;
      despues(p.ventana, () => {
        if (actual !== id || id.resuelto) return;
        id.resuelto = true;
        est.className = 'reac-estimulo oculta';
        if (id.senuelo) { r.puntos += 5; enRacha++; } else { r.omisiones++; enRacha = 0; sentir('mal'); }
        racha(enRacha); h.marcador(r.puntos);
        actual = null; siguiente();
      });
    }
    function tocar(lado) {
      if (actual && actual.practica) { tocarPractica(lado); return; }
      if (!activo) return;
      if (!actual || actual.resuelto) { r.anticipadas++; r.puntos = Math.max(0, r.puntos - 5); enRacha = 0; racha(0); h.marcador(r.puntos); sentir('mal', lado ? 75 : 25, 50); return; }
      const t = performance.now() - actual.desde, x = lado ? 75 : 25;
      actual.resuelto = true;
      est.className = 'reac-estimulo oculta';
      if (actual.senuelo) { r.senuelosTocados++; r.puntos = Math.max(0, r.puntos - 10); enRacha = 0; sentir('mal', x, 50); }
      else if (lado !== actual.lado) { r.ladoEquivocado++; r.puntos = Math.max(0, r.puntos - 5); enRacha = 0; sentir('mal', x, 50); }
      else { r.aciertos++; r.tiempos.push(Math.round(t)); r.puntos += 10 + Math.max(0, Math.round((p.ventana - t) / p.ventana * 5)); enRacha++; sentir('bien', x, 50); }
      racha(enRacha); h.marcador(r.puntos);
      actual = null; siguiente();
    }
    zona.querySelectorAll('.reac-lado').forEach(b => activarBoton(b, () => tocar(Number(b.dataset.lado))));
    return {
      teclas: { ArrowLeft: () => tocar(0), ArrowRight: () => tocar(1) },
      iniciar() { activo = true; h.marcador(0); siguiente(); },
      practica(fin) {
        /* Ejemplo guiado: un blanco de cada lado y un señuelo. No suma a la partida. */
        const pasos = [{ lado: 0, senuelo: false }, { lado: 1, senuelo: false }, { lado: 0, senuelo: true }];
        let i = 0;
        const texto = $('practica-texto');
        function paso() {
          if (i >= pasos.length) { fin(); return; }
          const ps = pasos[i++];
          texto.textContent = ps.senuelo ? 'Esta es roja con X: NO toques, dejala pasar.' : 'Tocá el lado ' + (ps.lado ? 'derecho' : 'izquierdo') + ', donde está la pelota.';
          actual = { lado: ps.lado, senuelo: ps.senuelo, desde: performance.now(), resuelto: false, practica: true };
          est.className = 'reac-estimulo ' + (ps.senuelo ? 'senuelo' : 'blanco') + ' lado-' + ps.lado;
          est.textContent = ps.senuelo ? '✕' : '';
          const id = actual;
          if (ps.senuelo) despues(2200, () => { if (actual === id) { id.resuelto = true; est.className = 'reac-estimulo oculta'; actual = null; sentir('bien'); despues(400, paso); } });
        }
        tocarPractica = lado => {
          if (!actual || actual.resuelto) return;
          if (actual.senuelo) { sentir('mal'); texto.textContent = 'Esa era roja: la próxima, dejala pasar.'; actual.resuelto = true; est.className = 'reac-estimulo oculta'; actual = null; despues(900, paso); return; }
          if (lado !== actual.lado) { sentir('mal'); return; }
          actual.resuelto = true; est.className = 'reac-estimulo oculta'; actual = null; sentir('bien', lado ? 75 : 25, 50); despues(400, paso);
        };
        paso();
      },
      tocarPractica(lado) { tocarPractica(lado); },
      terminar() { activo = false; return r; }
    };
  }

  function crearStroop(zona, nivel, modo, h) {
    const base = PARAMS.stroop[nivel];
    const simbolos = almacen.ajustes.simbolos;
    const r = { aciertos: 0, respondidos: 0, incongruentes: 0, aciertosIncongruentes: 0, tiemposCongruentes: [], tiemposIncongruentes: [], cambios: 0, tiemposTrasCambio: [], tiemposSinCambio: [] };
    const supervivencia = modo === 'stroop-supervivencia', cambio = modo === 'stroop-cambio';
    let regla = 'tinta', hastaCambio = 6 + Math.floor(Math.random() * 5), trasCambio = false;
    let limite = supervivencia ? PARAMS.supervivencia[nivel] : base.limite;
    let vidas = 3, ensayo = null, desde = 0, activo = false, ultimas = [], enRacha = 0, practicando = null;
    if (supervivencia) { r.vidas = 3; r.limiteFinal = limite; }
    zona.innerHTML = '<div class="stroop-regla" id="stroop-regla"></div><div class="stroop-estimulo" id="stroop-estimulo" aria-live="off"></div>' +
      '<div class="stroop-botones">' + COLORES.map((c, i) =>
        '<button type="button" class="stroop-btn" data-i="' + i + '"><span class="stroop-muestra" style="' + (simbolos ? '' : 'background:' + c.hex) + '">' + (simbolos ? c.simbolo : '') + '</span>' +
        '<span>' + (simbolos ? c.forma : c.nombre) + '</span></button>').join('') + '</div>';
    const estEl = $('stroop-estimulo'), reglaEl = $('stroop-regla');
    function pintarRegla() {
      reglaEl.textContent = regla === 'tinta' ? (simbolos ? 'Regla: la FORMA que ves' : 'Regla: el COLOR de la tinta') : 'Regla: LEÉ LA PALABRA';
      zona.classList.toggle('regla-palabra', regla === 'palabra');
    }
    function nuevo() {
      if (!activo && !practicando) return;
      const prob = practicando ? 0.5 : base.congruente;
      ensayo = ensayoStroop(Math.random, prob, ultimas);
      ultimas = [ensayo.tinta].concat(ultimas).slice(0, 2);
      const tinta = COLORES[ensayo.tinta], palabra = COLORES[ensayo.palabra];
      estEl.innerHTML = simbolos
        ? '<span class="stroop-forma" aria-hidden="true">' + tinta.simbolo + '</span><span class="stroop-palabra">' + palabra.forma + '</span>'
        : '<span class="stroop-palabra" style="color:' + tinta.hex + '">' + palabra.nombre + '</span>';
      desde = performance.now();
      if (limite && activo) {
        const id = ensayo;
        despues(limite, () => { if (ensayo === id) responder(-1); });
      }
    }
    function responder(i) {
      if (!ensayo || (!activo && !practicando)) return;
      const t = performance.now() - desde, correcta = respuestaCorrecta(ensayo, regla), ok = i === correcta;
      if (practicando) {
        if (ok) { sentir('bien'); practicando.hechos++; } else { sentir('mal'); $('practica-texto').textContent = 'Casi: mirá ' + (regla === 'tinta' ? (simbolos ? 'la forma' : 'el color de la tinta') : 'la palabra') + ', no lo otro.'; }
        ensayo = null;
        if (practicando.hechos >= 4) { const fin = practicando.fin; practicando = null; fin(); } else despues(250, nuevo);
        return;
      }
      r.respondidos++;
      if (!ensayo.congruente) { r.incongruentes++; if (ok) r.aciertosIncongruentes++; }
      if (ok) {
        r.aciertos++; enRacha++; sentir('bien');
        (ensayo.congruente ? r.tiemposCongruentes : r.tiemposIncongruentes).push(Math.round(t));
        if (cambio) (trasCambio ? r.tiemposTrasCambio : r.tiemposSinCambio).push(Math.round(t));
        if (supervivencia) { limite = Math.max(800, Math.round(limite * 0.96)); r.limiteFinal = limite; }
      } else {
        enRacha = 0; sentir('mal');
        if (supervivencia) { vidas--; r.vidas = vidas; h.vidas(vidas); }
      }
      trasCambio = false;
      racha(enRacha); h.marcador(r.aciertos);
      ensayo = null;
      if (supervivencia && vidas <= 0) { h.terminar(); return; }
      if (cambio && --hastaCambio <= 0) {
        regla = regla === 'tinta' ? 'palabra' : 'tinta'; r.cambios++; trasCambio = true;
        hastaCambio = 6 + Math.floor(Math.random() * 5); pintarRegla();
        h.aviso(regla === 'palabra' ? 'AHORA LEÉ LA PALABRA' : (simbolos ? 'AHORA LA FORMA' : 'AHORA EL COLOR DE LA TINTA'));
        estEl.textContent = ''; despues(1150, nuevo); return;
      }
      despues(120, nuevo);
    }
    zona.querySelectorAll('.stroop-btn').forEach(b => activarBoton(b, () => responder(Number(b.dataset.i))));
    pintarRegla();
    return {
      teclas: { 1: () => responder(0), 2: () => responder(1), 3: () => responder(2), 4: () => responder(3) },
      iniciar() { activo = true; if (supervivencia) h.vidas(3); h.marcador(0); nuevo(); },
      practica(fin) { practicando = { hechos: 0, fin: () => { estEl.textContent = ''; fin(); } }; $('practica-texto').textContent = 'Cuatro de ejemplo: ' + reglaEl.textContent.toLowerCase() + '.'; nuevo(); },
      terminar() { activo = false; ensayo = null; return r; }
    };
  }

  function crearVision(zona, nivel, h) {
    const p = PARAMS.vision[nivel];
    const FIGURAS = ['▲', '●'];
    const r = { rondas: 0, centroOk: 0, lugarOk: 0, mejorDuracion: NaN, porSector: Array.from({ length: 8 }, () => ({ ok: 0, total: 0 })), duraciones: [] };
    let duracion = p.inicio, ronda = null, activo = false, practicando = null;
    zona.innerHTML = '<div class="vis-campo" id="vis-campo"><div class="vis-centro" id="vis-centro">+</div></div>' +
      '<div class="vis-respuesta oculta" id="vis-respuesta"><p id="vis-pregunta">¿Qué figura había en el centro?</p>' +
      '<div class="vis-figuras">' + FIGURAS.map((f, i) => '<button type="button" class="vis-fig" data-f="' + i + '">' + f + '</button>').join('') + '</div></div>';
    const campo = $('vis-campo'), centro = $('vis-centro'), resp = $('vis-respuesta');
    function posicion(sector, radio) {
      const ang = sector * Math.PI / 4 - Math.PI / 2;
      return { x: 50 + Math.cos(ang) * radio, y: 50 + Math.sin(ang) * radio };
    }
    function limpiar() { campo.querySelectorAll('.vis-punto,.vis-sector').forEach(e => e.remove()); }
    function nueva() {
      if (!activo && !practicando) return;
      limpiar(); resp.classList.add('oculta'); centro.textContent = '+';
      const durRonda = practicando ? 900 : duracion;
      ronda = { figura: Math.floor(Math.random() * 2), sector: Math.floor(Math.random() * 8), etapa: 'espera', centroOk: null, duracion: durRonda };
      despues(700, () => {
        if (!ronda) return;
        centro.textContent = FIGURAS[ronda.figura];
        const pos = posicion(ronda.sector, 40);
        const punto = doc.createElement('span'); punto.className = 'vis-punto'; punto.style.left = pos.x + '%'; punto.style.top = pos.y + '%';
        campo.appendChild(punto);
        if (!practicando) for (let i = 0; i < p.distractores; i++) {
          const d = doc.createElement('span'); d.className = 'vis-punto vis-distractor';
          const s = (ronda.sector + 2 + i * 2) % 8, q = posicion(s, 26 + Math.random() * 12);
          d.style.left = q.x + '%'; d.style.top = q.y + '%'; campo.appendChild(d);
        }
        despues(durRonda, () => {
          if (!ronda) return;
          limpiar(); centro.textContent = '';
          campo.classList.add('vis-mascara');
          despues(120, () => { campo.classList.remove('vis-mascara'); ronda.etapa = 'centro'; resp.classList.remove('oculta'); $('vis-pregunta').textContent = '¿Qué figura había en el centro?'; resp.querySelector('.vis-figuras').classList.remove('oculta'); });
        });
      });
    }
    function elegirFigura(f) {
      if (!ronda || ronda.etapa !== 'centro') return;
      ronda.centroOk = f === ronda.figura; ronda.etapa = 'lugar';
      resp.querySelector('.vis-figuras').classList.add('oculta');
      $('vis-pregunta').textContent = '¿Dónde apareció el punto? Tocá la zona.';
      Array.from({ length: 8 }, (_, s) => s).forEach(s => {
        const pos = posicion(s, 40), b = doc.createElement('button');
        b.type = 'button'; b.className = 'vis-sector'; b.dataset.s = s; b.setAttribute('aria-label', 'Zona ' + (s + 1));
        b.style.left = pos.x + '%'; b.style.top = pos.y + '%';
        activarBoton(b, () => elegirLugar(s));
        campo.appendChild(b);
      });
    }
    function elegirLugar(s) {
      if (!ronda || ronda.etapa !== 'lugar') return;
      const lugarOk = s === ronda.sector, ok = lugarOk && ronda.centroOk, pos = posicion(ronda.sector, 40);
      ronda.etapa = 'fin';
      /* El feedback aparece recién después de responder. */
      sentir(ok ? 'bien' : 'mal', pos.x, pos.y);
      if (practicando) {
        practicando.hechos++;
        $('practica-texto').textContent = ok ? '¡Eso! Mirada quieta en el centro.' : 'El punto estaba donde ahora brilla. Probá otra vez.';
        ronda = null;
        if (practicando.hechos >= 2) { const fin = practicando.fin; practicando = null; despues(500, () => { limpiar(); resp.classList.add('oculta'); fin(); }); } else despues(600, nueva);
        return;
      }
      r.rondas++; if (ronda.centroOk) r.centroOk++; if (lugarOk) r.lugarOk++;
      r.porSector[ronda.sector].total++; if (ok) r.porSector[ronda.sector].ok++;
      r.duraciones.push(ronda.duracion);
      if (ok && (!Number.isFinite(r.mejorDuracion) || ronda.duracion < r.mejorDuracion)) r.mejorDuracion = ronda.duracion;
      duracion = siguienteDuracion(duracion, ok);
      h.marcador(r.rondas);
      ronda = null; despues(350, nueva);
    }
    resp.querySelectorAll('.vis-fig').forEach(b => activarBoton(b, () => elegirFigura(Number(b.dataset.f))));
    const teclasVision = {};
    [1, 2, 3, 4, 5, 6, 7, 8].forEach(k => {
      teclasVision[String(k)] = () => {
        if (!ronda) return;
        if (ronda.etapa === 'centro' && k <= 2) elegirFigura(k - 1);
        else if (ronda.etapa === 'lugar') elegirLugar(k - 1);
      };
    });
    return {
      teclas: teclasVision,
      iniciar() { activo = true; h.marcador(0); nueva(); },
      practica(fin) { practicando = { hechos: 0, fin }; $('practica-texto').textContent = 'Destello lento de práctica: mirá el centro.'; nueva(); },
      terminar() { activo = false; ronda = null; limpiar(); return r; },
      /* Para pruebas automáticas. */
      _estado: () => ronda, _figura: elegirFigura, _lugar: elegirLugar
    };
  }

  function crearRastreo(zona, nivel, h) {
    const p = PARAMS.rastreo[nivel];
    const r = { rondas: 0, aciertos: 0, posibles: 0, perfectas: 0, velocidadMaxima: 1 };
    let velocidad = p.velocidad, pelotas = [], etapa = 'nada', elegidas = new Set(), activo = false, practicando = null, cuadro = 0, ultimo = 0;
    zona.innerHTML = '<canvas id="rastreo-canvas" class="rastreo-canvas" aria-label="Campo de rastreo"></canvas><p class="rastreo-msg" id="rastreo-msg"></p>';
    const canvas = $('rastreo-canvas'), ctx = canvas.getContext && canvas.getContext('2d'), msg = $('rastreo-msg');
    function medidas() {
      const rect = canvas.getBoundingClientRect(), dpr = root.devicePixelRatio || 1;
      canvas.width = Math.max(1, rect.width * dpr); canvas.height = Math.max(1, rect.height * dpr);
      if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      return rect;
    }
    function dibujar() {
      if (!ctx) return;
      const rect = canvas.getBoundingClientRect();
      ctx.clearRect(0, 0, rect.width, rect.height);
      pelotas.forEach(b => {
        ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
        const resaltar = etapa === 'mostrar' && b.companero;
        ctx.fillStyle = resaltar ? '#59bde9' : '#e8eef5'; ctx.fill();
        if (resaltar) { ctx.lineWidth = 4; ctx.strokeStyle = '#ffffff'; ctx.stroke(); }
        if (etapa === 'elegir' && elegidas.has(b)) { ctx.lineWidth = 4; ctx.strokeStyle = '#ffd23f'; ctx.stroke(); }
        if (etapa === 'revelar') {
          ctx.lineWidth = 5;
          if (b.companero) { ctx.strokeStyle = elegidas.has(b) ? '#21d07a' : '#ff4b4b'; ctx.stroke(); }
          else if (elegidas.has(b)) { ctx.strokeStyle = '#ff4b4b'; ctx.setLineDash([6, 5]); ctx.stroke(); ctx.setLineDash([]); }
        }
      });
    }
    function mover(t) {
      if (etapa !== 'mover' && etapa !== 'mostrar') return;
      const dt = Math.min(40, t - (ultimo || t)); ultimo = t;
      if (etapa === 'mover') {
        const rect = canvas.getBoundingClientRect();
        pelotas.forEach(b => {
          b.x += b.vx * dt * velocidad; b.y += b.vy * dt * velocidad;
          if (b.x < b.r) { b.x = b.r; b.vx = Math.abs(b.vx); } if (b.x > rect.width - b.r) { b.x = rect.width - b.r; b.vx = -Math.abs(b.vx); }
          if (b.y < b.r) { b.y = b.r; b.vy = Math.abs(b.vy); } if (b.y > rect.height - b.r) { b.y = rect.height - b.r; b.vy = -Math.abs(b.vy); }
          if (Math.random() < 0.01) { const a = Math.random() * Math.PI * 2; b.vx = Math.cos(a); b.vy = Math.sin(a); }
        });
      }
      dibujar();
      cuadro = root.requestAnimationFrame(mover);
    }
    function ronda() {
      if (!activo && !practicando) return;
      const rect = medidas(), radio = Math.max(14, Math.min(rect.width, rect.height) * 0.045);
      const n = practicando ? 5 : p.pelotas, k = practicando ? 2 : p.companeros;
      pelotas = [];
      for (let i = 0; i < n; i++) {
        const lugar = { x: 0, y: 0 };
        const choca = b => Math.hypot(b.x - lugar.x, b.y - lugar.y) < radio * 2.6;
        let intentos = 0;
        do { lugar.x = radio + Math.random() * (rect.width - 2 * radio); lugar.y = radio + Math.random() * (rect.height - 2 * radio); intentos++; }
        while (intentos < 30 && pelotas.some(choca));
        const x = lugar.x, y = lugar.y;
        const a = Math.random() * Math.PI * 2;
        pelotas.push({ x, y, r: radio, vx: Math.cos(a), vy: Math.sin(a), companero: i < k });
      }
      elegidas = new Set(); etapa = 'mostrar'; msg.textContent = 'Estos son tus ' + k + ' compañeros: seguilos.';
      ultimo = 0; cuadro = root.requestAnimationFrame(mover);
      despues(1600, () => {
        etapa = 'mover'; msg.textContent = '';
        despues(practicando ? 3000 : p.mover, () => { etapa = 'elegir'; root.cancelAnimationFrame(cuadro); dibujar(); msg.textContent = 'Tocá a tus ' + k + ' compañeros.'; });
      });
    }
    function tocar(ev) {
      if (etapa !== 'elegir') return;
      const rect = canvas.getBoundingClientRect(), x = ev.clientX - rect.left, y = ev.clientY - rect.top;
      const b = pelotas.find(q => Math.hypot(q.x - x, q.y - y) <= q.r * 1.6);
      if (!b) return;
      if (elegidas.has(b)) elegidas.delete(b); else elegidas.add(b);
      dibujar();
      const k = pelotas.filter(q => q.companero).length;
      if (elegidas.size < k) return;
      etapa = 'revelar';
      const bien = [...elegidas].filter(q => q.companero).length;
      dibujar();
      sentir(bien === k ? 'bien' : 'mal');
      msg.textContent = bien === k ? '¡Los seguiste a todos!' : 'Encontraste ' + bien + ' de ' + k + '.';
      if (practicando) {
        practicando.hechos++;
        if (practicando.hechos >= 1) { const fin = practicando.fin; practicando = null; despues(900, fin); }
        return;
      }
      r.rondas++; r.aciertos += bien; r.posibles += k;
      if (bien === k) { r.perfectas++; velocidad *= 1.12; } else velocidad *= 0.92;
      r.velocidadMaxima = Math.max(r.velocidadMaxima, Math.round(velocidad / p.velocidad * 10) / 10);
      h.marcador(r.aciertos);
      despues(900, ronda);
    }
    canvas.addEventListener('pointerdown', e => { e.preventDefault(); tocar(e); });
    return {
      iniciar() { activo = true; h.marcador(0); ronda(); },
      practica(fin) { practicando = { hechos: 0, fin }; $('practica-texto').textContent = 'Ronda de práctica, más lenta y con 5 pelotas.'; ronda(); },
      terminar() { activo = false; etapa = 'nada'; root.cancelAnimationFrame(cuadro); const out = Object.assign({}, r); out.velocidadMaxima = 'x' + r.velocidadMaxima; return out; },
      /* Para pruebas automáticas. */
      _pelotas: () => pelotas.map(b => ({ x: b.x, y: b.y, companero: b.companero })), _etapa: () => etapa
    };
  }

  function crearJuego(modo, zona, nivel, h) {
    const tipo = MODOS[modo].juego;
    if (tipo === 'reaccion') return crearReaccion(zona, nivel, h);
    if (tipo === 'stroop') return crearStroop(zona, nivel, modo, h);
    if (tipo === 'vision') return crearVision(zona, nivel, h);
    return crearRastreo(zona, nivel, h);
  }

  /* ================================================================== */
  /*  FLUJO: partida suelta, rutina, resultado                           */
  /* ================================================================== */
  let sesion = null;   // { tipo:'suelto'|'rutina', modo, nivel, bloque, marcas:[], desafio }
  let juego = null, reloj = null, finPartida = 0;

  function lineasResultado(modo, r) {
    const tipo = MODOS[modo].juego;
    if (tipo === 'reaccion') return lineasReaccion(r);
    if (tipo === 'stroop') return lineasStroop(r);
    if (tipo === 'vision') return lineasVision(r);
    return lineasRastreo(r);
  }

  function prepararPartida(modo, nivel) {
    const def = MODOS[modo];
    $('intro-titulo').textContent = def.titulo + ' · ' + NIVELES[nivel].nombre;
    $('intro-linea').textContent = sesion.tipo === 'rutina' ? RUTINA[sesion.bloque].linea : def.consigna;
    $('intro-consigna').textContent = sesion.tipo === 'rutina' ? def.consigna : '';
    const primera = !almacen.vistos[modo];
    $('btn-probar').classList.toggle('oculta', !primera);
    $('btn-jugar').textContent = primera ? 'Saltear el ejemplo y jugar' : (sesion.tipo === 'rutina' && sesion.bloque > 0 ? 'Seguir' : 'Jugar');
    $('btn-jugar').classList.toggle('btn-secundario', primera);
    mostrar('pantalla-intro');
  }

  function armarJuego(practica) {
    const modo = sesion.modo, nivel = sesion.nivel, zona = $('zona');
    cancelarTimers(); zona.className = 'zona zona-' + MODOS[modo].juego; zona.innerHTML = '';
    $('hud-titulo').textContent = MODOS[modo].titulo;
    $('hud-marcador').textContent = '';
    $('hud-vidas').textContent = '';
    $('hud-tiempo').textContent = '';
    $('practica-texto').textContent = '';
    $('practica-barra').classList.toggle('oculta', !practica);
    racha(0);
    mostrar('pantalla-juego');
    juego = crearJuego(modo, zona, nivel, {
      marcador: v => { const t = MODOS[modo].juego; $('hud-marcador').textContent = t === 'vision' ? 'Ronda ' + v : t === 'reaccion' ? v + ' pts' : v + ' ✓'; },
      vidas: n => { $('hud-vidas').textContent = '♥'.repeat(Math.max(0, n)) + '♡'.repeat(Math.max(0, 3 - n)); },
      aviso: texto => { const a = $('hud-aviso'); a.textContent = texto; a.classList.add('visible'); despues(1000, () => a.classList.remove('visible')); },
      terminar: () => cerrarPartida()
    });
  }

  function probar() {
    armarJuego(true);
    juego.practica(() => {
      almacen.vistos[sesion.modo] = true; guardarAlmacen();
      $('practica-texto').textContent = '¡Listo! Ahora va en serio.';
      despues(900, jugar);
    });
  }

  function jugar() {
    almacen.vistos[sesion.modo] = true; guardarAlmacen();
    armarJuego(false);
    const def = MODOS[sesion.modo];
    const segundos = sesion.tipo === 'rutina' ? DURACION_BLOQUE_RUTINA : def.duracion;
    /* Cuenta 3-2-1 corta para que nadie arranque perdiendo tiempo. */
    let cuenta = 3;
    const aviso = $('hud-aviso');
    aviso.textContent = cuenta; aviso.classList.add('visible');
    const paso = () => {
      cuenta--;
      if (cuenta > 0) { aviso.textContent = cuenta; despues(650, paso); return; }
      aviso.classList.remove('visible');
      juego.iniciar();
      if (segundos) {
        finPartida = performance.now() + segundos * 1000;
        const tic = () => {
          const resta = Math.max(0, Math.ceil((finPartida - performance.now()) / 1000));
          $('hud-tiempo').textContent = resta + ' s';
          if (resta <= 0) { cerrarPartida(); return; }
          reloj = setTimeout(tic, 250);
        };
        tic();
      } else $('hud-tiempo').textContent = '';
    };
    despues(650, paso);
  }

  function detenerTodo() { clearTimeout(reloj); reloj = null; cancelarTimers(); }

  function cerrarPartida() {
    if (!juego) return;
    detenerTodo();
    const r = juego.terminar(); juego = null;
    const modo = sesion.modo, nivel = sesion.nivel, valor = valorPrincipal(modo, r);
    const registro = registrarMarca(almacen, modo, nivel, valor);
    guardarAlmacen();
    const marca = { modo, nivel, valor, r, registro, lineas: lineasResultado(modo, r) };
    if (sesion.tipo === 'rutina') {
      sesion.marcas.push(marca);
      sesion.bloque++;
      if (sesion.bloque < RUTINA.length) { sesion.modo = RUTINA[sesion.bloque].modo; prepararPartida(sesion.modo, sesion.nivel); return; }
      mostrarFinRutina(); return;
    }
    mostrarResultado(marca);
  }

  function textoValor(modo, valor) {
    const m = MODOS[modo].metrica;
    return Number.isFinite(valor) ? Math.round(valor) + ' ' + m.unidad : '—';
  }

  function tarjetaMarca(marca) {
    const def = MODOS[marca.modo], reg = marca.registro;
    let extra = '';
    if (marca.modo === 'vision-periferica') extra = mapaSectores(marca.r.porSector);
    return '<article class="marca">' +
      '<p class="marca-titulo">' + esc(def.titulo) + '</p>' +
      '<p class="marca-valor">' + esc(textoValor(marca.modo, marca.valor)) + (reg.nuevoRecord ? ' <span class="record">¡Récord!</span>' : '') + '</p>' +
      '<p class="marca-comp comp-' + reg.comparacion.tipo + '">' + esc(reg.comparacion.texto) + '</p>' +
      '<ul>' + marca.lineas.map(l => '<li>' + esc(l) + '</li>').join('') + '</ul>' + extra + '</article>';
  }

  /* Mapa de aciertos alrededor del centro, por zona. */
  function mapaSectores(porSector) {
    const celdas = porSector.map((s, i) => {
      const ang = i * 45 - 90, rad = ang * Math.PI / 180, x = 50 + Math.cos(rad) * 36, y = 50 + Math.sin(rad) * 36;
      const pct = s.total ? s.ok / s.total : null;
      const color = pct === null ? '#2b3f57' : pct >= 0.75 ? '#21d07a' : pct >= 0.4 ? '#ffd23f' : '#ff4b4b';
      return '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="9" fill="' + color + '"></circle>' +
        '<text x="' + x.toFixed(1) + '" y="' + (y + 3).toFixed(1) + '" text-anchor="middle" font-size="7" fill="#06182b">' + (s.total ? s.ok + '/' + s.total : '') + '</text>';
    }).join('');
    return '<figure class="mapa"><svg viewBox="0 0 100 100" role="img" aria-label="Aciertos por zona alrededor del centro">' +
      '<circle cx="50" cy="50" r="5" fill="#59bde9"></circle>' + celdas + '</svg>' +
      '<figcaption>Verde: zona dominada · Amarillo: a medias · Rojo: a practicar · Gris: sin destellos</figcaption></figure>';
  }

  function mostrarResultado(marca) {
    $('resultado-tarjeta').innerHTML = tarjetaMarca(marca);
    const d = sesion.desafio;
    $('resultado-desafio').textContent = '';
    if (d && d.modo === marca.modo && d.nivel === marca.nivel) {
      const gano = esMejor(marca.valor, d.marca, MODOS[marca.modo].metrica.mejorEs);
      $('resultado-desafio').textContent = gano ? '¡Superaste el desafío de ' + textoValor(d.modo, d.marca) + '!' : 'El desafío era ' + textoValor(d.modo, d.marca) + '. ¡Otra y lo pasás!';
    }
    sesion.ultima = marca;
    $('ranking-bloque').classList.remove('oculta');
    $('btn-anotarme').disabled = false;
    mostrar('pantalla-resultado');
    verTabla(marca);
  }

  function mostrarFinRutina() {
    almacen.rutinas = (almacen.rutinas || 0) + 1; guardarAlmacen();
    $('rutina-marcas').innerHTML = sesion.marcas.map(tarjetaMarca).join('');
    $('encuesta').classList.remove('oculta');
    $('encuesta-gracias').textContent = '';
    $('rt-aviso').textContent = '';
    $('btn-rt-anotar').disabled = false;
    sesion.ultima = sesion.marcas[0];
    mostrar('pantalla-rutina');
    modoTablaRutina = RUTINA[0].modo;
    pintarTablaRutina();
  }

  function empezarSuelto(modo, nivel, desafio) {
    sesion = { tipo: 'suelto', modo, nivel, desafio: desafio || null };
    prepararPartida(modo, nivel);
  }

  function empezarRutina() {
    sesion = { tipo: 'rutina', modo: RUTINA[0].modo, nivel: 'calentamiento', bloque: 0, marcas: [] };
    prepararPartida(sesion.modo, sesion.nivel);
  }

  /* ---------------- Semáforo antes de jugar y pausa de calma ---------------- */
  let estadoSemaforo = '';
  function elegirSemaforo(estado) {
    estadoSemaforo = estadoSemaforo === estado ? '' : estado;
    doc.querySelectorAll('[data-semaforo]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.semaforo === estadoSemaforo)));
    const nota = $('semaforo-nota');
    nota.textContent = estadoSemaforo === 'rojo' ? 'Con bronca cuesta enfocar: primero 30 segundos de calma y después jugás.'
      : estadoSemaforo === 'amarillo' ? 'Perfecto para arrancar en Calentamiento: la rutina te ayuda a enfocar.'
      : estadoSemaforo === 'verde' ? '¡A full! Vamos con la rutina.' : '';
    $('btn-rutina').textContent = estadoSemaforo === 'rojo' ? 'Pausa de 30 s y después jugar' : 'Jugar 3 minutos';
  }

  function pausaCalma(despuesDe) {
    mostrar('pantalla-calma');
    let resta = 30;
    const circulo = $('calma-circulo'), texto = $('calma-texto');
    const fases = [['Inhalá', 4000], ['Sostené', 2000], ['Soltá despacio', 6000]];
    let f = 0;
    function fase() {
      if (resta <= 0) return;
      const [t, ms] = fases[f % fases.length]; f++;
      texto.textContent = t;
      circulo.className = 'calma-circulo ' + (t === 'Inhalá' ? 'crece' : t === 'Sostené' ? 'quieto' : 'achica');
      despues(ms, fase);
    }
    function contar() { $('calma-tiempo').textContent = resta + ' s'; if (resta <= 0) { cancelarTimers(); despuesDe(); return; } resta--; despues(1000, contar); }
    fase(); contar();
    $('btn-calma-saltear').onclick = () => { cancelarTimers(); despuesDe(); };
  }

  /* ---------------- Compartir desafío ---------------- */
  function compartir(marca) {
    if (!marca || !Number.isFinite(marca.valor)) return;
    const def = MODOS[marca.modo];
    const url = 'https://ugiccba.com.ar/apps/training/gimnasio.html?desafio=' + encodeURIComponent(marca.modo) + '&nivel=' + marca.nivel + '&marca=' + Math.round(marca.valor);
    const texto = 'Hice ' + textoValor(marca.modo, marca.valor) + ' en ' + def.titulo + ' (' + NIVELES[marca.nivel].nombre + ') en el Gimnasio Mental UGI. ¿Me ganás?';
    if (navigator.share) { navigator.share({ title: 'Gimnasio Mental UGI', text: texto, url }).catch(() => {}); return; }
    root.open('https://wa.me/?text=' + encodeURIComponent(texto + ' ' + url), '_blank', 'noopener,noreferrer');
  }

  /* ---------------- Tabla de posiciones opcional ---------------- */
  function pedirTop(juegoCodigo) {
    return new Promise((resolver, rechazar) => {
      const base = root.UGI && UGI.DATABASE_URL;
      if (!base || base.indexOf('http') !== 0) { rechazar(new Error('sin_url')); return; }
      const cb = '__gmTop' + Math.random().toString(36).slice(2, 9), s = doc.createElement('script');
      const t = setTimeout(() => { limpiar(); rechazar(new Error('timeout')); }, 8000);
      function limpiar() { clearTimeout(t); try { delete root[cb]; } catch (e) { root[cb] = undefined; } s.remove(); }
      root[cb] = datos => { limpiar(); resolver(datos); };
      s.onerror = () => { limpiar(); rechazar(new Error('sin_respuesta')); };
      s.src = base + '?juego=' + encodeURIComponent(juegoCodigo) + '&callback=' + cb;
      doc.body.appendChild(s);
    });
  }

  /* Pinta el top 10 de un modo y nivel en una lista (resultado, fin de rutina o inicio). */
  function pintarTop(modo, nivel, estado, lista) {
    const def = MODOS[modo];
    estado.textContent = 'Cargando la tabla…'; lista.innerHTML = '';
    return pedirTop(codigoJuego(modo, nivel)).then(datos => {
      const top = (datos && Array.isArray(datos.top)) ? datos.top : [];
      if (!top.length) { estado.textContent = def.titulo + ' · ' + NIVELES[nivel].nombre + ': todavía no hay marcas. ¡Podés ser el primero!'; return; }
      estado.textContent = def.titulo + ' · ' + NIVELES[nivel].nombre;
      lista.innerHTML = top.map(f => '<li><b>' + esc(f.puesto) + '.</b> ' + esc(f.jugador) + ' <small>' + esc(f.deporte || '') + '</small> <span>' + esc(textoValor(modo, Number(f.puntos))) + '</span></li>').join('');
    }).catch(() => { estado.textContent = 'No se pudo cargar la tabla ahora. Probá más tarde.'; });
  }

  function verTabla(marca) { return pintarTop(marca.modo, marca.nivel, $('ranking-estado'), $('ranking-lista')); }

  /* Anota una o varias marcas con el mismo nombre. Devuelve true si se enviaron. */
  function anotarMarcas(marcas, campos, aviso) {
    const nombre = root.UGI ? UGI.normalizarNombre($(campos.nombre).value) : '';
    const deporte = $(campos.deporte).value.trim().slice(0, 60);
    if (nombre.length < 3 || !deporte) { aviso.textContent = 'Poné tu nombre y tu deporte para entrar a la tabla.'; return null; }
    if (!$(campos.acepto).checked) { aviso.textContent = 'Marcá que aceptás que tu nombre aparezca abreviado (por ejemplo «Juan M.»).'; return null; }
    const validas = marcas.filter(m => Number.isFinite(m.valor));
    if (!root.UGI || !validas.length) { aviso.textContent = 'Estas marcas no se pueden enviar.'; return null; }
    UGI.setPerfil(nombre, deporte);
    aviso.textContent = 'Anotando…';
    return Promise.all(validas.map(m => {
      const r = m.r;
      return UGI.enviarResultado({
        jugador: nombre, deporte, juego: codigoJuego(m.modo, m.nivel), version: 'gimnasio-2',
        puntos: Math.round(m.valor),
        aciertos: Number.isFinite(r.aciertos) ? r.aciertos : (r.centroOk || 0),
        total: r.respondidos || r.rondas || r.blancos || 0
      });
    })).then(res => {
      const ok = res.every(x => x.ok), guardado = res.every(x => x.ok || x.guardado);
      aviso.textContent = ok ? (validas.length > 1 ? 'Listo: tus ' + validas.length + ' marcas quedaron anotadas.' : 'Listo: tu marca quedó anotada.')
        : guardado ? 'Sin conexión: quedó guardado en el celular y se envía solo cuando vuelvas a tener internet.' : 'No se pudo guardar.';
      return ok;
    });
  }

  function anotarseEnTabla(marca) {
    const envio = anotarMarcas([marca], { nombre: 'ranking-nombre', deporte: 'ranking-deporte', acepto: 'ranking-acepto' }, $('ranking-estado'));
    if (!envio) return;
    $('btn-anotarme').disabled = true;
    envio.then(ok => { if (ok) setTimeout(() => verTabla(marca), 1500); });
  }

  /* Tabla al final de la rutina: una pestaña por bloque, siempre en Calentamiento. */
  let modoTablaRutina = RUTINA[0].modo;
  function pintarTablaRutina() {
    doc.querySelectorAll('[data-rt-modo]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.rtModo === modoTablaRutina)));
    return pintarTop(modoTablaRutina, 'calentamiento', $('rt-estado'), $('rt-lista'));
  }
  function anotarRutina() {
    const envio = anotarMarcas(sesion.marcas, { nombre: 'rt-nombre', deporte: 'rt-deporte', acepto: 'rt-acepto' }, $('rt-aviso'));
    if (!envio) return;
    $('btn-rt-anotar').disabled = true;
    envio.then(ok => { if (ok) setTimeout(pintarTablaRutina, 1500); });
  }

  /* Tablas desde el inicio: elegís juego y nivel. */
  function pintarTablaInicio() {
    return pintarTop($('tabla-modo').value, $('tabla-nivel').value, $('tabla-estado'), $('tabla-lista'));
  }

  /* ---------------- Pregunta anónima del final de la rutina ---------------- */
  function responderEncuesta(si) {
    $('encuesta').classList.add('oculta');
    $('encuesta-gracias').textContent = si ? '¡Genial! Tocá «Otra vuelta».' : 'Gracias por contarlo: nos ayuda a mejorar el gimnasio.';
    almacen.encuesta = almacen.encuesta || { si: 0, no: 0 };
    almacen.encuesta[si ? 'si' : 'no']++; guardarAlmacen();
    /* Anónima: no lleva nombre, sólo la respuesta y cuántas rutinas hizo este dispositivo. */
    if (root.UGI) UGI.enviarResultado({ jugador: 'Anónimo', deporte: '', juego: 'GM_ENCUESTA_RUTINA', version: 'gimnasio-2', puntos: si ? 1 : 0, total: almacen.rutinas || 1 });
  }

  /* ---------------- Inicio: tarjetas de juegos y ajustes ---------------- */
  function pintarJuegos() {
    const grupos = [
      { titulo: 'Reacción', modos: ['reaccion'], clasico: { href: 'reaccion.html', texto: 'Con cámara (clásico, con ranking)' } },
      { titulo: 'Stroop', modos: ['stroop-sprint', 'stroop-supervivencia', 'stroop-cambio'], clasico: { href: 'stroop.html', texto: 'Stroop clásico (con ranking)' } },
      { titulo: 'Visión', modos: ['vision-periferica', 'vision-rastreo'], clasico: { href: 'vision.html', texto: 'Visión clásica (con ranking)' } }
    ];
    $('lista-juegos').innerHTML = grupos.map(g => '<section class="grupo-juego"><h3>' + g.titulo + '</h3>' +
      g.modos.map(m => {
        const def = MODOS[m], rec = Object.keys(NIVELES).map(n => almacen.records && almacen.records[claveMarca(m, n)]).filter(Number.isFinite);
        const mejor = rec.length ? (def.metrica.mejorEs === 'alto' ? Math.max(...rec) : Math.min(...rec)) : null;
        return '<article class="tarjeta-modo"><div><h4>' + esc(def.titulo) + '</h4><p>' + esc(def.sub) + '</p>' +
          (mejor !== null ? '<p class="mini-record">Tu récord: ' + esc(textoValor(m, mejor)) + '</p>' : '') + '</div>' +
          '<div class="niveles" role="group" aria-label="Nivel de ' + esc(def.titulo) + '">' +
          Object.keys(NIVELES).map(n => '<button type="button" class="btn-nivel" data-modo="' + m + '" data-nivel="' + n + '">' + NIVELES[n].nombre + '</button>').join('') +
          '</div></article>';
      }).join('') +
      '<a class="link-clasico" href="' + g.clasico.href + '">' + g.clasico.texto + ' →</a></section>').join('');
    doc.querySelectorAll('#lista-juegos .btn-nivel').forEach(b => b.addEventListener('click', () => empezarSuelto(b.dataset.modo, b.dataset.nivel)));
  }

  function pintarAjustes() {
    ['sonido', 'vibracion', 'simbolos'].forEach(k => { $('aj-' + k).checked = !!almacen.ajustes[k]; });
  }

  function salirAlInicio() {
    detenerTodo();
    if (juego) { juego.terminar(); juego = null; }
    sesion = null;
    pintarJuegos();
    mostrar('pantalla-inicio');
  }

  /* Al cambiar de app se corta la partida: un bloque a medias no compara bien. */
  doc.addEventListener('visibilitychange', () => {
    if (doc.hidden && juego && sesion) {
      detenerTodo(); juego.terminar(); juego = null;
      prepararPartida(sesion.modo, sesion.nivel);
      $('intro-consigna').textContent = 'La partida se cortó porque saliste de la app. Arrancá de nuevo este bloque.';
    }
  });

  doc.addEventListener('keydown', e => {
    if (!juego || !juego.teclas || e.repeat) return;
    const fn = juego.teclas[e.key];
    if (fn) { e.preventDefault(); fn(); }
  });

  function iniciarApp() {
    pintarJuegos(); pintarAjustes();
    doc.querySelectorAll('[data-semaforo]').forEach(b => b.addEventListener('click', () => elegirSemaforo(b.dataset.semaforo)));
    $('btn-rutina').addEventListener('click', () => { if (estadoSemaforo === 'rojo') pausaCalma(empezarRutina); else empezarRutina(); });
    $('btn-probar').addEventListener('click', probar);
    $('btn-jugar').addEventListener('click', jugar);
    $('btn-intro-salir').addEventListener('click', salirAlInicio);
    $('btn-cortar').addEventListener('click', () => { if (juego) cerrarPartida(); });
    $('btn-otra').addEventListener('click', () => empezarSuelto(sesion.modo, sesion.nivel, sesion.desafio));
    $('btn-compartir').addEventListener('click', () => compartir(sesion && sesion.ultima));
    $('btn-resultado-inicio').addEventListener('click', salirAlInicio);
    $('btn-rutina-otra').addEventListener('click', () => { almacen.otraVuelta = (almacen.otraVuelta || 0) + 1; guardarAlmacen(); empezarRutina(); });
    $('btn-rutina-compartir').addEventListener('click', () => compartir(sesion && sesion.ultima));
    $('btn-rutina-inicio').addEventListener('click', salirAlInicio);
    $('btn-encuesta-si').addEventListener('click', () => responderEncuesta(true));
    $('btn-encuesta-no').addEventListener('click', () => responderEncuesta(false));
    $('btn-ver-tabla').addEventListener('click', () => verTabla(sesion.ultima));
    $('btn-rt-anotar').addEventListener('click', anotarRutina);
    doc.querySelectorAll('[data-rt-modo]').forEach(b => b.addEventListener('click', () => { modoTablaRutina = b.dataset.rtModo; pintarTablaRutina(); }));
    $('tabla-modo').innerHTML = Object.keys(MODOS).map(m => '<option value="' + m + '">' + esc(MODOS[m].titulo) + '</option>').join('');
    $('tabla-nivel').innerHTML = Object.keys(NIVELES).map(n => '<option value="' + n + '">' + NIVELES[n].nombre + '</option>').join('');
    $('tabla-modo').addEventListener('change', pintarTablaInicio);
    $('tabla-nivel').addEventListener('change', pintarTablaInicio);
    $('tablas-inicio').addEventListener('toggle', () => { if ($('tablas-inicio').open) pintarTablaInicio(); });
    $('btn-anotarme').addEventListener('click', () => anotarseEnTabla(sesion.ultima));
    ['sonido', 'vibracion', 'simbolos'].forEach(k => $('aj-' + k).addEventListener('change', e => { almacen.ajustes[k] = e.target.checked; guardarAlmacen(); }));
    if (root.UGI) { const pf = UGI.getPerfil(); ['ranking', 'rt'].forEach(p => { $(p + '-nombre').value = pf.nombre || ''; $(p + '-deporte').value = pf.deporte || ''; }); }

    const desafio = leerDesafio(root.location.search);
    if (desafio) {
      const def = MODOS[desafio.modo];
      $('desafio-banner').classList.remove('oculta');
      $('desafio-texto').textContent = 'Te desafiaron en ' + def.titulo + ' (' + NIVELES[desafio.nivel].nombre + '): marca a superar ' + textoValor(desafio.modo, desafio.marca) + '.';
      $('btn-desafio').addEventListener('click', () => empezarSuelto(desafio.modo, desafio.nivel, desafio));
    }
    if (/[?&]rutina=1\b/.test(root.location.search)) empezarRutina();
    else mostrar('pantalla-inicio');
  }

  root.__gimnasio = {
    estado: () => ({ sesion, juego, almacen }),
    juegoActual: () => juego,
    cerrar: () => cerrarPartida()
  };

  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', iniciarApp); else iniciarApp();
})(typeof window !== 'undefined' ? window : globalThis);
