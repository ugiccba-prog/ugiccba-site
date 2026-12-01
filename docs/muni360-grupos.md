# Muni360 · Equipos y grupos con identidad permanente

Objetivo: que cada Coordinación organice los equipos/grupos y tiras de sus actividades desde el Google Sheets oficial, y que los cambios se revisen y apliquen en Muni360. Dirección UGI administra todas las actividades. Los profes siguen tomando asistencia y evaluando sólo en sus grupos activos asignados.

Estado al 01/12/2026. Piloto activo en la planilla oficial de Colonia.

El 01/12/2026, a las 10:56 de Buenos Aires, la planilla oficial de Colonia tenía 500 filas con los dos desplegables activos. Supabase recibió los 16 grupos con sus identificadores y nombres correspondientes, y leyó 286 filas de padrón. Las otras actividades tenían cero listas de Equipos recibidas. Las 25 lecturas de padrón estaban vigentes y la cola de proyección estaba vacía. La validación en producción cubrió la sincronización y las listas. Los cambios de grupo y la recuperación de asistencia se probaron con datos ficticios.

## Decisiones vigentes

| Tema | Decisión |
|---|---|
| Identidad | Cada par **Equipo/Grupo + Tira/Subgrupo** de una actividad es un grupo con ID permanente (`mc_private.grupos.id`). Renombrar no crea otro grupo. |
| Nombres | Únicos dentro de la actividad, sin distinguir mayúsculas, tildes, espacios ni signos (`Sub-13` = `sub 13`). Incluye los archivados. Actividades distintas son independientes. Tira vacía = `General`. |
| Dónde se organizan | En la pestaña **Equipos** de la planilla oficial. Los cambios se ven y se aplican en Muni360 con **Revisar padrón desde Sheets**, junto con el padrón, en una sola confirmación. No hay API ni botones nuevos para crear, renombrar o archivar. |
| Borrado | Nunca. Se archivan. Una fila borrada de Equipos se restaura con un aviso. |
| Archivar | Sólo si no quedan personas activas: se descarta con error, o pide confirmar las bajas si las personas salieron de CargaPadron. |
| Asignaciones de profes | Guardan el ID. Al archivar quedan en pausa; al reactivar vuelven. |
| Historial | Cada fila guarda `grupoId`. Las listas de trabajo muestran el nombre vigente. Cada asistencia o evaluación guarda en `nombreRegistro` el nombre con que se tomó, si después se renombró el grupo. |
| Grupos durante el año | Duran entre temporadas; se archivan y se reactivan. |
| Unir grupos | Más adelante (columna `unido_a` reservada). |

## Circuito

1. **Equipos** (Coordinación). Columnas `Equipo/Grupo | Tira/Subgrupo | Estado | Avisos | ID`:
   - `Estado` (Activo/Archivado) es un desplegable.
   - `Avisos` e `ID` (oculta) los escribe el puente y están protegidas.
   - Una fila nueva recibe un ID nuevo.
   - Una fila copiada con su ID oculto se toma como grupo nuevo, salvo la que conserva el nombre registrado.
   - Una fila reescrita a mano con el nombre de un grupo que falta en la hoja recupera su ID.
2. **CargaPadron** (Coordinación). `Equipo/Grupo` es un desplegable con los grupos activos de Equipos. `Tira/Subgrupo` es un desplegable con las tiras activas del grupo elegido en esa fila.
   - Las listas salen de una hoja oculta y protegida (`_ListasMuni360`) con fórmulas, así que siguen los cambios de Equipos sin esperar al puente.
   - La columna `Estado` avisa:
     - si la fila usa un nombre anterior (se toma como el mismo grupo);
     - si el grupo está archivado;
     - si el grupo no está en Equipos.
3. **Puente** (cada 5 minutos):
   - Lee el catálogo (`mc_worker_grupos`).
   - Lee Equipos (escribe IDs y avisos, restaura filas) y la envía (`mc_worker_equipos`).
   - Después lee CargaPadron. Un cambio en Equipos invalida la revisión que estuviera abierta.
4. **Revisar padrón desde Sheets** (Coordinación de esa actividad o Dirección UGI). Muestra en una sola ventana:
   - grupos nuevos, cambios de nombre, archivos, reactivaciones y errores de Equipos;
   - filas con nombre anterior, altas, cambios de grupo, reactivaciones, correcciones, errores y bajas propuestas.
5. **Aplicar.** Una transacción aplica primero los grupos y después el padrón:
   - renombra y actualiza las etiquetas de la temporada vigente;
   - traslada las versiones del nombre anterior al nuevo;
   - actualiza asignaciones, inscripciones, alertas y cuestionarios;
   - aplica el padrón y comprueba los archivos.

   Si algo falla, no se aplica nada.

## Resultados de los puntos de revisión del PR #25

### 1. Renombre con CargaPadron en el nombre anterior

Prueba: `grupos.test.mjs` → «renombre «Sub-13 · A» → «Sub-13 · Azul» con CargaPadron todavía en el nombre anterior».

- Antes CargaPadron podía tomar el nombre anterior como un grupo nuevo. Ahora el nombre anterior se resuelve al **mismo grupoId**:
  - la revisión lo lista en «Filas con el nombre anterior» y la planilla pide actualizar la fila;
  - no se crea otro grupo (la cantidad de grupos no cambia);
  - no hay movimientos ni altas, y no se registran `MOVIMIENTO` en las inscripciones.
- Con la planilla todavía en el nombre anterior, una segunda revisión no propone cambios.
- **Intercambio de nombres en la misma revisión** (A↔B). Una fila que, si no se actualiza, movería a la persona al otro grupo se frena con «cambió de equipo/grupo en esta revisión. Elegí de nuevo…». Con las filas actualizadas, se aplica sin mover a nadie y con los IDs intactos.
- Con la pestaña Equipos activa, un nombre que no está en Equipos es un error de fila. Ya no se crea un grupo implícito.

### 2. Asistencia pendiente sin conexión

- **Renombre sin cambios de plantel** (prueba de servidor «cargas sin conexión hechas con el nombre anterior…»):
  - la asistencia y la evaluación hechas con «Sub-13 · A» se guardan solas al reconectar, en el mismo grupo;
  - el reintento con el mismo identificador devuelve el mismo comprobante;
  - las versiones se trasladaron al nombre nuevo, así que no hay conflicto de revisión.
- **Renombre + una persona movida en la misma revisión** (recorrido en navegador `grupos-browser.cjs`, Colonia):
  - el primer reintento automático se frena por el control existente «El plantel cambió»;
  - **Revisar pendiente** adapta la lista al grupo vigente: conserva las marcas de quienes siguen y saca a quien se fue;
  - se guarda sin volver a cargarla.

  Si llegara alguien nuevo al grupo, el mensaje dice a quién falta marcar.
- Las cargas nuevas incluyen `grupoId`. Las que no lo tienen (hechas con la versión anterior del portal) se resuelven por el nombre anterior o por las personas de la lista.

### 3. Historial

- Las listas de trabajo (padrón, asistencia, evaluaciones, asignaciones, alertas, cuestionarios) muestran el nombre nuevo.
- Cada asistencia o evaluación previa al renombre guarda `nombreRegistro: {categoria, equipo}`.
- En Sheets, `Asistencia`, `Evaluaciones`, `HistorialAsistencia` e `HistorialEvaluaciones` suman la columna **Nombre al registrar**.
- Las temporadas archivadas conservan el nombre de su momento.
- Cambios registra cada revisión con el detalle de grupos (`despues.grupos`).
- Las pestañas `Asist · …` se identifican con el metadato `muni360.grupoId`:
  - un renombre cambia el título de la misma pestaña, en el lugar;
  - las pestañas existentes sin ID se marcan en la primera pasada;
  - si el título nuevo lo ocupa una pestaña vieja sin ID, esa se aparta como «… · anterior».

  Prueba: `equipos-bridge.test.cjs`.

### 4. Migración y revisión previa con la misma regla

- `031_grupos.sql` tiene un bloque `<revision>` con las funciones de normalización, `grupos_pares()` y `grupos_revision()`.
- `scripts/build-grupos-revision.cjs` genera `server/supabase/tools/grupos-031-revision.sql`, que crea esas mismas funciones como temporales (`pg_temp`) y no modifica nada. Una prueba falla si el archivo queda desactualizado.
- La revisión muestra:
  - `uniones`: nombres que se juntan, con personas activas por grafía;
  - `conflictos`: asistencias o evaluaciones del mismo día que chocarían;
  - `personasRepetidas`: la misma persona en dos grafías;
  - `posiblesDuplicados`: el mismo nombre con IDs distintos;
  - `grupos`: lo que se va a crear, con su estado;
  - `bloquea`: si la migración se detendría.
- La migración llama a la misma revisión y se detiene si `bloquea` es verdadero.
- Prueba: la revisión previa detecta `«Sub-13 · A»` = `«sub 13 · a»` = `«Sub_13 · A»` (la consulta anterior con `lower(btrim())` no lo hacía). Los grupos creados por la migración coinciden exactamente con lo que mostró la revisión.

### 5. Hallazgo durante la vista previa: fórmulas en planillas es_AR

En la planilla real, con configuración regional es_AR, las fórmulas con `,` dan `#ERROR!`: Sheets usa `;` como separador de argumentos. El puente ahora elige el separador según la configuración regional de la planilla, comprueba el resultado y, si da error, reescribe con el otro.

**Verificado el 01/12/2026 en Google Sheets con configuración es_AR.** En la [pestaña ficticia de prueba](https://docs.google.com/spreadsheets/d/1t5t4SmM-FTRb2B268qJOQucaPrjKzhQlFURoJff2L8U/edit#gid=141207), Google rechazó la regla con comas (HTTP 400). Con punto y coma resaltó ambas filas con el mismo DNI y dejó en blanco el fondo del DNI único. El puente elige el separador según la región. Al preparar la planilla del piloto instala o actualiza la regla.

## Vista previa

- **Planilla ficticia de Colonia** (en la cuenta propietaria, sólo datos ficticios): [Muni360 · Vista previa Colonia · Equipos](https://docs.google.com/spreadsheets/d/1t5t4SmM-FTRb2B268qJOQucaPrjKzhQlFURoJff2L8U/edit).
  - Pestañas Equipos, CargaPadron y `_ListasMuni360` (oculta), con desplegables, protecciones, IDs y avisos generados por el código del puente (`Equipos.gs`, `CargaPadron.gs`).
  - Tiene 20 filas con validación en lugar de 500 para poder crearla desde el conector.
  - El conector no acepta máscaras de campos con paréntesis, así que se envió la máscara equivalente.
- **Muni360** (portal real, base en memoria, Google simulado): `server/supabase/tests/grupos-browser.cjs`. Capturas en [`docs/muni360-grupos/`](muni360-grupos/):

| Captura | Qué muestra |
|---|---|
| `01-profe-sin-conexion-mini-a.png` | Profe sin conexión toma lista en «Mini · A» |
| `02-revision-padron-y-equipos.png` | Revisión: grupo nuevo, dos renombres, fila con nombre anterior, alta y cambio de grupo |
| `03-padron-aplicado.png` | Dirección después de aplicar |
| `04-profe-pendiente-plantel-cambio.png` | Al reconectar: «El plantel cambió» (Pedro pasó a otro grupo) |
| `05-profe-reconectado.png` | Después de «Revisar pendiente»: lista guardada; el Profe ve «6 y 7 años · A/B» |

## Qué cambió en el código

| Archivo | Cambio |
|---|---|
| `server/supabase/sql/031_grupos.sql` | Bloque `<revision>`; tablas `grupos` y `grupos_historial` (sin borrado); migración idempotente que usa la revisión; catálogo con nombres anteriores; `mc_grupos` sólo consulta; `staging.equipos`, `mc_worker_equipos` y `mc_worker_grupos`; `grupos_aplicar` (altas, renombres en dos pasos, archivos, reactivaciones, traslado de versiones) dentro de `commit_snapshot`; asignaciones por ID; respaldos y restauración con grupos |
| `functions/muni360/domain.mjs` | `planGrupos`, `planRevision`, `aplicarRenombres`, `catalogoResolver`; nombres anteriores, grupos fuera de Equipos, intercambio ambiguo, archivos inviables; `nombreRegistro` |
| `functions/muni360/core.mjs` | Equipos en la revisión y en la aplicación; operaciones de grupos y traslado de versiones; cargas con nombre anterior o `grupoId`; `/api/grupos/list` |
| `functions/muni360/policy.mjs` | Asignaciones por ID; en pausa si el grupo está archivado |
| `tools/Equipos.gs` (nuevo), `CargaPadron.gs`, `AsistenciaHorizontal.gs`, `SheetsInstitucional.gs`, `SheetsCompleto.gs` | Pestaña Equipos, listas dependientes, avisos, pestañas `Asist · …` por ID, columna «Nombre al registrar» |
| `assets/scripts/muni360-sync.js`, `muni360-portal-comun.js`, `apps/muni360/source/portal/index.html` | `grupoId` en la asistencia; «Revisar pendiente» adapta la lista al grupo vigente; la revisión del padrón muestra los cambios de Equipos |
| `scripts/build-grupos-revision.cjs`, `tools/grupos-031-revision.sql` | Revisión previa generada desde la migración |
| Pruebas | `grupos.test.mjs` (14), `equipos-bridge.test.cjs` (7), `grupos-browser.cjs` (recorrido), ajustes en `carga-padron.test.cjs` y `maintenance.test.mjs`; CI corre `grupos-browser.cjs` |

## Verificación (01/12/2026)

- `test:server`: **154/154**.
- `check:server:browser`: `browser-flow.cjs` y `grupos-browser.cjs` aprobados.
- `test:muni360`: **223/223**.
- `test:mental`: **15/15**.
- `lint:js` y `lint:css`: sin errores.
- `check:muni360-public`: 39 archivos.
- `build-grupos-revision.cjs --check`: aprobado.
- No se corrió `check:muni360-visual`. Cambió el contenido de la ventana de revisión del padrón, y esa ventana no está en las capturas de referencia.

## Ensayo deportivo en Google Sheets · 01/12/2026

En la [planilla independiente de ensayo](https://docs.google.com/spreadsheets/d/1Do6kKAPz2BLBo_z_Z7tiZnnlvl_Wmb0zDpHamlmUvbs/edit) se probaron tres categorías ficticias con los desplegables de la vista previa. Mini ofreció A y B. Infantil ofreció Azul y excluyó Roja, archivada. Juvenil ofreció General cuando la tira estaba vacía. Al cambiar la primera fila de Mini a Infantil, la lista de tiras de esa misma fila pasó de A/B a Azul. Se comprobó el resultado leyendo las celdas calculadas de Google Sheets.

En el código publicado pasaron las 13 pruebas de Equipos y CargaPadron y las 14 del servidor específicas de grupos. La consulta agregada de las planillas oficiales encontró cero filas de CargaPadron en las actividades deportivas. Hockey sobre Patines Caballeros tenía un grupo activo registrado. Para comprobar un deporte en producción con múltiples categorías y tiras hace falta una estructura vigente confirmada por su Coordinación. Colonia continúa como única actividad habilitada.

## Ensayo completo de un deporte con datos inventados · 01/12/2026

Recorrido reproducible: `server/supabase/tests/deporte-browser.cjs`. Forma parte de `npm run check:server:browser` y del CI.

Usa el portal real de Deportes, la base en memoria con las migraciones 001–032, Google simulado y el código publicado del puente (`SheetsInstitucional.gs`: `filasEquiposUGI`, `filasCargaPadronUGI`, `tablasAsistenciaHorizontalUGI`, `pestanasAsistPorGrupoUGI`) más las RPC reales del trabajador. Todas las personas son inventadas («Ficticio Abril», «Ensayo Gael»…), sin DNI.

| Paso | Qué se hizo | Resultado |
|---|---|---|
| 0 | Deporte sin Equipos habilitado | El puente sólo envía el padrón; no crea la pestaña |
| 1 | Dirección habilita Equipos (032) | La pestaña aparece con los grupos que ya existían (Mini · A, Mini · B) |
| 2 | Coordinación arma 5 categorías y 8 tiras y carga 42 personas; Dirección revisa, vincula 3 identidades existentes desde la misma ventana y aplica | 8 grupos, 45 personas activas en el grupo correcto |
| 3 | El Profe (Mini · A/B + Infantil · Roja) toma lista sin conexión en Infantil · Roja | Queda pendiente en el dispositivo |
| 4 | Temporada: Roja → Verde (una fila de CargaPadron queda con el nombre anterior), tira nueva Mini · C con 3 pases, Primera archivada (un pase a Juveniles · A y una baja), un alta y una fila con «Sub 20», que no existe | Primera revisión: la fila «Sub 20» es error y el archivo de Primera se frena con un mensaje que indica corregir esa fila para poder confirmar la baja. Con la fila corregida: 1 grupo nuevo, 1 renombre, 1 archivo con baja confirmada, 4 pases y 2 altas. Roja y Verde tienen el mismo ID; la baja queda inactiva y conserva su historial; 46 personas activas en 8 grupos activos |
| 5 | El Profe vuelve a tener conexión | La lista se guardó sola en Infantil · Verde (mismo grupoId), con «nombre al registrar» Infantil · Roja; el Profe ve Infantil → Verde |
| 6 | Vistas de Sheets | La pestaña «Asist · Infantil · Roja» se renombra en el lugar a «Asist · Infantil · Verde»; la columna «Nombre al registrar» muestra «Infantil · Roja». Historial de grupos: 9 altas, 1 renombre, 1 archivo |

Mejora que salió del ensayo: cuando una fila con error impide proponer bajas, el archivo de una categoría ahora explica que hay que corregir esa fila para poder confirmar la baja. Antes sólo decía «pasalas a otro equipo/grupo».

Capturas en [`docs/muni360-grupos/`](muni360-grupos/): `deporte-01` a `deporte-05`.

## Habilitar Equipos en otra actividad (migración 032)

**Estado al 01/12/2026, 12:30 ART:**
- [PR #26](https://github.com/ugiccba-prog/ugiccba-site/pull/26) integrado en `main` (`1b4ee9b`), con CI en verde (incluye los tres recorridos en navegador).
- Migración `muni360_equipos_habilitados_032` aplicada en producción (versión `20261201152106`). Antes se comprobó: cero borrados pendientes, modo `ready`, cola de proyección vacía y la Edge Function v31 publicada idéntica a `main` (11/11 archivos).
- Después se comprobó:
  - Colonia habilitada y las otras 24 actividades no.
  - Permisos de las funciones nuevas correctos.
  - Colonia conserva sus 16 grupos.
  - La primera pasada del puente publicado después de la migración (15:26 UTC) sincronizó Colonia (286 filas, 16 grupos) y Hockey sobre Patines Caballeros sin Equipos.

La publicación del puente y de la función se completó el 01/12/2026. La verificación de ambos componentes se detalla más abajo.

La habilitación quedó como un dato de la base:

- `032_equipos_habilitados.sql` agrega `mc_private.activities.equipos_habilitado` (Colonia queda en `true`) y la función `mc_worker_grupos_config`, que devuelve `{habilitado, grupos}`.
- Una actividad deshabilitada no recibe filas de Equipos, y la revisión del padrón no usa filas que hubieran quedado de una habilitación anterior.
- El respaldo guarda la habilitación y la restauración la recupera.
- El puente consulta `mc_worker_grupos_config`. Si la base no tiene 032, vuelve a la regla anterior (sólo Colonia). El puente publicado hoy sigue funcionando con 032, porque Colonia queda habilitada. Se puede publicar en cualquier orden.

Pruebas:
- `grupos.test.mjs`: deshabilitada / habilitada.
- `equipos-bridge.test.cjs`: con y sin 032.
- `maintenance.test.mjs`: la habilitación pasa por el respaldo y la restauración.

Total: `test:server` 156/156 y los dos recorridos en navegador.

### Puente publicado · 01/12/2026, 14:28 ART

- **Puente:** `clasp push` de `SheetsInstitucional.gs` de `main` (`bd10c9a`). Antes se descargó el proyecto: la versión publicada era la de `5fb7758` y la única diferencia con `main` era la lectura de `mc_worker_grupos_config`. Se cambió sólo ese archivo (los otros 10 quedaron iguales). La descarga posterior coincide byte a byte con `main` (SHA-256 `06b2a90fd1446ed0c419fa2cd3d97fe248abbc20370bb87efc1d6e99d0779026`).
- **Sincronización (14:43 ART):** 25/25 lecturas listas y recientes, proyección sin pendientes. Colonia: `ready=true`, 286 filas, 16 equipos, única actividad habilitada.
- **Observación:** a las 14:35 Básquet Damas (sin filas) figuraba `ready=false` y sin refrescar desde antes de publicar el puente, estado compatible con un error de lectura en una pasada. A las 14:43 estaba otra vez lista. No se pudo leer el registro de Apps Script, así que la causa no está confirmada.
- **Registros de la función:** sin errores después de la publicación, pero tampoco hubo llamadas desde las 12:38 ART. Los últimos errores (3, con HTTP 401) son de las 07:50 ART. El puente consulta la base directamente, no la función.
- **Función publicada a las 14:49 ART.** Supabase recibió directamente los 11 archivos del commit `bd10c9a` por el conector autenticado. La descarga de `muni360` v32, activa con `verify_jwt: false` y autenticación propia de Firebase, coincidió byte a byte con los 11 archivos de Git, incluidos los finales de línea. El único cambio respecto de la v31 es un mensaje de revisión en `domain.mjs`.
- **Primer uso verificado a las 14:50 ART.** Una consulta pública de sólo lectura a la cartelera respondió HTTP 200 con `ok: true`. Supabase registró el arranque y el HTTP 200 de la v32, sin errores en esa ventana. Después se comprobaron 25/25 lecturas recientes, cero proyecciones pendientes y sólo Colonia habilitada.
- **Pruebas de la versión publicada.** GitHub Actions aprobó la suite del servidor y los recorridos de navegador general, de grupos y de deporte. El código probado en `1b4ee9b` es el mismo que se publicó desde `bd10c9a`. Los cambios entre ambos commits son de documentación. [Ejecución de CI](https://github.com/ugiccba-prog/ugiccba-site/actions/runs/46677897319).
- **Pruebas sobre `main` en Windows:** `test:server` 155/156; la restante («la revisión previa generada está al día») falla porque arma la ruta con `URL.pathname`, y `build-grupos-revision.cjs --check` corrido directo pasa. `grupos-browser.cjs` y `deporte-browser.cjs` pasan. `browser-flow.cjs` falla en la línea 156 (comprueba que el diálogo de alta esté cerrado antes de que termine de cerrarse).
- **Después, con el [PR #29](https://github.com/ugiccba-prog/ugiccba-site/pull/29):** se corrigieron esas dos fallas de Windows. La v33 de `muni360` (15:29 ART, `2e73248`) y el puente con el mismo commit están publicados y verificados. [Estado final](muni360-continuidad.md#cierre-del-01122026--todo-publicado).

No se habilitó ningún deporte.

Para sumar un deporte, una vez aplicada 032 y publicado el puente nuevo:

1. Confirmar con su Coordinación la estructura vigente (categorías y tiras, sin datos de jugadores).
2. Correr `update mc_private.activities set equipos_habilitado=true where name='<actividad>';`
3. Esperar la pasada del puente (hasta 5 minutos). Crea la pestaña Equipos con los grupos existentes y los desplegables.
4. Coordinación completa Equipos. Revisar en Muni360 con **Revisar padrón desde Sheets**.

Para deshabilitar, poner `false`: la planilla conserva la pestaña, pero Muni360 deja de usarla.

## Etapas

| # | Etapa | Estado |
|---|---|---|
| 1 | Identidad permanente, estructura, permisos e historial | Publicada |
| 2 | Pestaña Equipos y desplegables dependientes | Publicada; vista previa en planilla ficticia |
| 3 | Integración con la revisión y aplicación del padrón | Publicada |
| 4 | Pruebas completas con Colonia | Sincronización y desplegables verificados en la planilla oficial. Renombre y asistencia validados con datos ficticios |
| 5 | Deporte con varias categorías y tiras | Pruebas de servidor y ensayo deportivo en Google Sheets completados. Pendiente la validación con categorías y tiras oficiales |
| 6 | Las 25 actividades | Pendiente |

## Despliegue del 01/12/2026

El [PR #25](https://github.com/ugiccba-prog/ugiccba-site/pull/25) se integró a `main` en `f28be7e`. La revisión previa encontró 18 grupos, cero conflictos, cero posibles duplicados y cero borrados pendientes. Se aplicó `muni360_grupos_031`. Los 11 archivos de la función `muni360` v31 coincidieron con la rama al descargarlos. La función temporal volvió a responder 410 desde su código. Se actualizó el puente institucional por clasp y se verificó por hash tras descargarlo. El HTML público de Colonia coincidió por SHA-256 con el repositorio.

### Procedimiento de referencia

1. Correr `server/supabase/tools/grupos-031-revision.sql` en el editor SQL de Supabase (sólo lectura) y revisar `bloquea`, `conflictos`, `personasRepetidas` y `uniones`.
2. Confirmar que no haya un borrado de prueba pendiente.
3. Aplicar `031_grupos.sql` (una transacción; si la revisión bloquea, no cambia nada).
4. Desplegar la Edge Function `muni360` (v31) con el procedimiento de `AGENTS.md`.
5. Actualizar Apps Script institucional con `SheetsInstitucional.gs`. La preparación de Equipos y los desplegables se habilita únicamente para Colonia. Las otras actividades siguen enviando su padrón. La migración 031 y la publicación del portal tienen alcance general. Antes de ampliar a un deporte, revisar el resultado del piloto real y habilitar esa actividad expresamente.
6. Publicar el portal (integrar a `main`).
7. Piloto con Colonia y después con un deporte con varias categorías y tiras.

Compatibilidad comprobada en la etapa 1: la Edge Function v30 funciona con 031 y la v31 funciona sin 031. El puente nuevo sin 031 no crea la pestaña Equipos.
