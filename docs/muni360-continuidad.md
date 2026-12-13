# Muni360 · Continuidad vigente al 13/12/2026

## Mantenimiento de dependencias de desarrollo · 13/12/2026

Se actualizó glob a 14.0.8 en la cadena JSHint → cli por la alerta #6 de Dependabot. La regla de minimatch 3.1.5 se limita a la serie 3 para que glob use su propia versión compatible. Pasaron npm ci, npm audit, las cuatro variantes del caso de GHSA-hp5p-9wvv-f553, lint de JS y CSS, 237 pruebas de Muni360, 15 de Gimnasio Mental y la verificación de los 46 archivos públicos. Se mantienen las fuentes de la aplicación y el backend sin cambios.

## Cierre de la revisión operativa · 13/12/2026

- Dirección UGI dio por cerrada la revisión operativa. Juan Machado confirmó que probó en producción la carga de padrones, el registro de asistencia, el borrado de datos de prueba y la asignación y el retiro de profes.
- Las pruebas de permisos en producción documentadas en [UGI-9](https://linear.app/ugiccba/issue/UGI-9/validar-permisos-por-rol-y-deporte) confirmaron desde la cuenta Profe que el equipo o grupo apareció al asignarlo y dejó de verse al retirar la asignación en Hockey sobre Patines, Colonia y COYFD. Las evaluaciones guardadas se conservaron.
- En la verificación del 13/12, el [portal oficial](https://ugiccba.com.ar/muni360/) mostró el ingreso con Google, la Edge Function `muni360` estaba activa en **v37**, las 25 planillas habían sido releídas en la última media hora y la cola de sincronización estaba vacía. El último borrado registrado terminó el 11/12 con respaldo. Al momento de la consulta, la base tenía cero inscripciones y cero registros de asistencia.
- El [PR #39](https://github.com/ugiccba-prog/ugiccba-site/pull/39) registra 213 pruebas del servidor y cuatro recorridos en navegador aprobados para la versión 37.

## Reloj del tablero y sesiones UGI · 13/12/2026

- El tablero usaba el reloj configurado del servidor, pero el guardado de operaciones tomaba la hora del sistema por separado. Ahora el guardado usa el reloj configurado y comparte un único timestamp por intento.
- La prueba de regresión `037 Dashboard` fallaba contando cero sesiones antes del cambio y pasó con el mismo escenario después. Pasaron las 213 pruebas del servidor y los cuatro recorridos en navegador.
- Integrado por el PR #39 (`bc0c3dc`) y desplegado como Edge Function `muni360` **v37**. Se descargó y cotejó con GitHub: 11/11 archivos idénticos. El tablero en producción respondió 401 sin sesión, como se esperaba.

## Revisión integral, retiro de GA4 y despliegue · 04/12/2026

- **Base y Edge Function (`kaalffshnrkxviqaymhv`):** migración `037_seguridad_y_estabilidad` (`20261204132742`) aplicada el 04/12/2026 (endurecimiento de `comunidad.service`, `reset_pruebas`, `grupos_aplicar`, `worker_jobs_base`, `mc_surveys`, `notices`/`source_tasks`, `inteligencia_scan`, `mc_competencia`, poda de `teams` en `mc_private.service`, formato legado en `groups_without_attendance` y políticas RLS `deny_direct` en `mc_private`). Edge Function `muni360` **v35** desplegada con los 11 archivos (`verify_jwt: false`, `ezbr_sha256: 07bac922a792918a392c337e48af2cea41b7fdc47156fdaed3e602eed31931c3`) y cotejada 11/11 contra el repositorio tras descargarla; `muni360-verificacion` (v9, `verify_jwt: true`) restaurada al stub HTTP 410. `get_advisors(security)` sin errores ni advertencias (únicamente 2 avisos `INFO` `rls_enabled_no_policy` en `mc_private.demo_runs` y `mc_private.demo_run_records`). En `edge_logs` posteriores a la migración el puente institucional ejecutó llamadas HTTP 200 sin errores.
- **Comunidad en pausa («Próximamente»):** `comunidad/index.html` reemplazada por una página informativa (`script-src 'none'`, sin Firebase ni analítica), la pestaña Avisos en los portales muestra un aviso de módulo en preparación y `/api/comunidad/*` responde `503 NO_DISPONIBLE` mientras `COMUNIDAD_ENABLED` no sea `'true'`, manteniendo el endurecimiento SQL de `037` listo para cuando se habilite.
- **Retiro de Google Analytics y Gimnasio Mental:** se eliminó Google Analytics (`G-HPX70B00SH`, `gtag.js` y dominios asociados en HTML, JS y CSP) de todo el repositorio. En los juegos clásicos (`apps/training/{reaccion,stroop,vision}.html`) la práctica por defecto es anónima y el envío al ranking quedó optativo mediante `#chk-ranking`, con avisos accesibles en pantalla y mejoras de foco/teclado.
- **Portales Muni360, Competencia, puente y CI:** ingreso unificado en portales separados acotado a `ugiccba@gmail.com` con `canManageUsers`, limpieza de vistas privadas al cerrar sesión o vencer autorización, script de `encuesta/index.html` extraído a `assets/scripts/muni360-encuesta.js` con CSP sin `'unsafe-inline'`, guarda de edición en `competencia/index.html`, mejoras de seguridad y saneamiento en `server/supabase/tools/*.gs`, flujos de CI, pruebas automáticas y documentación sin correos/rutas personales.

## Portada y funcionamiento de Muni360 · 02/12/2026

- La portada identifica la formación deportiva del Club Ciudad de Buenos Aires en su título principal, conserva el lema y da jerarquía a **Entrá a tu espacio** y **Nuestro propósito**. Cada enlace de programa tiene un nombre accesible propio. Muni360 se describe como app interna y se aclara qué datos de Google usa para el ingreso. Técnica, mente y valores quedaron en el texto del propósito.
- Al cambiar de cuenta, el portal descarta los errores tardíos de una consulta de acceso anterior. Así se conserva la pantalla y el perfil de la cuenta actual.
- El panel usa las marcas Presente, Tarde o Ausente tanto para la actividad como para sus categorías y grupos. Los estados sin registrar quedan fuera del porcentaje. Análisis, el Excel de resumen y el legajo conservan las observaciones de semáforo aunque la asistencia de esa jornada quede sin registrar.
- Se actualizó la [guía de uso](muni360-guia-uso.md) con el alcance por rol, el autoguardado, la cola sin conexión, la revisión de Padrón y Equipos y el ciclo de las planillas.

**Verificación local.** Portada en Edge a 360, 390, 768, 1024 y 1440 px, con comprobación de encabezados, nombres accesibles, destinos y navegación por teclado. Pasaron 231 pruebas de Muni360, 200 del servidor y 15 del Gimnasio Mental. En Edge pasaron los 24 recorridos de la demo, los de Muni360 con Postgres local y los de Comunidad y Competencia. Lint y los 39 archivos del paquete público verificados. Se usaron datos ficticios y servicios de Google simulados. Los cambios quedaron en la rama local.

### Cierre de Padrón y estado de planillas

- La revisión de identidad bloquea las decisiones y **Aplicar cambios** hasta que llega la vista previa actualizada. La confirmación también bloquea un segundo envío mientras espera el resultado. Si el guardado queda pendiente, el diálogo muestra cómo consultar su estado.
- Cada revisión se vincula a la actividad y a la sesión que la solicitaron. Una respuesta tardía de otra actividad o cuenta se descarta. Al cerrar el diálogo se limpia la vista previa.
- La confirmación tardía de una solicitud de planilla conserva el estado que se está mostrando para la actividad actual.

**Verificación del cierre.** Pasaron 234 pruebas de Muni360, 15 del Gimnasio Mental y los tres recorridos con Postgres local en Edge. En Deportes se demoró deliberadamente la respuesta de una revisión de identidad y se comprobó que los controles quedaran bloqueados hasta recibirla. También pasaron lint y la verificación de los 39 archivos del paquete público. El cierre corresponde a la copia local.

## Afinado local en Windows · 02/12/2026

La copia de trabajo local se actualizó desde `origin/main` hasta `98cb7f8`. Los ajustes se trabajaron en `afinado/calidad-local-20261202`.

- **Cola de Muni360.** Al renovar la sesión se vuelven a intentar los pendientes con error de sesión, incluso detrás de otra actividad con un conflicto que requiere revisión. Al archivar se lee la cola guardada bajo el mismo bloqueo que se usa para agregar cargas, así se tienen en cuenta los pendientes de otras pestañas.
- **Sitio institucional.** Si el menú móvil está abierto al ampliar la ventana, se cierra y vuelve el desplazamiento de la página. Escape cierra el menú abierto y devuelve el foco a su botón.
- **Pruebas en navegador.** Los recorridos de Muni360 comparten la misma simulación de Google. Antes dos de ellos extraían el código de otro archivo suponiendo finales de línea LF y fallaban con CRLF. El recorrido de la demo elige un grupo en cada portal y verifica Lista, búsqueda de deportistas y Evaluar.
- **Comunidad.** El recorrido en Edge verifica el catálogo vacío, la presentación de horarios ficticios, la publicación de avisos y el envío simulado de notificaciones. El catálogo de producción puede seguir vacío.
- **Compilación.** El texto del paquete público usa LF también en Windows, igual que los archivos con los que se calculan las huellas. Se regeneró con `npm run build:muni360-public`.

Pasaron 229 pruebas de Muni360, 199 del servidor en PGlite y 15 del Gimnasio Mental. En Edge pasaron 24 recorridos de la demo de Muni360 (cuatro portales, tres anchos y dos perfiles), los recorridos del servidor, Comunidad, Competencia y Gimnasio Mental, y la navegación de las nueve páginas institucionales. La comparación visual de Muni360 dio cero diferencias en 128 estados. También pasaron los controles de JavaScript, CSS y los 39 archivos del paquete público.

Los cambios quedaron en la copia local. Las pruebas de acceso y notificaciones usaron Google y FCM simulados.

## Estado vigente al 04/12/2026

Esta sección es la referencia actual para continuar. Las notas de abajo documentan etapas anteriores y no indican la rama, el backend ni las carpetas que deben usarse hoy.

- **Código:** revisión integral del 04/12/2026 publicada en `main` (`46bcc7e`) con `muni360/` recompilado. Los controles de GitHub Actions y la publicación de Pages de ese commit terminaron en verde. La portada, Comunidad, `/muni360/`, Colonia, el script de Cuestionarios, Stroop y Jugadores servidos coinciden con el repositorio (comparación sin distinguir finales de línea) y no cargan Google Analytics.
- **Edge Function:** `muni360` **v35** con `verify_jwt: false` (`ezbr_sha256: 07bac922a792918a392c337e48af2cea41b7fdc47156fdaed3e602eed31931c3`), cotejada 11/11 contra el repositorio. Se conserva `muni360-verificacion` (v9, `verify_jwt: true`) con stub HTTP 410.
- **Base:** migraciones hasta la **037** (`037_seguridad_y_estabilidad`, `20261204132742`), piloto `mp_private` y funciones `mp_*` retirados. Revisión de seguridad sin errores ni advertencias (`0 ERROR/WARN`, 2 `INFO` en `mc_private.demo_runs` y `mc_private.demo_run_records`).
- **Comunidad y analítica:** Comunidad pausada como «Próximamente» en web, portales y backend (`COMUNIDAD_ENABLED` deshabilitada por defecto); Google Analytics retirado de todo el repositorio.
- **Planillas:** cada actividad usa «Muni360 Oficial · <actividad>» en la carpeta `Muni360 › 01 · Planillas por Actividad (Oficiales)`, junto con `Muni360 · Planilla madre` y `Muni360 · Padrón general`. Las 25 planillas anteriores (`Muni360 - Supabase - <actividad>`) están en la papelera de `ugiccba@gmail.com`.
- **Puente institucional:** proyecto de Apps Script vinculado a `Muni360 · Planilla madre` (`1GOA2_PwHx57yIxTb-RyYBF3uIz3WEFq8A59LajdX5cA`), carpeta privada `apps-script-madre`; publicado con `clasp push` el 04/12/2026 a las 10:50 ART y verificado con `clasp pull` (SHA-256 iguales al repo en los 4 archivos; antes del cambio, el proyecto remoto y la copia privada coincidían con `03b10e4`; respaldo en `Muni360-Privado\respaldo-src-20261204`). En la corrida de las 10:55 ART se releyeron las 25 planillas, las 25 quedaron listas y la cola vacía. La lectura de padrones deja de tomar actividades pasados 240 s; desde el ajuste del 04/12 la pasada siguiente empieza por la primera que quedó afuera (propiedad `UGI_PADRON_TURNO`, prueba `padron-turno-bridge.test.cjs`). Opcional: configurar el secreto `GEMINI_API_KEY` en Supabase si se habilita IA externa en Inteligencia.
- **Portal:** `/muni360/` recompilado con `npm run build:muni360-public` (publicado en GitHub Pages desde `main`). Los controles de planilla están en la pestaña Padrón.
- El recambio anterior y su verificación están en las secciones del 02/12/2026 al final de este archivo.

### Verificación previa al recambio · 02/12/2026

La consulta de producción registró 24 usuarios, 25 actividades y cero personas, inscripciones y grupos. Los 25 destinos anteriores seguían activos. Las 25 lecturas estaban listas, con cero filas de CargaPadron y 25 filas de Equipos procedentes de las planillas anteriores. La cola estaba vacía.

La cuenta institucional estaba autenticada en clasp. La ejecución remota de prepararLibrosInstitucionalesUGI devolvió NOT_FOUND al leer el almacenamiento. En ese momento faltaban verificar los archivos institucionales, preparar las 25 planillas nuevas con sus permisos y cambiar los enlaces con relectura; se completó después (ver las secciones del 02/12/2026 al final). Durante esta comprobación se mantuvieron los destinos anteriores.


## Cierre del 01/12/2026 · todo publicado

Estado comprobado a las 15:51 ART. Código, función, puente y portal publicados coinciden con `main`.

- **Código:** `main` en `2e73248` ([PR #29](https://github.com/ugiccba-prog/ugiccba-site/pull/29)). Los cuatro controles de GitHub Actions de ese commit terminaron en verde. GitHub Pages sirve `/muni360/`, Colonia y `muni360-portal-comun.js` iguales al repositorio (SHA-256).
- **Edge Function:** `muni360` **v33**, publicada a las 15:29 ART con `verify_jwt: false`. La descarga coincide byte a byte con los 11 archivos de `main`, incluidos los finales de línea.
- **Puente institucional:** `SheetsInstitucional.gs` de `main` publicado con clasp. La descarga coincide byte a byte (SHA-256 `bbbe69d26f1b01fba68cad76ddd5d3dc3277a6035d54253ea944b2fb726a7b3a`). La copia privada local de Apps Script, que había quedado en `b321f9a`, se actualizó con esa versión para que un `clasp push` desde ahí no publique código viejo.
- **Base:** migraciones hasta la 032. 25/25 lecturas listas y recientes; cola de proyección, avisos pendientes y borrados de prueba vacíos; 295 personas y 18 grupos; Equipos habilitado sólo en Colonia. Sin errores en los registros de la función, la API ni Postgres desde la publicación.
- **Pruebas sobre `main` en Windows:** pasaron las 224 de Muni360, las 162 del servidor, las 15 del Gimnasio Mental, los tres recorridos en Edge (general, grupos y deporte), los controles de JavaScript y CSS y la comprobación de los 39 archivos públicos.
- **Función `muni360-verificacion`:** se conserva a propósito (v7, `verify_jwt: true`, responde 410). Es la función de prueba que pide `AGENTS.md` para un despliegue transcripto a mano.
- **Limpieza:** quedó sólo la rama `main` en GitHub y en la copia local. Se borraron las ramas ya integradas, las copias de trabajo temporales, los stashes, los registros de prueba de `scratch/` y la rama de formato de septiembre (PR #2, cerrado sin integrar). La vista previa de estadísticas de competencia (`feature/estadisticas-competencia`, sin PR), el respaldo del 30/11 y los stashes se archivaron en un bundle de respaldo fuera del repositorio (`ramas-y-stashes-20261201.bundle`), junto al archivo del 29/11; ahí mismo, un `LEEME.md` explica cómo recuperarlos. La carpeta `Muni360-Pendientes-Limpieza` se retiró: sus decisiones quedaron resueltas o pasaron a la lista de abajo. Para recuperar algo: `git bundle list-heads <archivo>` y `git fetch <archivo> <ref>:<rama>`.

**Pendiente (no requiere cambios de código):**

1. Seguir el uso real de la v33: revisar `function_logs` cuando Profes y Coordinación tomen asistencia, evalúen y revisen el padrón.
2. Colonia en uso real: un renombre, un archivo y una asistencia sin conexión con la pestaña Equipos.
3. Primer deporte: su Coordinación confirma categorías y tiras (sin datos de jugadores) y se habilita con el [procedimiento](muni360-grupos.md#habilitar-equipos-en-otra-actividad-migración-032). Después, las demás actividades.
4. Probar con una cuenta Profe de Colonia la lista completa y una evaluación con observación, y verificar la notificación push con el primer aviso real de Comunidad.
5. Al terminar la etapa de pruebas, deshabilitar el borrado de datos de prueba de Administración.
6. Opcionales: migración que quite la acción `player` sin uso, Code scanning de GitHub y los avisos informativos de RLS del asesor de Supabase.

## Correcciones del padrón y del puente institucional · 01/12/2026

Al corregir una asistencia, Muni360 conserva las marcas de quienes dejaron el grupo. En los registros antiguos sin identificador sólo reemplaza una marca si el nombre identifica a una única persona, incluidas las bajas. El Profe puede volver a editar por identificador las evaluaciones de sus equipos después de recargar el portal. La ruta antigua de filas crudas de Sheets devuelve HTTP 410. Coordinación y Dirección siguen usando la revisión de padrón.

El puente atiende las demás actividades durante un borrado parcial. Para una planilla con datos, conserva una captura protegida en el mismo lote que vacía la entrada y la compara con el respaldo privado. Si encuentra una edición simultánea, repone las filas delante de las cargas posteriores y deja el borrado pendiente de revisión. La cancelación y los reintentos siguen el protocolo de la migración 030.

En Windows pasaron las 224 pruebas de Muni360, las 162 del servidor, las 15 del Gimnasio Mental, los tres recorridos en Edge, los controles de JavaScript y CSS y la comprobación de los 39 archivos públicos. El recorrido de Administración espera que termine de cerrarse su diálogo. La prueba de revisión previa usa una ruta válida también en Windows.

## Piloto de Equipos en Colonia · 01/12/2026 · publicado

El puente prepara Equipos y los desplegables únicamente en Colonia. La prueba compara Colonia con Básquet y verifica que Básquet sigue enviando su padrón. El ensayo de DNI repetidos en Google Sheets es_AR confirmó y corrigió un error de separador regional. Resultado local: 13 pruebas de Equipos y CargaPadron aprobadas. El [PR #25](https://github.com/ugiccba-prog/ugiccba-site/pull/25) se integró a `main` en `f28be7e`. La revisión previa encontró 18 grupos, cero conflictos, cero posibles duplicados y cero borrados pendientes. Se aplicó `muni360_grupos_031`. Los 11 archivos de la función `muni360` v31 coincidieron con la rama al descargarlos. La función temporal volvió a responder 410 desde su código. Se actualizó el puente institucional por clasp y se verificó por hash tras descargarlo. El HTML público de Colonia coincidió por SHA-256 con el repositorio.

El 01/12/2026, a las 10:56 de Buenos Aires, la planilla oficial de Colonia tenía 500 filas con los dos desplegables activos. Supabase recibió los 16 grupos con sus identificadores y nombres correspondientes, y leyó 286 filas de padrón. Las otras actividades tenían cero listas de Equipos recibidas. Las 25 lecturas de padrón estaban vigentes y la cola de proyección estaba vacía. La validación en producción cubrió la sincronización y las listas. Los cambios de grupo y la recuperación de asistencia se probaron con datos ficticios. [Resultados y procedimiento](muni360-grupos.md).

**Próximo paso:** elegir el primer deporte con su estructura vigente (categorías y tiras, sin datos de jugadores) y habilitarlo. El puente nuevo ya está publicado.

**Ensayo con datos inventados de un deporte con 5 categorías y 8 tiras (01/12/2026):** circuito completo aprobado en `deporte-browser.cjs`: habilitación, primera carga, renombre, tira nueva, archivo con baja, alta, error corregido, asistencia sin conexión recuperada y vistas de Sheets. [Detalle](muni360-grupos.md#ensayo-completo-de-un-deporte-con-datos-inventados--01122026).

**Migración 032 aplicada en producción (01/12/2026, [PR #26](https://github.com/ugiccba-prog/ugiccba-site/pull/26)):** la habilitación de Equipos es un dato de la base (`mc_private.activities.equipos_habilitado`). Colonia está habilitada y las otras 24 actividades no. En el momento de aplicar la migración estaba activa la v31, compatible. El puente publicado siguió sincronizando bien después de la migración.

**Puente publicado (01/12/2026, 14:28 ART):** `clasp push` de `SheetsInstitucional.gs` de `main`, verificado por SHA-256. A las 14:43 ART: 25/25 lecturas listas y Colonia con 16 equipos. Básquet Damas figuró no lista a las 14:35 y se recuperó sola; causa sin confirmar. [Verificación](muni360-grupos.md#puente-publicado--01122026-1428-art).

**Función publicada el 01/12/2026 a las 14:49 ART.** La versión 32 de `muni360` contiene los 11 archivos de `main` (`bd10c9a`). La descarga de producción coincidió byte a byte. A las 14:50 ART, una lectura pública respondió HTTP 200 y los registros de la v32 confirmaron el arranque y la respuesta. La verificación posterior encontró 25/25 lecturas recientes, cero proyecciones pendientes y Equipos habilitado únicamente en Colonia.

[Procedimiento y verificación](muni360-grupos.md#habilitar-equipos-en-otra-actividad-migración-032).

## Equipos/grupos: identidad permanente, pestaña Equipos y revisión conjunta (01/12/2026, publicado)

Resumen de lo que implementó el [PR #25](https://github.com/ugiccba-prog/ugiccba-site/pull/25), integrado en `f28be7e` y desplegado el 01/12/2026 (ver la sección anterior). Detalle, resultados de cada punto de revisión, capturas y despliegue en [muni360-grupos.md](muni360-grupos.md).

- **Qué:**
  - Cada grupo (Equipo/Grupo + Tira) tiene un ID permanente.
  - Coordinación lo organiza en la pestaña **Equipos** de la planilla oficial, con desplegables dependientes en CargaPadron.
  - Los cambios (altas, renombres, archivos, reactivaciones) se ven y se aplican con **Revisar padrón desde Sheets**, junto con el padrón, en una sola transacción.
  - Renombrar conserva el ID, las asignaciones y el historial. Cada registro guarda el nombre con que se tomó, y las pestañas `Asist · …` se renombran en el lugar.
- **Puntos de la revisión:**
  - Un nombre anterior en CargaPadron se toma como el mismo grupo y se avisa.
  - Las cargas sin conexión con el nombre anterior se recuperan solas, o con «Revisar pendiente» si además cambió el plantel.
  - La revisión previa de la migración usa la misma regla que la migración.
- **Hallazgo:** en planillas es_AR las fórmulas usan `;`. El puente elige el separador según la región. La regla de DNI repetido de CargaPadron se corrigió y verificó en `5fb7758`.
- **Verificación:** `test:server` 154; `check:server:browser` (incluye `grupos-browser.cjs`); `test:muni360` 223; `test:mental` 15; lint sin errores; `check:muni360-public` 39 archivos. La Edge Function v30 con la nueva 031 pasa core, borrado, respaldo y recorrido en navegador. Las mismas pruebas se repitieron sobre `main` (`9123cea`) con el mismo resultado.
- **Vista previa:** planilla ficticia de Colonia en la cuenta propietaria y capturas en `docs/muni360-grupos/`.
- **Pendiente:** validar con Colonia en uso real un renombre, un archivo y una asistencia sin conexión; elegir y habilitar el primer deporte.

## Borrado seguro y cancelación coordinada (01/12/2026)

Producción: rama `main`, Edge Function `muni360` v30, migraciones 027–030 aplicadas y puente institucional protocolo 2. Release de código `3d8b464222cc74806e53861aa458bf89cf9d34b2`.

En Administración, exclusivamente la cuenta propietaria puede solicitar un borrado de prueba por actividad o total, con confirmación expresa. El puente verifica respaldos privados, vacía la entrada de Sheets y confirma todos los pasos antes del borrado de la base. Conserva usuarios, permisos y configuración. Cancelar solicita detener el proceso; las actividades siguen bloqueadas hasta que el puente confirme que terminó cualquier vaciado en curso. Si hay una operación externa incierta no se repite ni se desbloquea automáticamente. Las planillas ya vaciadas no se restauran solas; su respaldo permanece en la carpeta exclusiva del propietario.

No usar con datos reales sin revisar el alcance; deshabilitar el borrado al terminar la etapa de pruebas. Los registros históricos siguientes describen versiones anteriores.

### Despliegue y limpieza

- Migración 030 aplicada con una comprobación transaccional adicional de ausencia de borrados pendientes; el primer intento falló por sintaxis sin aplicar cambios, el segundo fue exitoso. No se reaplicó 029.
- Apps Script publicado y comprobado mediante lectura del código remoto. Edge v30 activa. Administración y su JS HTTP 200, comprobación pública del servidor HTTP 200 y acceso administrativo sin autenticación HTTP 401.
- 356 pruebas previas aprobadas (223 generales y 133 servidor), 39 archivos públicos verificados; la prueba específica 030 usa esquema aislado y simulación de Sheets, no un borrado productivo concurrente.
- Eliminadas las ramas integradas `claude/dazzling-fermi-ewhmrk` y `fix/padron-browser-verification-20261130` tras verificar que sus commits son ancestros de main. Conservadas cuatro ramas divergentes con cambios exclusivos: diseño, documentación de portada, estadísticas de competencia y linting. No hay PR abiertos al momento de la limpieza.
- Se conservaron 295 personas, 24 usuarios, 25 planillas y cero borrados. El primer disparador posterior al despliegue certificó la carpeta privada con protocolo 2 a las 07:51:00 ART del 01/12/2026; 25/25 lecturas recientes verificadas a las 07:51:22 ART, cero proyecciones pendientes. La copia temporal de trabajo de Juan-M quedó en main, sin cambios locales y con referencias remotas obsoletas retiradas. GitHub Pages, Site checks y domain bundle aprobados; ejecución de migración CI [46630451969](https://github.com/ugiccba-prog/ugiccba-site/actions/runs/46630451969) en curso al comprobar.

## Padrón desde el Sheets de la actividad (30/11/2026) · Edge Function v27 desplegada

**Qué:** el padrón se carga desde la pestaña `CargaPadron` de la planilla oficial de cada actividad (las 25 con el mismo formato), editada sólo por Coordinación y Dirección. Reemplaza al Excel como camino principal.

- **Formato de `CargaPadron`:** `Apellido | Nombre | DNI | Equipo/Grupo | Tira/Subgrupo | Estado`. La tira vacía es `General`. El DNI es **opcional**; si está, se guarda como texto sin puntos y se valida (7 u 8 números, sin repetidos). La columna `Estado` la escribe el puente cada 5 minutos (falta de datos, DNI inválido o repetido, nombre repetido). Una pestaña con el formato anterior (`Categoría | Equipo | Jugador`) se convierte sola conservando sus filas. Código: `server/supabase/tools/CargaPadron.gs`, incluido en `SheetsCompleto.gs` y `SheetsInstitucional.gs`.
- **Revisión manual con vista previa:** en la pestaña Padrón, **Revisar padrón desde Sheets** (ruta `/api/padron/preview`) muestra altas, pasajes a otro equipo/grupo, reactivaciones, correcciones, filas con errores y bajas propuestas. **Aplicar cambios** manda `PADRON_SYNC` (un solo lote atómico). El servidor vuelve a calcular todo y rechaza la carga (409) si la planilla o el padrón cambiaron desde la revisión (huella `hash`).
- **Identidad:** con DNI manda el DNI (detecta pasajes y correcciones de nombre). Sin DNI se compara por nombre y apellido normalizados (sin tildes, mayúsculas ni orden) dentro del padrón de la actividad. Dos filas sin DNI con el mismo nombre se rechazan hasta agregar el DNI. Una planilla vacía o que llega al tope de 500 filas no propone bajas.
- **Bajas:** nunca se borra a nadie. Quien deja de figurar queda como **baja propuesta** y sólo Coordinación o Dirección UGI la autorizan; la persona pasa a inactiva (`activo:false`, `bajaFecha`, `bajaPor`), sale de listas, evaluaciones, panel de Dirección y presentes diarios, y conserva todo su historial. Si vuelve a figurar en la planilla (o se la carga a mano), se reactiva. El botón **Quitar** del plantel ahora es una baja lógica (`BAJA_PADRON`) con el mismo permiso.
- **Asistencia horizontal:** sigue habiendo una pestaña `Asist · <equipo/grupo> · <tira>` por cada combinación, con las personas en filas y las fechas en columnas. Las bajas no figuran en el plantel; si tienen registros aparecen marcadas `(baja)`, y un grupo sólo con bajas no genera pestaña. `Padron`, `Resumen` y `ApoyosDUA` cuentan sólo personas activas.
- **Código:** `domain.mjs` (`planPadron`, `previewPadron`, `PADRON_SYNC`, baja lógica), `core.mjs` (ruta, lectura de la pestaña desde `mc_staging`, huella), `policy.mjs`, `dashboard.mjs`, `presence.mjs`; portal en `apps/muni360/source/portal/index.html`. Sin migraciones SQL: las filas de `mc_private.staging` son JSON y aceptan los campos nuevos; el formato viejo (`categoria, equipo, jugador`) sigue funcionando.

**Verificación (en este entorno, sin Google ni Supabase reales):** `test:muni360` 220 pruebas, `test:server` 115 (12 nuevas: vista previa, aplicar, huella vencida, planilla vacía y tope, permisos de baja, baja fuera de la asistencia y del panel, reactivación, lector y migración de `CargaPadron`, asistencia horizontal con bajas), `check:server:browser` con un escenario nuevo (Dirección revisa, tilda una baja y aplica; se comprueba en la base que nadie se borró), `lint:js`, `lint:css`, `check:muni360-public`. Se revisaron capturas del diálogo a 390 y 1280 px.

**Despliegue de la Edge Function (30/11/2026, 21:16 UTC):** `muni360` **versión 27** (`verify_jwt: false`). Antes se comprobó que la v26 publicada era idéntica al repo previo (11/11). Se desplegó primero en `muni360-verificacion` (JWT obligatorio), se descargó y comparó byte a byte: la primera vez `domain.mjs` difirió porque el escape `\u0300-\u036f` llegaba convertido en caracteres invisibles; se reemplazó por `\p{M}` (marcas diacríticas, mismo efecto) y la segunda vez dio 11/11 idénticos. Luego se desplegó `muni360`, se descargó y comparó: 11/11 idénticos. `muni360-verificacion` volvió a ser un stub que responde 410. También se filtró a activos el plantel de convocatoria de Competencia (`competencia.mjs`).

**Para publicar el resto (en este orden):**
1. ~~Desplegar la Edge Function~~ hecho (v27).
2. Actualizar el código de Apps Script en el proyecto institucional con `SheetsInstitucional.gs` (y `SheetsCompleto.gs` si se usa). En la primera ejecución cada planilla convierte su `CargaPadron` al formato nuevo.
3. Integrar la rama en `main` (el botón nuevo necesita la ruta del paso 1).
4. Probar en producción con Colonia: completar `CargaPadron`, esperar 5 minutos, **Revisar padrón desde Sheets**, aplicar sin bajas y revisar `function_logs`.

**Pendiente / decisiones abiertas:** desplegable de equipo/grupo y tira/subgrupo en `CargaPadron` (hoy se escriben a mano); DNI en la planilla de la actividad (decidido: sí; compartirla sólo con Coordinación y Dirección); completar los DNI faltantes de Colonia y COYFD es opcional; una persona dada de baja en la app que sigue en la planilla vuelve a proponerse como reactivación; no se corrió `check:muni360-visual`: el texto del botón de la pestaña Padrón cambió, así que ahí se espera una diferencia.

## Estado publicado al 28/11/2026

- GitHub Pages sirve [Muni360](https://ugiccba.com.ar/muni360/) desde `main`. Desde el 28/11/2026 (`7b72aee`, [PR #8](https://github.com/ugiccba-prog/ugiccba-site/pull/8)) Deportes, Colonia, COYFD y `/muni360/` salen de una sola fuente; ver la sección de unificación más abajo.
- **Acceso único unificado sin doble login (`muni360/index.html`):** `/muni360/` ahora se compila directamente como una aplicación unificada de página única (`window.MUNI_UNIFIED_PORTAL=true`, generada por `scripts/build-muni360-public.cjs` a partir de `apps/muni360/source/deportes/index.html` con `muni360-presence.js`) conservando la portada de ingreso institucional en `#login-screen`. Al autenticarse con Google, **Profe, Coordinación y Dirección UGI** ingresan directo en la misma página sin redirección ni segundo login (con selector rápido entre **Deportes, Colonia y COYFD** cuando tienen más de una actividad habilitada, y estado de comprobación + **Revisar acceso** / **Usar otra cuenta** ante cuentas pendientes o sin áreas). Los portales separados (`/muni360/deportes/`, `/muni360/colonia/`, `/muni360/coyfd/`) siguen publicados para acceso directo.
- **Navegación simplificada y lenguaje cercano (`cb8d5b8` + actualización del 27/11):** se retiró el bloque de demo de los ingresos internos, se acortaron las etiquetas del menú (`Equipos` —cambia a `Grupos` en Colonia/COYFD—, `Lista`, `Evaluar`, `Análisis` con ícono de torta debajo de `Evaluar`, `Alerta individual`, `Herramientas`, `Agenda`, `Avisos`, `Cambios`), la barra móvil de **Profe** quedó en 4 accesos (`Equipos`/`Grupos`, `Lista`, `Evaluar`, `Herramientas`), **Mis equipos / Mis grupos** incorpora selector rápido cuando un Profe tiene más de una actividad habilitada, se habilitó la **asignación de profesores también en Colonia y COYFD** (en `Lista` mediante **Asignar profesor o profesores** y en la pestaña `Grupos` mediante **Asignar grupos**), se reemplazó **DUA** por **Alerta individual** en las vistas visibles, se eliminó el filtro/bloqueo de verificación de ficha jugador para habilitar **Evaluar** a los profes con equipo/grupo asignado y se agruparon **Equipo/Grupo**, **Alertas e IA** y **Cuestionarios** bajo un único acceso **Análisis** para Coordinación y Dirección.
- Deportes, Colonia y COYFD muestran una acción **Abrir lista** por equipo o grupo. Desde el plantel, Coordinación y Dirección pueden elegir profesores habilitados en esa actividad (`Deportes`, `Colonia` o `COYFD`), y cada Profe opera únicamente sobre sus equipos/grupos asignados. Se retiró **Comparar jugadores** de Deportes y se corrigió el acceso **Equipos** / **Grupos** en la barra móvil.
- **Edge Function `muni360` versión 26** (28/11/2026): unificación de portales, sin la regla del profe-jugador. Antes, **versión 25** (27/11/2026, revisión integral): oculta errores internos de Postgres y acelera los avisos push; mismo `core.mjs`/`policy.mjs` que la v24.
- Supabase tiene aplicadas las migraciones `20261127032420 muni360_team_access` y `020_team_access_colonia_coyfd.sql` (`muni360_team_access_colonia_coyfd`, que habilita asignación y alcance por grupo en **Colonia** y **COYFD**). La Edge Function vigente es la **versión 26** (ver arriba). Firebase Authentication sigue gestionando el ingreso por Google.
- El [PR #3](https://github.com/ugiccba-prog/ugiccba-site/pull/3) fue integrado en `ec9c2772` y el [PR #4](https://github.com/ugiccba-prog/ugiccba-site/pull/4) (revisión integral) en `a058bf5`. El 28/11/2026 se integraron el [PR #7](https://github.com/ugiccba-prog/ugiccba-site/pull/7) (validación de asignaciones en producción, `be238ac`) y el [PR #8](https://github.com/ugiccba-prog/ugiccba-site/pull/8) (unificación de portales, `7b72aee`).
- El 28/11/2026 se retiraron las ramas ya integradas `ccr-0edf6895-mvm9o6`, `claude/adoring-shannon-dgtsdg` y `docs/muni360-validacion-permisos-20261128`. Antes se habían retirado 14 ramas remotas integradas. Se conservaron `feature/estadisticas-competencia`, vista previa con trabajo propio, y `style-fix-and-linting-666540683759662844`, propuesta cerrada sin integrar con cambios propios. La base para tareas nuevas es `main`.
- Se comprobó HTTP 200 en la portada, Deportes, Colonia, COYFD, administración, Competencia, Cuestionarios y Comunidad. La antigua ruta `/ensayo360muni/` devuelve HTTP 404. La copia en Firebase Hosting y las vistas previas de Portada Comunidad y Estadísticas de Competencia devuelven HTTP 404 sin redirección. Las rutas reservadas de Firebase Authentication siguen disponibles.

## Limpieza y seguridad del repositorio (29/11/2026)

- Se retiraron dos ramas temporales con cambios ya integrados y la etiqueta histórica del ensayo del 11/11. Se verificaron los respaldos de Git. Las ramas de estadísticas de competencia y formato conservan trabajo propio y quedaron respaldadas para revisión.
- Se retiraron de `main` los archivos estáticos de la plataforma deshabilitada de Selectividad de Menores para Hockey. Se guardaron en un ZIP fuera del checkout y siguen en el historial de Git. Los archivos históricos que siguen referenciados por las pruebas se conservan.
- Se activaron las alertas de Dependabot y el grafo de dependencias. GitHub mostraba cero alertas abiertas de secretos y dependencias al momento de la consulta. La auditoría de npm detectó tres alertas altas de desarrollo en JSHint y su cadena. Se fijaron versiones corregidas de Lodash y Minimatch y se verificó el resultado con `npm audit`.
- Supabase confirmó el borrado de la función auxiliar `muni360-verificacion` v4, que respondía 410. La función de producción `muni360` v26 sigue activa. El asesor de seguridad informó seis avisos informativos sobre RLS activa sin políticas en tablas de `mc_private`.

## Seguridad del acceso con Google (29/11/2026)

- **Credencial.** La `apiKey` de `assets/scripts/muni360-config.js` y su copia generada `muni360/assets/scripts/muni360-config.js` corresponde a **Browser key (auto created by Firebase)** del proyecto `muni360-ugi-ensayo`. Ese proyecto gestiona el ingreso a producción. La clave identifica el proyecto para Firebase Authentication. El acceso a datos depende del token autenticado y de los permisos aplicados en Supabase.
- **Cambio aplicado.** En Google Cloud se cambió la restricción de aplicación de **Ninguno** a **Sitios web**, limitada a `https://ugiccba.com.ar/*` y `https://muni360-ugi-ensayo.firebaseapp.com/*`. El segundo dominio aloja el flujo de autenticación de Firebase. Se conservó la clave existente y la lista de 25 APIs permitidas, que incluye Identity Toolkit API y Token Service API y excluye Generative Language API (Gemini). [Configuración de la credencial](https://console.cloud.google.com/apis/credentials/key/3170af85-f603-4798-ad08-7fe475fb8057?authuser=1&project=muni360-ugi-ensayo).
- **Verificación.** Después de guardar la restricción, se inició sesión con Google desde `https://ugiccba.com.ar/muni360/` con la cuenta institucional y se llegó al panel **Dirección UGI**.
- **Alerta de GitHub.** La alerta #1 de Secret scanning («Google API Key · Public leak») correspondía a la misma clave pública de Firebase. GitHub la señaló en el archivo fuente, en la copia generada y en la copia histórica de `ensayo360muni/`. Se cerró como **Won't fix** después de verificar el ingreso. El comentario de cierre documenta el uso público previsto y la restricción aplicada. [Alerta #1](https://github.com/ugiccba-prog/ugiccba-site/security/secret-scanning/1).

El trabajo del Gimnasio Mental del 28 y 29/11 incluyó la rutina de tres minutos, desafíos por enlace y tablas de posiciones. La publicación de su Apps Script quedó automatizada en GitHub Actions. [Historial del Gimnasio Mental](gimnasio-mental-continuidad.md) y [publicación de Apps Script](gimnasio-apps-script.md).

## Rediseño del sitio público · paso 6: portada institucional más suave (29/11/2026, `41e44c1`)

Hecho directamente en `main`. Reemplaza la parte visual del paso 5 en la home; la cabecera del paso 5 sigue igual. Los estilos están en un bloque `/* Portada institucional */` al final del `<style>` de `index.html`, que pisa las reglas anteriores.

- **Portada:** fondo crema con un brillo celeste a la derecha y dos formas orgánicas (`.hero::before` y `.hero::after`, con `border-radius` irregular y degradé). Títulos en peso 700 (antes 800).
- **Entrá a tu espacio:** deja de ser tarjeta. Es una lista abierta, sin la etiqueta «Accesos» ni la bajada, con una línea fina debajo de cada acceso; íconos en círculo.
- **Etiquetas y pilares:** las etiquetas de sección (`.pill`) pasan a texto azul sin fondo; Técnica · Mente · Valores van separados por puntos. «Qué hacemos» es un enlace subrayado.
- **Propósito y Programas:** Principios y Programas son filas sin fondo con una línea fina arriba. Propósito tiene un brillo crema a la izquierda; Programas, un degradé hacia celeste muy claro.
- **Cierre:** «El resultado importa» deja el navy y pasa a celeste claro con texto oscuro y botón navy; sin borde redondeado. El pie queda en `#123650`.
- **Cabecera:** fondo crema casi opaco y botón «Ingresar a Muni360» celeste claro con texto navy.

**Prueba de Muni360 (`34c6404`):** `tests/muni360-time.test.cjs` ubica el final de `renderAuditoria` aceptando finales de línea LF o CRLF; antes fallaba con archivos CRLF.

**Verificación (sobre `41e44c1`):** capturas a 1440 y 390 px sin desborde horizontal ni errores de JavaScript; `test:muni360` (220), `test:mental` (15), `lint:css` y `lint:js` sin errores.

## Rediseño del sitio público · paso 5: menos cuadros, secciones por color (29/11/2026, [PR #19](https://github.com/ugiccba-prog/ugiccba-site/pull/19))

> La parte visual de la home quedó reemplazada por el paso 6. Sigue vigente lo de la cabecera.

- **Cabecera (todas las páginas con el menú del sitio):** se quitó el texto «UGI» al lado de los logos; queda sólo «Club Ciudad de Buenos Aires». En celular ya no se oculta: va en dos renglones (`text-wrap: balance`). El estilo está en `assets/styles/ugi-shell.css` (`.site-header .brand-copy small`); el pie conserva «UGI».
- **Home (`index.html`):** sin bordes ni sombras en las tarjetas. Las secciones se distinguen por un cambio de color suave y continuo: la portada mantiene el degradé de Muni360 (`#f4efe6 → #fbf9f5 → #dceaf7`) y se funde con Propósito, que vira a un celeste muy claro; Programas vuelve al crema; el cierre navy tiene el borde superior redondeado. Los accesos de **Entrá a tu espacio** se separan por un tinte celeste en vez de líneas, con íconos en círculo; Principios, Programas, pilares y el botón «Qué hacemos» van sin borde, con radios algo irregulares.

**Verificación:** capturas a 1440 y 390 px de la home y de Jugadores; `lint:css` sin errores y `test:mental` (15) en verde.

## Rediseño del sitio público · paso 4: limpieza sin cambio visual (29/11/2026)

- **Sin estilos en línea:** los 138 atributos `style=""` de `familias.html` y de las tres páginas de Jugadores pasaron a clases con nombre (`rutina-card`, `guia-tag`, `quiz-badge`, etc.). Las de Jugadores están al final de `assets/styles/ugi-jugadores.css`; las de Familias, al final de su `<style>`. Las reglas usan la clase existente del elemento o su `id` para no perder especificidad (ej. `.semaforo-btn .sem-btn-sub`). Los `display: none` de `#quiz-alert`, `#quiz-result` y `#ws-confirm` siguen funcionando porque el JavaScript fija `display` explícitamente.
- **Juegos y Zona de Calma:** se mantienen como pantallas de enfoque sin el menú del sitio (meterlo molestaría al jugar). Se unificó la salida a «← Portal de Jugadores» en `ansiedad/` y `apps/training/` y se corrigió el pie de la Zona de Calma, que decía «Programa Ciudad Integrado».
- **Comunidad:** no se tocó. Es una app de Muni360 que el build copia a `muni360/comunidad/`; su logo ya vuelve a la portada.

**Verificación:** capturas completas antes/después de 6 páginas a 1280 y 390 px: 0 píxeles distintos en 9 de 12 y entre 1 y 33 píxeles de suavizado de fuentes en las otras 3 (revisadas a ojo). `lint:css`, `lint:js`, `test:mental` (15), `test:muni360` (220), `check:muni360-public` y `check:mental:ui` sin errores; 0 links rotos.

## Rediseño del sitio público · paso 3: home con el estilo de Muni360 (29/11/2026, integrado en `dedf81f`, PR #12)

**Qué:** `index.html` adopta los tokens de Muni360 (crema `#f4efe6`, superficie blanca, bordes `#e4ddd0`, radio 20px, acento `#166ea0`, sombra suave) y su portada de ingreso: fondo crema con degradé, título con una palabra en acento y una tarjeta blanca a la derecha. Esa tarjeta, **Entrá a tu espacio**, reúne los 4 accesos (Jugadores, Familias, Avisos, Muni360), así que se quita la sección aparte de accesos. Los programas pasan de bloques navy a pantalla completa a una grilla 2×2 de tarjetas; los pilares Técnica/Mente/Valores quedan como etiquetas; el cierre «El resultado importa» es una franja navy más baja sin la lista de roles, que repetía los accesos. Mismos textos y links (el PR #11 se integró en `35f1c11`).

**Verificación:** `lint:css` sin errores, 0 links rotos, capturas a 1280 y 390 px, menú del celular y 0 errores de JavaScript.

## Rediseño del sitio público · paso 1: navegación única (28/11/2026)

**Qué:** el sitio institucional (`index.html` y `pages/`) pasa a tener una sola cabecera, un solo menú y un solo pie, definidos en `assets/styles/ugi-shell.css` y `assets/scripts/ugi-shell.js`. Menú: **Programas · Jugadores · Familias · Avisos · Contacto** y un botón **Ingresar a Muni360** (`/muni360/`). El pie suma el mapa del sitio. Antes había 4 o 5 cabeceras y 3 pies distintos, y las páginas de programas (Semáforo, El deporte de mis hijos, Entrenamiento mental, Ciudad Integrado) sólo tenían «Volver al inicio».

**Home sin duplicados:** se quitó el «Ingreso rápido por comunidad» del hero y se fundieron las tarjetas «Profesores y Entrenadores» y «Muni360» en una sola. La sección de accesos tiene 4 tarjetas: Jugadores, Familias, Muni360 y Avisos y horarios (`/comunidad/`, que antes no tenía ningún link desde la home).

**Cómo se verificó:** `lint:css`, `lint:js`, `test:mental`, `test:muni360` (220) y `check:muni360-public` sin errores; 0 links internos rotos; recorrido con Chromium a 1366 y 390 px en 5 páginas (menú del celular abre y cierra, 0 errores de JavaScript).

## Rediseño del sitio público · paso 2: Jugadores dividido (28/11/2026)

`pages/jugadores.html` era una sola página de 57 KB. Ahora son tres, con los estilos compartidos en `assets/styles/ugi-jugadores.css`:
- `pages/jugadores.html`: portada del portal con la rutina de 3 minutos, el check-in del día y un índice de 4 tarjetas.
- `pages/jugadores-juegos.html`: Reacción, Stroop, Visión, Zona de Calma y la **tabla de posiciones** (carga `ugi-envio.js` y `ranking.js`).
- `pages/jugadores-material.html`: guías en PDF y generador de diploma.

`scripts/check-gimnasio-mental.cjs` ahora prueba el ranking en `jugadores-juegos.html` (antes en `jugadores.html`) y revisa el ancho de las tres páginas nuevas; el sitemap suma las dos páginas nuevas. Verificación: `lint:css`, `lint:js` y `check:mental:ui` sin errores; el semáforo del día y el diploma funcionan en su página nueva.

**Pendiente:** `ansiedad/`, `comunidad/` y `apps/training/` siguen con su propia cabecera; quitar los estilos en línea que quedan en `familias.html` y en los módulos; acercar el hero y los componentes de la home a la portada de Muni360 (radio 20px, crema `#f4efe6`, bordes `#e4ddd0`).

## Unificación de Deportes, Colonia y COYFD (28/11/2026) · Edge Function v26 desplegada

**Qué:** los portales de Deportes, Colonia y COYFD (y el acceso unificado `/muni360/`) salen de **una sola fuente**, `apps/muni360/source/portal/index.html`. Se borraron `apps/muni360/source/deportes/` y `apps/muni360/source/colonia/`. La base fue Deportes (la versión más nueva) y se le sumó lo propio de Colonia/COYFD, activado según el área.

**Por qué:** cada arreglo o mejora se hace una sola vez. Antes había unas 1.000 líneas distintas entre los dos archivos y Colonia/COYFD se habían quedado sin funciones nuevas de Deportes.

**Cómo se arma cada portal:** `scripts/build-muni360-public.cjs` fija `window.MUNI_BASE_AREA` ('Colonia' o 'COYFD') y el título y la portada en `/colonia/` y `/coyfd/`, quita `muni360-presence.js` de `/deportes/` y marca `/muni360/` como unificado. En la fuente, las diferencias salen de `AREA_FIJA`, `CLAVES_PORTAL` (claves de sesión separadas, iguales a las anteriores), `PORTAL_MUNI`, `etiquetasArea()` y `CATALOGO_MUNI360` (`esBase`, `tieneComida`).

**Decisiones tomadas (28/11/2026):**

| Tema | Deportes | Colonia | COYFD |
|---|---|---|---|
| Estado inicial de la lista | `N` (sin observar) | `N` (antes `P`) | `N` (antes `P`) |
| Comedor y vianda | no | sí | no |
| Presentes diarios | no | sí | sí |
| Borrador y observación en Evaluar | sí | sí (nuevo) | sí (nuevo) |
| Matriz individual en Análisis | sí, también para Profe | sí | sí |
| Comparar | no | se retiró | se retiró |
| Nombre de la unidad | Equipos · Equipo / Tira | Grupos · Subgrupo | Grupos · Subgrupo |

- **Regla del profe que también es jugador, eliminada** en el navegador y en el servidor (`domain.mjs`, `core.mjs`, `policy.mjs`: ya no se usa `playerLinks` ni `excluirEvaluacion`, y se quitó la ruta `/api/team-access/player`). La asignación de equipos/grupos no cambia: Coordinación elige profesores y cada Profe trabaja sólo con lo asignado (lo hace cumplir el servidor).
- **Cambios de comportamiento en Colonia y COYFD** (porque adoptan el flujo de Deportes): el Profe entra a **Mis grupos** con 4 accesos (Grupos, Lista, Evaluar, Herramientas); se elige el grupo antes de la lista; el autoguardado espera a que la lista esté completa (asistencia y semáforo de todos), y antes de eso se puede guardar a mano; tocar de nuevo un estado vuelve a `N`; el estado de acceso del ingreso muestra **Comprobando**, **Revisar acceso** y **Usar otra cuenta**; Inicio y Seguimiento usan la vista compacta; los textos de Herramientas y Análisis son los de Deportes.

**Verificación (en este entorno, sin publicar):**
- `npm run test:muni360`: **220 pruebas** (208 anteriores + 12 nuevas en `tests/muni360-portal-unificado.test.cjs`), 0 fallos. `lint:js`, `lint:css` y `check:muni360-public` sin errores.
- `npm run test:server`: 103 pruebas, 0 fallos (se actualizó la prueba de asignación de equipos: el Profe evalúa a todo su equipo).
- `browser-flow.cjs`: los tres portales con Postgres en memoria y Google simulado, con el flujo de Deportes también en Colonia y COYFD.
- `check-muni360-visual.cjs`: 128 estados (antes 152, porque Colonia/COYFD ya no tienen Comparar y el Profe tiene menos pestañas). Deportes y `/muni360/` sólo cambian en Análisis del Profe (aparece la matriz individual); Colonia y COYFD cambian según la tabla de arriba. Se revisaron las capturas de Lista, Mis grupos y Evaluar.
- Recorrido con Chromium en modo demo de los tres portales: observación y borrador visibles al evaluar, estado inicial `N`, comedor sólo en Colonia, sin Comparar, 0 errores de JavaScript.

**Despliegue (28/11/2026):** Edge Function `muni360` **versión 26** (`verify_jwt: false`) en `kaalffshnrkxviqaymhv`, con el procedimiento de `AGENTS.md`: primero en `muni360-verificacion` (JWT obligatorio), descargada y comparada byte a byte (11/11 idénticos); luego en `muni360`, descargada otra vez y comparada (11/11 idénticos). `muni360-verificacion` volvió a ser un stub que responde 410.

**Publicación:** integrada en `main` el 28/11/2026 (`7b72aee`); GitHub Pages terminó el despliegue a las 20:56 UTC y los workflows de `main` quedaron en verde.

**Aviso de seguridad de GitHub (Secret scanning).** GitHub detectó la clave web de Firebase en la antigua copia de ensayo y en los archivos de configuración del sitio. El 29/11/2026 se restringió la clave y se cerró la alerta #1 después de verificar el ingreso. Ver [Seguridad del acceso con Google](#seguridad-del-acceso-con-google-29112026).

**Pendiente:**
1. Probar en producción con una cuenta Profe de Colonia: elegir grupo, marcar la lista completa, evaluar con observación. Revisar `function_logs` en el primer uso.
2. Opcional: una migración que quite la acción `player` de `mc_team_access` y el campo `playerLinks` guardado en `mc_private.users` (hoy quedan sin uso).

## Revisión integral del 27/11/2026 · integrada en `main` ([PR #4](https://github.com/ugiccba-prog/ugiccba-site/pull/4), `a058bf5`)

Publicada por GitHub Pages el 27/11/2026 a las 23:36 UTC. Reglas para quien siga trabajando (personas o IA): [AGENTS.md](../AGENTS.md).

- **CI reparado:** las pruebas del servidor (`node --test server/supabase/tests/*.test.*`, 103) y el recorrido `browser-flow.cjs` vuelven a pasar tras limitar a los Profes de Colonia y COYFD a sus grupos asignados. Nuevo workflow **Site checks** (lint de JS y CSS y Gimnasio Mental).
- **Lógica común de los portales:** `assets/scripts/muni360-portal-comun.js` (71 funciones) y `assets/styles/muni360-app.css` (135 reglas) reúnen lo que Deportes y Colonia/COYFD tenían duplicado. Cada `index.html` de `apps/muni360/source/` conserva sólo sus diferencias; las deliberadas están en la constante `PORTAL_MUNI`. **Un cambio en esos dos archivos afecta a todos los portales.** Las pruebas leen cada portal con `tests/helpers/portal-source.cjs`.
- **Colonia y COYFD reciben protecciones que sólo tenía Deportes:** no guardan asistencia con acceso de consulta, con otra carga en curso o con fecha inválida; no reenvían una lista idéntica y conservan clima y puntos.
- **Edge Function (`server/supabase/functions/muni360/index.ts`):** no expone errores internos de Postgres al navegador; las notificaciones push reutilizan el token de FCM y salen en lotes de 10. **Desplegada como versión 25** el 27/11/2026 (`verify_jwt: false`); el código publicado se comparó byte a byte con el repositorio (11 de 11 archivos idénticos). Queda una función `muni360-verificacion` sin uso (responde 410, exige JWT) que puede borrarse desde el panel de Supabase.
- **Seguridad del navegador:** Content-Security-Policy con lista de orígenes en todas las páginas (Firebase Auth, FCM, Supabase, GA4, Apps Script del ranking, MediaPipe). Si se agrega un servicio externo nuevo hay que sumarlo a la etiqueta `Content-Security-Policy` de la página. La clave de la demo se guarda sólo como huella SHA-256. GA4 sin Google Signals ni personalización de anuncios.
- **Peso:** escudo, favicon, infografías (WebP) y guías PDF optimizados, unos 11 MB menos.
- **SEO:** `robots.txt`, `sitemap.xml`, `404.html`, URL canónica y vista previa para redes con `assets/images/og-ugi.jpg`.
- **Verificación visual:** 152 capturas de todas las pestañas en modo demo (4 portales, 2 anchos, Dirección y Profe) y el estilo computado de todos los elementos, sin diferencias antes/después.
- `scripts/check-muni360-flow.cjs` pasó a `archive/apps-script-v2/` (probaba el backend Apps Script retirado).
- **Herramientas para continuar:** `AGENTS.md` (con punteros `CLAUDE.md`, `GEMINI.md` y `.github/copilot-instructions.md`), `scripts/check-muni360-visual.cjs` para verificar refactors visuales, y los atajos `npm run test:server`, `npm run check:server:browser` y `npm run check:muni360-visual`.

### Verificación en producción (27/11/2026)

| Hora (UTC) | Qué | Resultado |
|---|---|---|
| 21:28 | Edge Function `muni360` v25 desplegada | Código publicado idéntico al repo (11/11 archivos) |
| 21:42 | Asistencia en Hockey sobre Patines (Profe, sitio anterior) | Guardada; respuestas 200, sin errores |
| 23:10 | Asistencia en Colonia 6y7 B (Dirección UGI, sitio anterior) | Guardada; sin errores |
| 23:36 | PR #4 publicado por GitHub Pages | Los 4 workflows de `main` en verde |
| 23:39 | Ingreso con Google y asistencia en Colonia 8y9 General con el sitio nuevo | Guardada (22 registros); respuestas 200, sin errores. Confirma CSP, lógica común y v25 en uso real |

### Prueba de asignaciones en producción (28/11/2026)

Se verificó el alta y la baja de Profe en planteles ficticios de Hockey sobre Patines Caballeros, Colonia y COYFD. En Hockey se operó con Coordinación. En Colonia y COYFD se operó con Dirección UGI. Al retirar cada asignación, Profe dejó de ver el plantel y los registros se conservaron. La [matriz de aceptación](muni360-pruebas-aceptacion.md#asignaciones-a-profes-en-producción-28112026) documenta la evidencia y las verificaciones pendientes.

### Propuestas de diseño en Figma (28/11/2026, no implementadas)

Archivo: [Muni360 · Propuestas (celular)](https://www.figma.com/design/Z7oLv2aUZIlglEokQVORUj). Son propuestas para evaluar; **no se modificó el código de Muni360**. Usan los colores, tipografías (Outfit y Plus Jakarta Sans) y radios reales del CSS como variables y estilos de Figma, con componentes editables (página "Componentes").

1. **Lista de asistencia compacta:** fila de dos renglones (~100 px por chico en vez de ~200), barra fija con progreso ("18 de 22 marcados"), estado del borrador y botón Guardar siempre visibles, atajos "Todos presentes" y "Faltan N".
2. **Inicio "Hoy" del Profe:** sólo los grupos asignados del día, cada uno con estado (Guardada / Pendiente / Sin conexión) y una única acción "Tomar lista".
3. **Grupos en tarjetas:** reemplaza la tabla que en celular se sale de la pantalla; porcentaje, barra y un dato útil por grupo, con selector de período en píldoras.

Detalle pendiente en el archivo: en la pantalla 3 las barras de 90% y 72% se ven llenas; se corrige poniendo el relleno derecho del marco "Barra" de cada tarjeta en 32 y 91 px. Cada pantalla tiene al lado una nota con el problema actual y el porqué de la propuesta.

### Pendiente

- **Aviso de Comunidad con notificación push:** no se probó para no notificar a familias reales; se verifica con el primer aviso real (si falla, revisar `function_logs` en Supabase y la consola del navegador).
- **Función `muni360-verificacion` en Supabase.** Se eliminó el 29/11/2026 y se volvió a crear el 30/11/2026 como función de prueba de los despliegues (responde 410). Se conserva.
- **Mejoras opcionales:** workflow que despliegue la Edge Function al integrar en `main` (requiere un token de Supabase como secreto de GitHub); sacar los scripts en línea de Muni360 para quitar `'unsafe-inline'` de la CSP. (La unificación de Deportes y Colonia se hizo el 28/11/2026; ver arriba.)

## Repositorio y computadoras

- Repositorio: https://github.com/ugiccba-prog/ugiccba-site · rama oficial: `main`.
- Copia de desarrollo (equipo personal): clon local `ugi`.
- Copia de desarrollo (equipo del club): clon local `ugiccba-site`.
- Últimos cambios funcionales consolidados el 26/11/2026: acceso unificado exclusivo para `ugiccba@gmail.com` en los portales, mejoras de la revisión del 24/11 aplicadas en Supabase y [Competencia privada](muni360-competencia.md).
- No retomar una copia antigua de ensayo, una rama anterior o un ZIP como base sin compararlos con `origin/main`. Revisar `git status` antes de sincronizar; conservar cambios locales y actualizar sin forzar ni borrar archivos.

## Cambios recientes incorporados (17/11 al 24/11/2026)

- `c998fa6` / `0f47ac3` / `f3dcdcd`: Portal visual completo en Deportes y Colonia/COYFD, comparador con radar de 3 a 16 dimensiones, seguimiento, agenda y service worker de Comunidad.
- `514de5d`: Optimización de carga SQL (`013_fast_load_and_dashboard.sql` con `jsonb_agg`) y consulta paginada por lotes de a 2 actividades en `/api/dashboard`.
- `076ea77` / `131acea`: **Módulo de Inteligencia e IA** (`014_inteligencia.sql`, `inteligencia.mjs`, `muni360-inteligencia.js`) con alertas determinísticas (`CAIDA_ASISTENCIA`, `AUSENCIAS_CONSECUTIVAS`, `SEMAFORO_ALERTA`), vista de alertas activas, registro de intervenciones, escalamiento a 48 h y resumen asistido por IA.
- `832401d` / `2c776e2` / `cd5ed25` / `d06a0a2` / `d0ae801`: **Cuestionarios anónimos** (`015_surveys.sql`, `surveys.mjs`, `muni360-surveys.js`, `/muni360/encuesta/`) en el menú principal, envío público sin token, integración con alertas de Inteligencia, desplegables dinámicos en cascada por deporte y creación por lote para múltiples equipos.
- `4838e07`: Reorganización de planillas deportivas en Google Sheets e integración de Cuestionarios e Inteligencia en las vistas y exportaciones XLSX.
- `bf1b567` / `8e01ff2` / `81c1de8`: Corrección de viewport y push en Comunidad, **Modo Demo completo (`muni360-demo-runtime.js`)** para Panel, Inteligencia, IA y Cuestionarios, y telemetría de producción/simulación de tráfico en Supabase.
- `0b904fd`: **Importación de padrones de Excel por equipo/tira y revisión de borradores:** soporte de columnas `Categoría` y `Tira`/`Equipo` en Excel (`muni360-import.js`), vista previa agrupada por tira A/B y envío en un único lote atómico (`ALTA_PADRON_LOTE` en `domain.mjs` / `core.mjs`).
- `1d4186e`: Navegación del navegador (Atrás/Adelante con `history.pushState`/`popstate`) entre secciones internas sin cerrar la sesión activa.
- `dbacdba`: Priorización de actualización de Google Sheets y procesamiento de cola acotada (`server/supabase/tools/worker-jobs-priority.sql`).
- `e972f0b` / `268d214` / `76d44c2`: **Presentes diarios de Colonia y COYFD sin duplicados** (`muni360-presence.js`, `presence.mjs`, `docs/muni360-presentes-diarios.md`), compactados en un panel desplegable por fecha para Dirección UGI y Coordinación.
- `458c638`: **Planillas horizontales de asistencia por grupo y tira en Google Sheets** (`AsistenciaHorizontal.gs`, `SheetsInstitucional.gs`, `docs/muni360-asistencia-horizontal.md`) con pestañas `Asist · <grupo> · <tira>` y tres totales diarios en Colonia (Presentes, Comedor y Vianda).
- `a342db1` / `7e804e0`: **Separación de accesos y pantallas de Colonia y COYFD** (`/muni360/colonia/` y `/muni360/coyfd/`, `docs/muni360-portales-separados.md`), generados desde la misma fuente con `MUNI_BASE_AREA`, tarjetas independientes en `entrada.html` y aislamiento de sesión, paneles e historial.

- `768c2ba` / `e2194c8`: Comedor y Vianda en Colonia, código de planillas horizontales y exportación. La vista de auditoría muestra los campos que cambiaron y las jornadas parciales se señalan en el resumen.
- `30d9057`: Dirección puede dar de alta por correo, asignar permisos antes del primer ingreso y enviar un aviso mediante la cola institucional. Se comprobó publicación en GitHub Pages y la cola con datos de prueba. La entrega a una casilla real sigue pendiente de verificación. Ver [Avisos de acceso](MUNI360_AVISOS_ACCESO.md).

- **Archivo de accesos:** Dirección puede retirar de la lista principal los accesos pendientes, suspendidos o vencidos. El filtro **Archivados** permite restaurarlos como suspendidos. **Historial de permisos** conserva las dos operaciones.
- **Revisión integral y mejoras (24/11/2026):** Corrección de cola offline por actividad en `Muni360Sync` (`reviewAndRetry`/`discardFirst`), paginación ampliada a 200 usuarios en `/api/users/list` con precarga multipágina en `muni360-admin.js`, validación en servidor y tope de 500 respuestas en cuestionarios públicos (`015_surveys.sql`), orden de pestañas vacías en Sheets (`SheetsInstitucional.gs`) y ajuste ES11 en `.jshintrc`. Ver [Guía de despliegue en Supabase y Google Sheets](muni360-despliegue-supabase-sheets.md).
- **Consolidación en `main` (26/11/2026):** Integración de `origin/main` (rediseño visual/móvil y [Competencia privada](muni360-competencia.md)) con las mejoras locales, más acceso unificado en todos los portales exclusivamente para `ugiccba@gmail.com` (sin cambios para el resto de las cuentas), actualización del proyecto Apps Script institucional (versión 19) y despliegue en Supabase (`kaalffshnrkxviqaymhv`).
- **Rediseño visual UGI de Muni360 (26/11/2026):** Nueva portada asimétrica en `/muni360/` (columna de Gestión interna con 3 tarjetas independientes —Deportes, Colonia y COYFD— y bloque Comunidad debajo a ancho completo) y unificación de la paleta cálida institucional (`#f4efe6` crema, `#082b49` azul marino, `#166ea0` / `#a9def1` celeste Club Ciudad) en Deportes, Colonia, COYFD, Comunidad, Administración, Cuestionarios y Competencia.

## Registro de cambios

En cada cambio de Muni360, actualizar el [Registro de cambios de Muni360 de UGI CCBA](https://chatgpt.com/library?file_id=libfile_ce838a31121c81918f39f93f40e8844c&account_id=personal) y la documentación técnica que corresponda. Asentar fecha, alcance, estado de publicación y verificaciones. Después de publicar, registrar el resultado y las verificaciones que queden pendientes. Para cambios de permisos, conservar la auditoría con quién hizo el cambio, cuándo, sobre qué acceso y qué valores cambiaron.

## Código y operación actuales

- Página oficial: https://ugiccba.com.ar/muni360/ · Deportes: `/muni360/deportes/` · Colonia: `/muni360/colonia/` · COYFD: `/muni360/coyfd/` · administración: `/muni360/admin/` · cuestionarios: `/muni360/encuesta/` · competencia privada: `/muni360/competencia/` · avisos: `/comunidad/`.
- Fuentes canónicas: `apps/muni360/source/` (`portal/` —única para Deportes, Colonia, COYFD y `/muni360/`—, `admin/`, `encuesta/`, `competencia/`), `assets/scripts/muni360-*.js` y estilos `assets/styles/muni360-app.css` (comunes a todos los portales) / `muni360-cancha.css` / `muni360-portal.css` / `muni360-theme.css`. La lógica común de Deportes y Colonia/COYFD está en `assets/scripts/muni360-portal-comun.js`.
- `muni360/` es generado (**39 archivos públicos**, 38 en `muni360/manifest.json`, incluyendo `/muni360/competencia/`): construir con `npm run build:muni360-public`; no editar sus archivos como fuente.
- Los portales usan el acceso vigente de Google/Firebase y el backend Supabase (`kaalffshnrkxviqaymhv`). El mantenimiento institucional de Sheets y respaldos sigue separado en `Projects/Muni360-Privado/apps-script-institucional`.
- Mantener los estados **P = Presente, A = Ausente, T = Tarde**; no sustituir Tarde por Justificado.
- Los permisos de cada cuenta vienen del servidor. Las demos usan registros ficticios y no acreditan escrituras productivas.

## Comprobación de esta actualización

El 27/11/2026 se verificó `npm run build:muni360-public` y `npm run check:muni360-public` (**37 archivos públicos verificados**), todas las **208 pruebas** de `npm run test:muni360` (`0` fallos, `0` omitidas), y una comprobación headless en Playwright sobre `/muni360/` y `/muni360/colonia/` verificando ingreso de Profe sin redirección ni doble login, selector entre Deportes y Colonia, asignación de profesores en Colonia (`Lista` y `Grupos`) y Deportes (`Equipos`). Al cambiar de PC, confirmar que `main` y `origin/main` coincidan y no haya cambios pendientes. La sincronización no traslada sesiones del navegador ni cargas locales pendientes: éstas se resuelven en su dispositivo, cuenta y dominio originales.

---

## Historial de etapas anteriores (hasta noviembre de 2026)

El contenido siguiente se conserva como antecedente. Sus instrucciones de ensayo y ramas antiguas quedan reemplazadas por el estado vigente de arriba.

# Muni360: continuar desde otra PC

Rama de trabajo: `revision/muni360-apps-script-cero-20261110`.
La rama main del sitio no se modifica en esta etapa.

## Estado al 10/11/2026

- Candidato Apps Script v3: Google/Firebase Spark, originales en Sheets privado y vistas por actividad.
- Paquete aplicado en una copia local del repositorio en Windows (`ugiccba-site`).
- Git, Node y VS Code disponibles. Se agrega comprobación de portabilidad de finales de línea Windows/Linux.
- Servicios reales de Google todavía sin configurar ni probar; la demo sigue siendo ficticia.
- No activar facturación, Cloud Run ni Firestore. No copiar secretos en GitHub.

## Primera vez en la otra PC

Con Git y Node instalados, abrir una terminal en la carpeta de proyectos:

```text
git clone --branch revision/muni360-apps-script-cero-20261110 https://github.com/ugiccba-prog/ugiccba-site.git
cd ugiccba-site
npm run test:muni360
code .
```

Si el repositorio ya existe en esa PC, revisar primero `git status`. Con la copia limpia, usar `git fetch origin`, cambiar a esta rama y ejecutar `git pull --ff-only`. Conservar cualquier cambio local antes de cambiar de rama; no usar reset destructivo.

## Para retomar desde este chat

Ejecutar Desktop Commander en la PC elegida, verificarla con la misma cuenta y mantener su terminal abierta. Avisar cuál PC se usará si hay dos conectadas. Los archivos se guardan en GitHub; el acceso a Google se autoriza en cada entorno que lo necesite.

## Próximo paso

Seguir `docs/muni360-operacion.md`: crear el entorno separado de ensayo, configurar Authentication Spark, Sheets API, propietario y copias de planillas. Luego completar `docs/muni360-pruebas-aceptacion.md` con dos cuentas reales. Los ensayos automatizados con Google simulado no reemplazan esa aceptación.

Antes de mover otra vez de PC, confirmar que los últimos cambios estén en un commit y que `git status` indique que la rama está al día con origin.


## Pendiente de publicacion — reintentos escalonados
El cambio 92f3037 agrega espera creciente a los reintentos periodicos del cliente; 113 pruebas aprobadas. Codigo guardado en la rama remota de revision. No esta publicado en Hosting: la API de Firebase devolvio 503 UNAVAILABLE al agregar los archivos y un segundo intento acotado tampoco finalizo. Ambos procesos de deploy se detuvieron; no queda reintento del asistente en segundo plano.
Se comprobo HTTP 200 para el cliente y los dos portales; siguen sirviendo la version anterior sin nextRetryAt ni retry({automatic:true}). La optimizacion backend de lecturas de la version 5 de Apps Script permanece publicada.
La carpeta privada de publicacion de esta PC contiene el frontend actualizado, con la configuracion publica recuperada del sitio vivo y validada contra el proyecto/endpoint de ensayo. Proximo paso: reintentar solo Hosting cuando la API permita publicar y comprobar los tres archivos servidos; no hace falta repetir pruebas manuales de datos ni cambiar Apps Script.


## Publicacion recuperada y horario argentino — 11 de noviembre
Firebase completo la publicacion del horario argentino y los reintentos escalonados que estaban pendientes. Se verifico HTTP 200 y coincidencia exacta con el repositorio en el modulo horario, el cliente de sincronizacion, el editor de permisos y los tres HTML de Deportes, Colonia y administracion. La comprobacion del endpoint de Apps Script tambien fue correcta. Backend de ensayo: deployment existente actualizado a version 6. Suite: 118 pruebas aprobadas. El pendiente anterior de Hosting queda resuelto.
La pagina usa America/Argentina/Buenos_Aires y muestra ARG en los instantes del historial. Los vencimientos se interpretan en Argentina y se envian como UTC. Las proyecciones Cambios/EstadoSync adoptan el formato nuevo en su proxima sincronizacion; no se forzo una escritura sobre datos activos para probarlo. Las paginas ya abiertas necesitan recargarse para cargar el frontend nuevo.

### Prioridades restantes
1. Completar en Google los casos parciales de permisos/privacidad, fallos de guardado y restauracion que la matriz conserva pendientes. Las pruebas locales no sustituyen esos resultados.
2. Medir latencias y cuotas reales con varios profes y volumen representativo en la conexion del club. Simulacion local de 20 profes y 400 participantes aprobada; no garantiza esa capacidad real.
3. Observar varias ejecuciones nocturnas de respaldo/sincronizacion y el espacio libre de Drive. Solo la primera noche tiene confirmacion real; no hay monitoreo del asistente fuera de la conversacion.
4. Revisar estetica, legibilidad y flujo de cancha en celular; recorrer la presentacion completa en el proyector. No se declaran aprobados por haber corregido el backend.
La matriz de aceptacion se actualizo con las confirmaciones que antes estaban solo en notas: cierre sobre copias, primera noche, importacion invalida, comida de Colonia y aislamiento entre actividades.


## Primera estetica de cancha publicada
Cambio 5b5bea5 guardado en la rama de revision y publicado en Firebase Hosting del ensayo. Se comprobo HTTP 200 y contenido exacto del repositorio para CSS compartido y los HTML de ambos portales. Suite: 123 pruebas aprobadas; seis recorridos de navegador local a 360/390/1440 px aprobados. Ver muni360-estetica.md para alcance y reproduccion.
La revision adicional de seguridad no encontro un fallo nuevo en los cinco casos agregados. No se marca como completa la matriz real de Google: sus casos pendientes, el rendimiento con varias cuentas reales, varios dias de respaldo y el proyector siguen diferenciados. Se paso a una primera mejora visual sin alterar ese estado de verificacion.
No quedan procesos de prueba, servidores locales ni reintentos de publicacion del asistente en segundo plano. Las herramientas de navegador de esta revision usaron perfiles nuevos y datos ficticios.


## Vista compacta unica publicada
Cambio 6761aeb publicado y verificado por HTTP con contenido exacto en ambos HTML y CSS compartido. Se retiro el boton Modo cancha; la distribucion compacta es predeterminada. Indicadores plegados al final, ayuda de referencias, cabecera/navegacion reducidas y guardado en flujo normal. Suite: 123 pruebas aprobadas. Se completaron doce recorridos de navegador local con perfiles simulados Direccion/Profe a 360, 390 y 1440 px; las fichas de Profe comienzan a 329 px en Deportes y 379 px en Colonia en las demos moviles. Referencia vigente: muni360-estetica.md.


## Profe sin Cambios y con cuatro pestanas fijas
Cambio e150ee3 publicado y verificado por HTTP con contenido exacto en CSS y ambos portales. Se retiro Cambios de la interfaz operativa; Direccion/Coordinacion conservan la vista. El registro de operaciones del servidor sigue activo. Perfil Profe habitual: Asistencia, Evaluar, Banco UGI y Analisis, en una fila sin scroll horizontal. Suite: 125 pruebas aprobadas y doce recorridos de navegador local, con comprobacion de opciones por perfil y posicion de las cuatro pestanas.


## Candidata de presentacion consolidada
Se agregan muni360-cierre-ensayo.md y muni360-guia-uso.md. El nuevo recorrido scripts/check-muni360-flow.cjs ejecuto las pantallas reales sin modo demo, conectadas al motor Apps Script mediante adaptadores en memoria: dos portales, acceso DUA sin datos privados, autoguardado, reapertura, evaluacion decimal, offline/reconexion, doble toque y panel propietario; 21 peticiones, resultado correcto. No es una prueba adicional en servicios Google reales.
Se verificaron los siete recursos principales publicados por HTTP, su coincidencia con el repositorio, salud del backend y rechazo de una peticion sin sesion. La ultima validacion de CI para 279c216 esta aprobada. El codigo de la app publicada no cambio en este cierre: se consolida la evidencia y el procedimiento de uso. La matriz real mantiene sus variantes pendientes para el piloto; el cierre es de candidata para presentacion.


### Verificación del borrado seguro de pruebas (PR #23)

- La migración 028 sustituye el borrado directo por una solicitud exclusiva del propietario y un proceso por etapas. Bloquea operaciones de las actividades afectadas, exige respaldo privado de base y de cada entrada de Sheets, limpia A2:G (incluido ID oculto) y verifica todas las entradas antes del borrado SQL. Incrementa la generación/temporada para rechazar operaciones antiguas. El panel informa el progreso y errores.
- Verificación aislada: 223/223 pruebas generales y 127/127 de servidor, incluidas 3 de borrado SQL y 4 simulaciones del nuevo trabajador (25 planillas, 26 respaldos, carpeta compartida, respaldo corrupto, cambios durante el proceso, interrupción y reintento). La primera ejecución general detectó un mock desactualizado de la consulta de estado; se corrigió y se repitió la suite completa. Archivos públicos regenerados y comprobados (39 archivos), commit `0f105fa0f31a4c28b8d1d4365f698f060e2aa723`.
- Producción consultada en lectura: 295 personas, 24 usuarios, 25 planillas, 25 lecturas certificadas, 0 borrados ejecutados; migración 028 no aplicada. Las pruebas de Drive/Sheets del borrado son simulaciones, no una prueba de borrado con las planillas reales. Pendiente comprobar permisos efectivos del respaldo privado y desplegar coordinadamente migración, puente y servidor antes de integrar el PR. No ejecutar el borrado de producción sin solicitud explícita del propietario.


### Publicación del borrado seguro · 30/11/2026

- PR #23 integrado en main: `f6b6bded9b6b2a96bf37221938678df486d9a696`. Migración `muni360_reset_pruebas_seguro_028` aplicada y Edge Function `muni360` v29 activa. Apps Script institucional actualizado mediante clasp; comparación del código descargado contra el repositorio idéntica. HTTP 200 para Administración, su JS y diagnóstico de la Edge Function.
- Pruebas finales sobre el código de la publicación: 223/223 generales y 127/127 del servidor (350/350). Se actualizaron los fixtures aislados para simular la comprobación previa de privacidad; no se cambió la protección del servidor.
- La carpeta de respaldos periódicos existente tiene dos cuentas autorizadas; se mantuvieron sus permisos. El puente usa una carpeta separada en Mi unidad de la cuenta propietaria, `Muni360 - Respaldos exclusivos de borrado de pruebas`, y no permite iniciar un borrado hasta certificar que es exclusiva del propietario. La última consulta anterior a este registro aún no tenía certificación de la carpeta nueva.
- Producción intacta: 295 personas, 24 usuarios, 25 lecturas recientes, cero solicitudes/borrados y cero proyecciones pendientes. Los roles anon y authenticated no tienen permiso de ejecución directa de la función de borrado. No se ejecutó un borrado real.

- Validación posterior al despliegue: el disparador institucional certificó la carpeta exclusiva a las 21:41:06 ART del 30/11/2026, y confirmó 25/25 lecturas recientes a las 21:41:12 ART. Sin borrados ejecutados. Se verificó la página de Administración y su JS (HTTP 200) y la ruta administrativa sin autenticación devuelve HTTP 401. GitHub Pages, Site checks y domain bundle aprobados; workflow de migración en ejecución al consultar. El PR #23 está integrado y cerrado.


### Cancelación coordinada · 01/12/2026

- Se añade `030_reset_cancelacion_coordinada.sql`: el propietario solicita la cancelación sin liberar el estado pendiente. El puente, bajo el mismo bloqueo de Apps Script, confirma cuando no queda vaciado en curso. Cada vaciado requiere autorización registrada; no se permiten nuevos vaciados ni la finalización SQL después de solicitar cancelar. El acuse invalida el staging de las actividades alcanzadas para exigir una lectura nueva.
- Si una respuesta de Google es incierta y la planilla no está vacía, no se repite la operación destructiva ni se libera el bloqueo automáticamente: requiere revisión. Si se perdió el acuse pero se verifica la entrada vacía y el respaldo, el puente reconcilia el estado sin repetir el vaciado. Las entradas vaciadas antes de cancelar se conservan en sus respaldos, no se restauran automáticamente.
- Verificación aislada en Juan-M: 17/17 pruebas focalizadas (incluidas simulaciones de Sheets con cancelación intercalada y prueba de la migración 030 sobre esquema SQL sintético no destructivo); 223/223 generales y 133/133 de servidor. 39 archivos públicos comprobados. El fixture integral anterior de borrado conserva la versión 029; no se pudo actualizar ese archivo por restricción de la herramienta. No equivale a prueba concurrente con Google real ni a una validación integral de 030 sobre la base productiva.
- Build público histórico `0088ec5c8df105a448c1d0c7ae8a4da2b64ccce0`, probado antes del despliegue del 01/12/2026. Procedimiento utilizado: confirmar cero borrados pendientes y ninguna ejecución de vaciado activa; aplicar 030, actualizar el puente institucional (protocolo 2), verificar preflight y lecturas, desplegar Edge Function con ruta de cancelación, integrar main. La migración deja deshabilitada la recepción de nuevos borrados hasta que el puente nuevo certifique el respaldo privado. No ejecutar borrados reales para probar.

### 01/12/2026 · Planillas de Muni360 en rama aislada

Base revisada: `main` en `ef7c961e` (incluye PR #29 y #30). La consulta de PR abiertos de GitHub devolvió cero. El puente institucional sigue vinculado a la madre histórica. Usa `outbox` para proyectar vistas y un circuito separado para preparar `CargaPadron` y `Equipos`. El padrón institucional y los grupos confirmados siguen en Supabase.

La rama `feature/muni360-sheets-v2` prepara una madre de navegación y un padrón general independiente con pestañas vacías de Personas e Inscripciones. En cada libro nuevo, el orden es Resumen, CargaPadron, Padrón, vistas de grupos activos y el resto. Se conserva el nombre histórico `Padron` cuando ya existe. Dirección propietaria puede pedir la creación o regeneración de la vista de la actividad. Regenerar usa la planilla registrada y la proyección evita sobrescribir `CargaPadron` y `Equipos`. Los errores de conexión informan la operación y el código HTTP.

Pendiente: validación en una cuenta de Drive con archivos ficticios y eventual puesta en marcha autorizada. No se aplicó SQL, no se ejecutó el alta de libros en Google y no se publicó la rama. Ver [operación y despliegue](muni360-despliegue-supabase-sheets.md).

#### Segunda etapa (01/12/2026): retiro seguro, estado honesto de la copia y robustez

Detalle completo, con hallazgos reproducidos, qué se probó, qué se simuló y qué falta, en [muni360-planillas-ciclo-de-vida.md](muni360-planillas-ciclo-de-vida.md). Resumen:

- **Migración 034** (sin aplicar): estados de la copia (`solicitada`, `procesando`, `error`, `sincronizado`), retiro y reconexión de planillas, y fallos por planilla. Rutas nuevas de Dirección: `/api/sheets/status`, `/retire`, `/retire/cancel`, `/reconnect`.
- **Corregido:** «Sheets verificado» podía aparecer con una regeneración de la misma versión todavía en cola; una planilla con error frenaba a las demás; un archivo creado por Drive con la respuesta perdida se duplicaba o quedaba rechazado; los libros madre y padrón general se podían duplicar.
- **Retiro:** suspende la sincronización sin tocar el archivo ni sus permisos; se bloquea ante copia pendiente, lectura incompleta, borrado de prueba, cargas sin aplicar o sin leer; guarda un respaldo privado verificado y vuelve a leer antes de confirmar. Se puede reconectar el mismo archivo.
- **Verificación local (datos ficticios, Google simulado):** 227 pruebas del portal, 191 del servidor, 15 del Gimnasio Mental, lint, paquete público (39 archivos) y los tres recorridos de `check:server:browser` en Edge. **Después, con autorización de Dirección, se aplicaron en producción las migraciones 033 y 034 y se publicó el puente (verificado por SHA-256; la cola empezó a drenar sin errores). Faltan la Edge Function y el portal:** ver el estado detallado en [muni360-planillas-ciclo-de-vida.md](muni360-planillas-ciclo-de-vida.md).

Verificación local con datos ficticios. Pasaron 225 pruebas del portal y 165 del servidor, incluidas la creación reiterada de los libros, el orden de vistas, los permisos y la conservación de una carga pendiente. También se verificó el paquete público generado.

## Publicación de Sheets del 01/12/2026, 21:40 ART

La función de producción `muni360` v34 salió desde `27de996` con Supabase CLI 2.75.0. Los 11 archivos descargados después del despliegue coincidieron por SHA-256 con los del repositorio. El POST a la ruta de estado sin sesión respondió HTTP 401 con «Ingresá con Google». Se consultaron los registros del proyecto tras el despliegue. Pasaron 227 pruebas del portal, 191 del servidor, 15 del Gimnasio Mental, lint JS/CSS, la verificación de 39 archivos públicos y los tres recorridos en Edge con datos ficticios. La publicación de Pages y el ensayo de Dirección se verifican por separado.

### Verificación en producción de las planillas (solo Judo) · 01/12/2026, 22:38–23:03 ART

Base: `main` en `b4025c1` (PR #31 integrado), Edge Function `muni360` v34, migraciones 033 y 034, puente publicado. Portal `https://ugiccba.com.ar/muni360/` con la cuenta Dirección UGI y solo la actividad Judo. Datos únicamente ficticios. Las horas son ART (UTC-3).

**Consultas de control** (solo lectura, `kaalffshnrkxviqaymhv`), antes de empezar y después de la reconexión: 25 `sincronizado`, `outbox = 0`, `con_error = 0` y `sheet_targets` con `state <> 'active'` vacío. Durante las pruebas el `outbox` pasó por 1 mientras había una solicitud en cola y volvió a 0. Al terminar, `staging` de Judo tiene 0 filas y `ready = true`.

| Prueba | Resultado |
|---|---|
| 1. Estado de Sheets visible | Con Judo seleccionada, `#sheet-state` mostró «Sheets confirmado tras leer Google · 1/12/2026, 09:16:04». |
| 2. Crear o regenerar planilla | Solicitud a las 22:38:29. El portal mostró «Solicitud recibida: el puente todavía no la tomó», después «Procesando: falta la confirmación tras leer Google» (22:41:03) y al final «Sheets confirmado tras leer Google · 22:41:05» (visible a las 22:41:19, por el sondeo de 15 s). Nunca dijo «verificado» antes de la confirmación. El servidor pasó por `solicitada`, `procesando` y `sincronizado`. |
| 3. Actualizar vistas con la cola pendiente | Dos clics (22:39:33 y 22:39:49) con la planilla en `solicitada`. El portal respondió «La copia está solicitada y todavía no empezó.» y `function_edge_logs` registró dos respuestas HTTP 409 en esos instantes. Nunca apareció «verificado». |
| 4a. Retiro bloqueado | Fila ficticia en `CargaPadron!A2:E2` (`PruebaRetiro \| Ficticio \| 99000001 \| Cadetes \| General`) y retiro pedido a las 22:42:34, antes de la lectura de 5 minutos. A las 22:46:01 el retiro quedó `failed` con «CargaPadron tiene cambios que Muni360 todavía no leyó. Esperá la próxima lectura y revisá el padrón.» y el destino volvió a `active`/`sincronizado`. Permisos de Drive sin cambios. |
| 4b. Retiro limpio | Retiro pedido a las 22:53:22 con Judo al día. A las 22:56:04 quedó `retired`, con respaldo privado guardado (SHA-256 `42cdca79…aef4c`, `source_rows = 0`). Antes y después: mismo `etag`, mismo `modifiedTime`, misma carpeta padre, mismo ID y mismos permisos (`ugiccba@gmail.com` propietario y cuenta autorizada de Dirección como editor). El portal mostró «Planilla retirada: no se sincroniza». |
| 4c. Reconexión | Reconexión pedida a las 22:56:57 (`reconnected`). Pasó por `solicitada` con `ready = false` (exige lectura nueva) y llegó a `sincronizado` a las 23:01:02, con `ready = true`. Mismo ID, misma carpeta y mismos permisos. El `modifiedTime` del archivo cambió a las 23:01:02 porque el puente regeneró las vistas al reconectar. |

Registros de funciones entre 22:30 y 23:05: 70 respuestas HTTP 200 y 2 respuestas HTTP 409 (las dos de la prueba 3). Sin 401 ni 5xx.

Detalles a tener en cuenta:
- Después de pedir el retiro bloqueado, y antes de que el puente lo cerrara, la lectura normal alcanzó la fila ficticia (`staging` con 1 fila y las columnas `Estado` e `ID fila` completadas por el puente). Se borró solo `A2:E2`: las columnas F y G están protegidas y las maneja el puente. La lectura limpia llegó a las 22:52:07.
- La fila ficticia se escribió y borró con el conector de Google Sheets, no con el CLI `gsheets`.
- El cuadro de confirmación de «Retirar planilla» se aceptó con un reemplazo temporal de `window.confirm` en la pestaña, para no bloquear la automatización; el texto se leyó y coincide con lo documentado. El clic humano sobre ese cuadro no se ejercitó. El primer clic de la prueba 3 fue programático y el segundo, real.
- Los registros de funciones no muestran la ruta de cada llamada: los 409 se atribuyen a los clics por su horario.
- El retiro bloqueado tardó unos 3,5 minutos en cerrarse (ciclo de 5 minutos del puente).

No se verificó en producción: cancelar un retiro, dos disparadores simultáneos, un archivo borrado entre pasos, ni las rutas con cuentas de Coordinación o Profe (siguen cubiertas solo por pruebas locales). Quedan los pendientes menores de `muni360-traspaso-pendientes.md` sin tocar (índice de planillas retiradas en `PlantillasMuni360.gs`, `SheetsCompleto.gs`, aviso dentro de una planilla retirada, recorrido en navegador del retiro).

### Contraste independiente del cierre · 02/12/2026

Se cotejaron los 11 archivos de la función publicada con Git y el HTML servido por Pages con `main` (SHA-256 `85eb848cbc8f90b88651deedc4e9dffc64feedefa0e05770422246ffefda2925`). Los registros del intervalo del ensayo muestran 70 respuestas 200 y dos 409 de v34. El historial de Judo contiene los estados `failed`, `retired` con respaldo y `reconnected`. Al revisar, las 25 actividades figuraban sincronizadas, la cola estaba vacía, todos los destinos estaban activos y la carga de Judo estaba lista con cero filas. La revisión fue de solo lectura.

## 02/12/2026 · Navegación de Análisis y acciones de Padrón

- Análisis muestra sus tres vistas en una fila con selección celeste. El período y la exportación se apilan en celular.
- Padrón distingue la revisión y sincronización de la apertura de Drive. La recuperación local queda en un desplegable y Usuarios y permisos sigue en el menú.
- Dirección consulta el estado real de la planilla desde Padrón. El mantenimiento existente queda bajo Ver detalles. Se retiraron del menú los controles de activación y verificación anteriores. Si falla la consulta, se muestra Estado sin verificar. El intervalo de cinco minutos es el programado para el puente, y no certifica una ejecución.
- Verificación previa a la publicación: 227 pruebas Muni360, comprobación de los 39 archivos públicos y Stylelint del CSS. Chrome en 320, 390, 768 y 1440 px con datos ficticios y respuestas simuladas de Sheets. La comprobación de este cambio con una sesión real en producción queda pendiente.

### Recambio a las planillas nuevas · cierre verificado · 02/12/2026

Estado al retomar (08:25 ART): los 25 destinos de `sheet_targets` ya apuntaban a las planillas nuevas («Muni360 Oficial · <actividad>», en la misma carpeta de Drive) y las lecturas de `staging` se habían reiniciado a las 08:21 (`ready = false`). Había 25 trabajos en cola, sin errores. El cambio de destinos lo hizo la sesión anterior; en esta sesión no se volvió a tocar ningún destino ni se escribió en Supabase ni en Drive.

Qué se hizo ahora: solo observar hasta que el puente terminara. El puente proyectó las planillas a razón de unas 3 cada 3 minutos (3 → 6 → 12 → 18 → 21 → 25 planillas `sincronizado`). Las 25 lecturas de CargaPadron y Equipos quedaron listas a los pocos minutos y a las 09:07 la cola ya estaba en 0.

Verificación final (09:07 ART, solo lectura):

| Control | Resultado |
|---|---|
| Estados de las copias | 25 `sincronizado` |
| Cola | `outbox = 0`, `con_error = 0` |
| Destinos | 25, todos `active`, con 25 IDs distintos; ninguno es la planilla anterior de Judo |
| Lecturas | 25 listas; `staging` sin filas de CargaPadron |
| Datos | 0 personas |
| Registros de funciones (08:10–09:10) | 43 respuestas HTTP 200, ninguna otra |
| Drive (Judo, Colonia y COYFD) | Propietario `ugiccba@gmail.com` y editor autorizado de Dirección; la de Judo en la carpeta esperada, privada, con CargaPadron vacía salvo los encabezados |

Límites al momento del cierre: de los permisos de Drive se revisaron tres planillas y el portal no se recorrió. Lo que faltaba se verificó después; ver la sección siguiente.

### Verificación completa, puente corregido y planillas anteriores retiradas · 02/12/2026

Todo en solo lectura salvo lo indicado.

**Drive (09:20–09:40 ART).** Las 25 planillas «Muni360 Oficial · <actividad>» están en la carpeta `01 · Planillas por Actividad (Oficiales)`. En las 25 se comprobó el título, la marca de `ControlMuni360` (`MUNI360_SUPABASE_MIGRATION_V1` y el nombre de su actividad) y que CargaPadron está vacía. Todas son privadas, con propietario `ugiccba@gmail.com` y editor autorizado de Dirección. La pestaña Equipos existe solo en Colonia y Hockey sobre Patines Caballeros (las dos actividades con `equipos_habilitado`) y está vacía. La madre (`Muni360 · Planilla madre`) tiene los 25 enlaces de Actividades idénticos a los 25 destinos de `sheet_targets`, más el enlace al padrón general. El padrón general tiene Personas e Inscripciones solo con encabezados. Madre y padrón general tienen los mismos dos permisos. Supabase: 25 lecturas listas, sin filas de CargaPadron ni propuestas de Equipos (las 25 propuestas ficticias de las planillas anteriores ya no figuran), 0 grupos y 0 personas.

**Hallazgo.** Las planillas oficiales se crearon fuera del código del repositorio: el puente publicado (`609803ca…`, igual a `main`) seguía creando y adoptando planillas por el título `Muni360 - Supabase - <actividad>`, y las 25 planillas anteriores conservaban la misma marca. Mientras cada destino tiene su ID en el servidor ese camino no se usa, pero si un destino quedara sin ID el puente podía tomar la planilla vieja, por título o por la propiedad `MC_DESTINO_*` del script.

**Corrección del puente (`SheetsInstitucional.gs`).** El puente crea y adopta solo con el título `Muni360 Oficial · <actividad>`. Con destino registrado, la propiedad local se iguala al del servidor. Sin destino registrado, una propiedad que apunta a un archivo en la papelera se descarta. Si Drive no puede abrir el archivo de esa propiedad, la planilla queda en error y se reintenta: no se crea otra. Prueba nueva en `bridge.test.cjs` (falla sin el cambio). Pasaron 192 pruebas del servidor, 227 del portal, 15 del Gimnasio Mental, lint JS/CSS, `check:muni360-public` y los tres recorridos de `check:server:browser` en Edge. `SheetsCompleto.gs` (variante histórica, no publicada) no se cambió.

**Publicación (09:50 ART).** Respaldo de los 11 archivos publicados en la carpeta privada de respaldos (`respaldo-src-20261202`). `clasp push` desde `apps-script-institucional` y `clasp pull` a un directorio aparte: `SheetsInstitucional.js` publicado coincide con el repositorio (SHA-256 `087bd7828d7ac2e7e0fca636a01df34ea8dbc0f6790484acd7bf1eb071331893`) y los otros 10 archivos no cambiaron. En Windows `clasp` necesita `NODE_OPTIONS=--use-system-ca` (sin eso falla con «unable to verify the first certificate»).

**Planillas anteriores (09:53 ART).** A pedido de Dirección, las 25 planillas `Muni360 - Supabase - <actividad>` se movieron a la papelera de `ugiccba@gmail.com` desde Drive (se pueden recuperar durante 30 días). Se seleccionaron por fecha de modificación y se comprobó, antes de borrar, que la selección eran exactamente esas 25. La carpeta quedó con 27 archivos: las 25 oficiales, la madre y el padrón general. No se tocaron la madre histórica que aloja el script, los respaldos diarios `Muni360-Supabase-AAAA-MM-DD.json.gz` ni la carpeta `02 · Respaldos Privados Supabase (No borrar)`. El historial de `sheet_retirements` conserva el ID de la planilla anterior de Judo como registro.

**Después de publicar y borrar.** Dos lecturas del puente (09:51 y 09:56 ART) con 25 lecturas listas, 25 `sincronizado`, `outbox = 0`, sin errores y ningún destino fuera de `active`. El HTML servido en `/muni360/` coincide con `main` (SHA-256 `d146fc69…`).

**Portal (10:02–10:08 ART), con Dirección UGI.** Once secciones (Inicio, Equipos, Lista, Evaluar, Análisis, Alerta individual, Herramientas, Agenda, Avisos, Cambios y Padrón) sin errores en pantalla ni de JavaScript. Las 25 actividades del selector muestran «Sheets confirmado tras leer Google» con hora posterior al recambio (08:26 a 09:06). «Abrir padrón en Drive» de Judo abre la planilla oficial. Desde el PR #33 los controles de planilla están en la pestaña Padrón y «Actualizar vistas de Sheets» ya no existe. «Crear o regenerar planilla» en Judo (10:04) pasó por «Solicitud recibida», «Procesando» (10:07:20) y «Sheets confirmado tras leer Google · 10:07:45»: versión 7, mismo archivo y ninguno nuevo en Drive. Fue la primera proyección con el puente corregido.

**Control final (10:08 ART).** 25 `sincronizado`, `outbox = 0`, `con_error = 0`, ningún destino fuera de `active`, 25 lecturas listas y 0 personas. Registros de funciones entre 09:40 y 10:10 ART: 131 respuestas HTTP 200 y ninguna otra.

Pendiente: vaciar la papelera de `ugiccba@gmail.com` solo si Dirección lo decide (hasta entonces las 25 planillas anteriores se pueden recuperar). Siguen abiertos los pendientes menores de [muni360-traspaso-pendientes.md](muni360-traspaso-pendientes.md); el de `SheetsCompleto.gs` ahora incluye el título viejo de las planillas.

### Mudanza del puente a la planilla madre nueva y retiro del piloto (035) · 02/12/2026

Base verificada en `kaalffshnrkxviqaymhv` tras aplicar `035_retirar_piloto.sql` (13:38 UTC / 10:38 ART) y mudar el puente institucional de Apps Script desde `Muni360 · Planilla Madre de Control (Oficial)` hacia `Muni360 · Planilla madre`. Todas las horas indicadas son ART (UTC-3).

1. **Verificación de la migración 035 (10:42 ART):** control de solo lectura con 25 `sincronizado`, `outbox = 0`, `con_error = 0`, 0 destinos fuera de `active`, 25 lecturas listas y `ultima_lectura = 10:41:44`. En `edge_logs` desde las 13:38 UTC, ciclo completo de las 10:40:57–10:41:44 ART con 58 respuestas HTTP 200 (`/rpc/mc_source_tasks`, `mc_reset_worker`, `mc_retire_worker`, `mc_worker_jobs`, `mc_worker_targets`, `mc_worker_equipos`, `mc_worker_grupos_config`, `mc_worker_padron_batch`) y cero `401`/`403` o «Mantenimiento no autorizado».
2. **Traslado de propiedades y cambio de puente (12:04–12:32 ART):**
   - El proyecto viejo superaba el límite de 50 propiedades visibles en la interfaz web de Apps Script; las dos propiedades faltantes (`UGI_SUPABASE_MAINTENANCE_KEY` y el ID de `UGI_SUPABASE_RESET_BACKUP_FOLDER`) se recuperaron con un archivo temporal en el editor que luego se eliminó y desde la carpeta privada correspondiente en Drive, sin dejar secretos en código ni en archivos del repositorio.
   - Se borró el disparador `enviarAvisosAccesoUGI` del proyecto viejo (quedó con 0 disparadores).
   - En el proyecto nuevo (`apps-script-madre`, 4 archivos + `appsscript.json`, 9 propiedades) se ejecutó `instalarDisparadorPuenteUGI()` con `ugiccba@gmail.com`: terminó con `PUENTE_INSTALADO {"retirados":0}` a las **12:32:30 ART** dejando el único disparador `tareasSupabaseUGI` cada 5 minutos.
3. **Verificación del puente nuevo antes del retiro de la madre vieja (12:36–13:00 ART):**
   - **Pasada 1 (12:36:56–12:37:47 ART):** 61 llamadas HTTP 200 identificadas en `edge_logs` con el nuevo ID de Apps Script (`UAEmdDd8U-JSmQNdxSJISiSda3C6TerkqMA`), incluida `/rpc/mc_backup` (12:36:58 ART); `ultima_lectura = 12:37:47`, `private_backup_checked_at = 12:37:05`.
   - **Pasada 2 (12:42:00–12:43:00 ART):** 120 llamadas acumuladas HTTP 200 del proyecto nuevo, cero errores; `25 sincronizado`, `outbox = 0`, `con_error = 0`, 25 listas, `ultima_lectura = 12:43:00`, `private_backup_checked_at = 12:42:03`.
   - Dirección confirmó en Apps Script que `tareasSupabaseUGI` figuraba **Completada** y en Drive que se creó `Muni360-Supabase-2026-12-02.json.gz` en la carpeta `02 · Respaldos Privados Supabase (No borrar)`.
   - **Regeneración de Judo en `/muni360/` (Dirección UGI, pestaña Padrón):** solicitada a las 12:54:28 ART (`solicitada`, `outbox = 1`) y confirmada a las **12:57:02 ART** (`sincronizado`, versión 7, `outbox = 0`, `/rpc/mc_worker_projection_ack` HTTP 200); control a las 12:59:58 ART con 25 `sincronizado`, 25 listas, `ultima_lectura = 12:57:37` y 0 errores en `edge_logs`.
4. **Retiro de la madre anterior y verificación posterior (13:20–13:34 ART):**
   - «Muni360 · Planilla Madre de Control (Oficial)» (`1s8bmpNq_4RkxKQjm2Rn2_fBqZ7aWrI8suetSSxix-uA`) se movió a la papelera de `ugiccba@gmail.com` sin vaciarla.
   - Verificadas 3 pasadas posteriores en Supabase (13:21:57, 13:27:01 y 13:31:58 ART; 177 llamadas HTTP 200 desde el proyecto nuevo, 0 errores): control a las 13:27:54 ART (`ultima_lectura = 13:27:53`, `private_backup_checked_at = 13:27:05`) y control final a las **13:34:34 ART** con **25 `sincronizado`**, `outbox = 0`, `con_error = 0`, 0 destinos fuera de `active`, **25 listas**, `ultima_lectura = 13:32:50` y `private_backup_checked_at = 13:32:01`.
5. **Verificación local en Windows (sobre la rama `feature/muni360-puente-madre-nueva`):**
   - `npm run test:muni360`: **227/227** aprobadas.
   - `npm run test:mental`: **15/15** aprobadas.
   - `npm run lint:js` y `npm run lint:css`: **0 errores**.
   - `npm run check:muni360-public`: **39 archivos públicos** verificados.
   - `npm run test:server` (PGlite): **198/198** aprobadas (incluidas las pruebas nuevas `puente-utilidades.test.cjs` y `retirar-piloto.test.mjs`).
   - `npm run check:server:browser` (Edge): aprobados `browser-flow.cjs` (106 llamadas API en los 3 portales), `grupos-browser.cjs` y `deporte-browser.cjs`.

**Estado previo a habilitar el aviso semanal:** `server/supabase/tools/MantenimientoOriginal.gs` del repositorio incorpora alertas semanales por correo los viernes a coordinadores (soportadas por el servidor); se mantiene en producción la versión `54a49211…` hasta recibir autorización expresa. También queda pendiente confirmar/vaciar la papelera de `ugiccba@gmail.com` solo si Dirección lo decide.

### Aviso semanal de asistencia a Coordinación · 02/12/2026

Dirección autorizó el correo de asistencia de los viernes. El puente de la planilla madre revisa la cola en su primera pasada a partir de las 09:00 (hora argentina), con el disparador existente de 5 minutos. Cada coordinación recibe un aviso por actividad con sus grupos activos con inscripciones vigentes y sin ninguna marca de presente, ausente o tarde desde el viernes anterior. Las marcas de semáforo sin asistencia quedan fuera del cálculo y un cambio de nombre conserva el historial por ID del grupo. Si no hay grupos que cumplan el criterio, no se genera correo.

Migración 036 aplicada en Supabase. La consulta de verificación evaluó 25 actividades, con cero grupos pendientes, cero avisos en cola y ejecución directa denegada al rol anónimo. Apps Script publicado con clasp desde una copia del proyecto activo. Los cinco archivos se verificaron por SHA-256 tras descargar de nuevo, con único cambio en `MantenimientoOriginal.gs` (`dbebee7c…`). Se actualizó la copia local privada de publicación. Pasaron 199 pruebas del servidor y los tres recorridos en Edge con datos ficticios. Pendiente verificar el primer envío programado cuando haya un grupo que cumpla el criterio.

### Baja directa desde el plantel de Colonia

Coordinación y Dirección pueden confirmar una baja individual desde Padrón → Plantel actual. Muni360 mantiene la inscripción inactiva con el mismo ID, conserva asistencias, evaluaciones y fichas, y encola el retiro de su fila vinculada en CargaPadron. Mientras siga presente el ID anterior, la revisión de Sheets bloquea su reactivación. Un alta futura con una fila nueva puede reincorporar a la misma persona.

La prueba usa datos ficticios y cubre permisos, revisión mensual, reintentos, edición simultánea, recuperación e historial. La publicación requiere aplicar la migración 038 en orden, actualizar el puente institucional, publicar la función y finalmente el portal.

Estado de publicación: validación en una rama aislada. Producción continúa en la migración 036. La migración 037 existente en el trabajo local de seguridad debe publicarse antes de aplicar la 038. Este cambio no incluye la 037 ni los cambios locales asociados.

### Colonia por mes y vista de padrón completo · 04/12/2026

Se integró la baja individual sobre main con migración 037 y la lectura por turnos del puente. La sincronización de planes se suma al turno de Colonia. En Padrón, **Todos** reúne los planteles de la actividad actual sin cambiar la selección de grupo de asistencia y evaluaciones. Coordinación y Dirección pueden elegir mes y grupo de Colonia y abrir la pestaña correspondiente para editar la planificación.

Drive verificado mediante lectura posterior a la escritura: **48** filas en Colonia 2026-12, **119** en Colonia 2027-01 y **38** casos para confirmar en Colonia por confirmar. CargaPadron oficial conservó sus **48** filas de diciembre. Los planes mensuales permiten cargar y revisar por adelantado. El recambio vigente sigue pasando por CargaPadron y la revisión de altas, pases y bajas. Los casos sin grupo, identidad o participación confirmada quedan registrados en la planilla institucional.

Se verifica con datos ficticios que consultar enero no cambia el padrón vigente y que la vista completa no cambia el equipo activo.

**Publicación del 04/12/2026.** PR #38 integrado como 3951d6c. GitHub aprobó las pruebas del sitio, del paquete público, del servidor y los recorridos de navegador. Supabase aplicó en orden las migraciones 038 y 039 tras la 037. Edge Function muni360 v36 publicada a las 11:16:42 ART y comparada byte a byte con los once archivos de la revisión. El puente se publicó a las 11:16:30 ART y la relectura de los cinco archivos confirmó el único cambio esperado. Su primera lectura de los planes a las 11:17:15 ART registró diciembre 48 y enero 119, con cola vacía. La carga vigente de Colonia quedó en 48. Los 38 casos de conciliación siguen identificados en Colonia por confirmar y requieren datos de inscripción, grupo o participación antes de incorporar.

## 11/12/2026 · Ícono nuevo de Muni360 en la web (rama `muni360/icono-nuevo`, sin publicar)

- Qué: favicon, ícono de celular (apple-touch) e íconos de instalación (normal y maskable) con la identidad aprobada (escudo C.C.B.A. original sobre "Muni360", Outfit ExtraBold). Fuente: `docs/identidad/muni360-icono-referencia.png` del repo Android.
- Dónde: sólo páginas de Muni360 (portal unificado, Deportes, Colonia, COYFD, administración, encuesta y competencia). No cambia `assets/images/favicon.png` ni el favicon general de ugiccba.com.ar ni Comunidad.
- Nuevo `muni360/muni360.webmanifest` con `display: browser` para no afectar el ingreso con Google.
- Verificado: `npm run test:muni360` (237 pruebas), `check:muni360-public`, prueba de integridad del paquete y `lint:js`.
- Pendiente: visto bueno de Juan para publicar (fusionar a `main`). A 16 px sólo se distingue el escudo.
