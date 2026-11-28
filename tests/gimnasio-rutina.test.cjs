// Núcleo de apps/training/gimnasio.js (sin DOM) y tablas GM_ de apps-script/Codigo.gs.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const G = require('../apps/training/gimnasio.js');

test('mediana y rango central', () => {
  assert.equal(G.mediana([3, 1, 2]), 2);
  assert.equal(G.mediana([4, 1, 3, 2]), 2.5);
  assert.equal(G.mediana([]), null);
  assert.equal(G.rangoCentral([1, 2, 3]), null);
  assert.deepEqual(G.rangoCentral([200, 240, 260, 280, 400]), [240, 280]);
});

test('compara contra la mediana de las últimas 5 y no contra un intento suelto', () => {
  const puntos = G.MODOS.reaccion.metrica, ms = G.MODOS['vision-periferica'].metrica;
  assert.equal(G.comparar([], 50, puntos).tipo, 'primera');
  assert.equal(G.comparar([100, 100, 100], 102, puntos).tipo, 'igual');
  assert.equal(G.comparar([10, 100, 100, 100, 100, 100], 130, puntos).tipo, 'mejor');
  assert.equal(G.comparar([300, 300, 300], 250, ms).tipo, 'mejor');
  assert.equal(G.comparar([300, 300, 300], 360, ms).tipo, 'peor');
  assert.match(G.comparar([300, 300], 250, ms).texto, /50 ms menos/);
  assert.equal(G.comparar([300], NaN, ms).tipo, 'sin-dato');
});

test('el récord se guarda por modo y nivel; la primera partida no cuenta como récord nuevo', () => {
  const almacen = {};
  assert.equal(G.registrarMarca(almacen, 'stroop-sprint', 'partido', 20).nuevoRecord, false);
  assert.equal(G.registrarMarca(almacen, 'stroop-sprint', 'partido', 25).nuevoRecord, true);
  assert.equal(G.registrarMarca(almacen, 'stroop-sprint', 'partido', 22).nuevoRecord, false);
  assert.equal(almacen.records['stroop-sprint|partido'], 25);
  G.registrarMarca(almacen, 'vision-periferica', 'partido', 300);
  assert.equal(G.registrarMarca(almacen, 'vision-periferica', 'partido', 250).nuevoRecord, true);
  for (let i = 0; i < 30; i++) G.registrarMarca(almacen, 'reaccion', 'presion', i);
  assert.equal(almacen.historial['reaccion|presion'].length, 20);
});

test('la escalera de Visión se mantiene entre 40 y 900 ms', () => {
  assert.equal(G.siguienteDuracion(400, true), 340);
  assert.equal(G.siguienteDuracion(400, false), 480);
  assert.equal(G.siguienteDuracion(45, true), 40);
  assert.equal(G.siguienteDuracion(850, false), 900);
});

test('Stroop respeta la proporción de palabras con trampa y la regla vigente', () => {
  let semilla = 7; const rng = () => (semilla = (semilla * 16807) % 2147483647) / 2147483647;
  let congruentes = 0, previas = [];
  for (let i = 0; i < 2000; i++) {
    const e = G.ensayoStroop(rng, 0.25, previas);
    if (previas.length === 2) assert.ok(!(previas[0] === e.tinta && previas[1] === e.tinta));
    previas = [e.tinta].concat(previas).slice(0, 2);
    if (e.congruente) congruentes++;
    assert.equal(G.respuestaCorrecta(e, 'tinta'), e.tinta);
    assert.equal(G.respuestaCorrecta(e, 'palabra'), e.palabra);
  }
  assert.ok(congruentes > 400 && congruentes < 600, congruentes);
});

test('resultados en criollo', () => {
  const reac = G.lineasReaccion({ aciertos: 8, blancos: 10, omisiones: 2, senuelos: 3, senuelosTocados: 1, ladoEquivocado: 0, tiempos: [250, 260, 270, 300, 320] });
  assert.match(reac.join(' '), /Tocaste 8 de 10.*dejaste pasar 2/);
  assert.match(reac.join(' '), /La mitad de tus aciertos estuvo entre \d+ y \d+ ms/);
  const st = G.lineasStroop({ respondidos: 20, aciertos: 18, incongruentes: 12, aciertosIncongruentes: 9, tiemposCongruentes: [600, 620], tiemposIncongruentes: [690, 700], cambios: 0 });
  assert.match(st.join(' '), /Con distracción tardaste 85 ms más y acertaste 9 de 12/);
});

test('el desafío por enlace sólo acepta modos, niveles y marcas válidas', () => {
  assert.deepEqual(G.leerDesafio('?desafio=reaccion&nivel=presion&marca=248'), { modo: 'reaccion', nivel: 'presion', marca: 248 });
  assert.equal(G.leerDesafio('?desafio=hack&marca=1'), null);
  assert.equal(G.leerDesafio('?desafio=reaccion&nivel=extremo&marca=1'), null);
  assert.equal(G.leerDesafio('?desafio=reaccion&marca=-5'), null);
  assert.equal(G.leerDesafio('?desafio=reaccion&marca=abc'), null);
  assert.equal(G.codigoJuego('vision-periferica', 'partido'), 'GM_VISION_PERIFERICA_PARTIDO');
});

test('la rutina son tres bloques de 60 segundos: Reacción, Stroop Sprint y Visión', () => {
  assert.deepEqual(G.RUTINA.map(b => b.modo), ['reaccion', 'stroop-sprint', 'vision-periferica']);
  assert.equal(G.DURACION_BLOQUE_RUTINA, 60);
});

test('servidor: cada modo GM tiene su tabla y la encuesta anónima nunca entra', () => {
  const c = {}; vm.runInNewContext(fs.readFileSync('apps-script/Codigo.gs', 'utf8'), c);
  const enc = ['jugador', 'juego', 'puntos', 'deporte', 'fecha'];
  c.obtenerHoja = () => ({ getLastRow: () => 9, getDataRange: () => ({ getValues: () => [enc,
    ['Ana Pérez', 'GM_REACCION_PARTIDO', 120, 'Hockey', ''],
    ['Ana Pérez', 'GM_REACCION_PARTIDO', 150, 'Hockey', ''],
    ['Bruno Díaz', 'GM_REACCION_PARTIDO', 140, 'Rugby', ''],
    ['Caro Ruiz', 'GM_REACCION_PRESION', 300, 'Vóley', ''],
    ['Anónimo', 'GM_ENCUESTA_RUTINA', 1, '', ''],
    ['Dani Gómez', 'GM_VISION_PERIFERICA_PARTIDO', 180, 'Tenis', ''],
    ['Eli Sosa', 'GM_VISION_PERIFERICA_PARTIDO', 120, 'Tenis', ''],
    ['Fede Paz', 'REACCION', 999, 'Fútbol', '']
  ] }) });
  const top = c.topDiez('GM_REACCION_PARTIDO');
  assert.equal(JSON.stringify(top.map(f => [f.jugador, f.puntos])), JSON.stringify([['Ana P.', 150], ['Bruno D.', 140]]));
  assert.equal(c.topDiez('GM_VISION_PERIFERICA_PARTIDO').map(f => f.puntos).join(), '120,180');
  assert.equal(c.topDiez('GM_ENCUESTA_RUTINA').length, 0);
  assert.ok(!c.topDiez('REACCION').some(f => f.jugador.startsWith('Ana')));
});
