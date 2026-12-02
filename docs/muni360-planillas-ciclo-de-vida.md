# Muni360 · Ciclo de vida de las planillas de Sheets (migración 034)

Estado al 02/12/2026 00:20 UTC (01/12 21:20 ART): **base y puente publicados; falta la Edge Function y el portal.** Rama `feature/muni360-sheets-v2` subida a GitHub, sin integrar en `main`.

| Pieza | Estado | Verificación |
|---|---|---|
| Migraciones 033 y 034 | **Aplicadas en producción** (con autorización de Dirección) | 25/25 destinos activos, 24 usuarios, 25 lecturas listas y recientes, la cola de 10 trabajos intacta; `anon` no ejecuta `mc_sheet_status` y sigue ejecutando `mc_worker_jobs` |
| `SheetsInstitucional.gs` y `PlantillasMuni360.gs` | **Publicados con clasp** | Se descargaron con `clasp pull` y coinciden por SHA-256 (`609803ca…` y `93256dd6…`). Respaldo previo en `Projects\Muni360-Privado\respaldo-src-20261201` |
| Primer ciclo del puente nuevo | Funciona | La cola bajó de 10 a 7, cero errores, primera `sheet_confirmed_at` registrada |
| Edge Function `muni360` (v33 → nueva) | **Pendiente** | Sin sesión de la CLI de Supabase no hay despliegue verificable (ver abajo) |
| Portal (`/muni360/`) | **Pendiente** | Rama subida; falta integrarla en `main` |

Mientras falte la Edge Function, la versión 33 sigue sirviendo con la base nueva: no existen aún las rutas de estado, retiro y reconexión, y `Actualizar vistas` mantiene su comportamiento anterior.

## Qué resuelve

1. **Retiro seguro** de la planilla de una actividad, con suspensión de la sincronización, respaldo verificado y reconexión.
2. **Indicador de conexión honesto**: distingue solicitud recibida, procesamiento, confirmación tras leer Google y error.
3. **Una planilla caída no frena a las demás**, y un archivo creado por Drive cuyo aviso se perdió no se duplica.
4. **Libros nuevos** (madre y padrón general) que no duplican archivos si se reintenta la creación.

## Hallazgos reproducidos antes de corregir

| Hallazgo | Cómo se reprodujo | Corrección |
|---|---|---|
| «Sheets verificado» con una regeneración en cola | La solicitud de Dirección (033) reutiliza la versión actual, que ya figuraba como proyectada. `/api/sheets/sync` sólo comparaba versiones: devolvía «verificado» con la solicitud sin procesar. Prueba: `sheet-lifecycle.test.mjs` y `sheet-lifecycle-routes.test.mjs` | «Verificado» exige cola vacía y una confirmación posterior a releer Google. Estado nuevo `mc_sheet_status` |
| Una planilla con error frenaba a las demás | El puente recorría los trabajos con un `forEach` sin aislamiento: la primera excepción cortaba el resto y la lectura de CargaPadron. Además la cola ordena por fecha: con 5 trabajos que fallan siempre, no avanzaba ninguno. Prueba en `bridge.test.cjs` | Cada planilla se procesa aparte; el fallo se anota (`mc_worker_projection_failure`), pasa al final de la cola y el disparador informa al terminar |
| Archivo creado y respuesta perdida | `Sheets.Spreadsheets.create` y luego guardar la propiedad: si se perdía entre ambos, el reintento creaba otro archivo. Si se perdía antes de escribir la marca, el destino quedaba rechazado para siempre | Se busca en Drive un archivo propio con el mismo título y marca vacía o correcta: se adopta. Dos candidatos detienen el proceso. Un destino propio sin marca la recibe; uno registrado en el servidor nunca |
| Libros madre y padrón general duplicables | `SpreadsheetApp.create` y luego guardar la propiedad, con el mismo riesgo | Adopción por título exacto, propietario y pestañas conocidas; dos candidatos detienen el proceso |

## Estados de la copia a Sheets

`mc_sheet_status` (sólo Dirección UGI propietaria) devuelve:

| Estado | Significa | Cómo se llega |
|---|---|---|
| `solicitada` | Solicitud recibida; el puente todavía no la tomó | `mc_request_sheet_projection`, o un cambio de datos |
| `procesando` | El puente la tomó hace menos de 10 min; falta la confirmación | `mc_worker_jobs` marca `claimed_at` e `intentos` |
| `error` | El último intento falló; se reintenta y se muestra el detalle sin datos personales | `mc_worker_projection_failure` |
| `sincronizado` | Cola vacía y confirmación posterior a leer Google | `mc_worker_projection_ack` |
| `retirando` / `retirada` | Ver más abajo | |
| `sin_planilla` | La actividad todavía no tiene destino | |

El portal consulta el estado cada 15 s (hasta 10 min) mientras haya algo en curso. **«Solicitud recibida» nunca se presenta como verificada.** `Actualizar vistas de Sheets` responde 409 con el motivo si el estado no es `sincronizado`.

## Retiro seguro

**Qué hace:** suspende la sincronización del destino. **No** borra ni modifica el archivo, sus pestañas ni sus permisos, y no toca datos de Supabase. No usa el flujo de borrado de pruebas. Quién: sólo Dirección UGI propietaria.

Recorrido: botón **Retirar planilla** (portal) → `/api/sheets/retire` (Edge) → `mc_request_sheet_retirement` (SQL) → `procesarRetirosUGI` (Apps Script) → `mc_retire_worker` (SQL).

**Bloqueos (el destino sigue sincronizando y no queda nada a medias):**

- Borrado de prueba pendiente de esa actividad.
- Copia solicitada, en proceso o con error (cola con trabajos) o cambios que todavía no llegaron a Sheets.
- Lectura de CargaPadron incompleta (lote sin terminar), no lista o de más de 15 minutos.
- La revisión del padrón (misma regla que «Revisar padrón desde Sheets») propone algo sin aplicar: altas, pasajes, reactivaciones, correcciones, bajas propuestas, filas con errores, conflictos, o altas/renombres/archivos/reactivaciones de Equipos.
- La revisión cambió mientras se pedía el retiro (revisión del padrón distinta).
- El navegador tiene cargas sin confirmar de esa actividad.

**Pasos y qué pasa si se corta cada uno:**

1. *Solicitud.* Una fila `sheet_retirements` (`requested`) y `sheet_targets.state='retiring'`, en una transacción con la actividad bloqueada. Doble clic o reintento con la misma clave devuelven el mismo retiro; otra clave devuelve el retiro abierto. Desde `retiring` no se encolan trabajos (disparador `outbox_state_guard`), no se aceptan lecturas de CargaPadron ni Equipos, ni confirmaciones de copia; `mc_worker_targets` ya no entrega el destino.
2. *Lectura sin escritura.* El puente verifica la marca del archivo y vuelve a leer CargaPadron y Equipos **sin escribir**. Si la huella no coincide con la última lectura (fila nueva, editada o borrada, Equipos distinto): cierra el retiro como definitivo y no guarda nada.
3. *Respaldo.* Guarda `Muni360-retiro-<id>.json.gz` en la carpeta privada del propietario (la misma de los respaldos de borrado; si no es privada, aborta), lo relee y registra su SHA-256. Si se corta aquí, el reintento reutiliza el mismo archivo.
4. *Relectura.* Si la planilla cambió durante el respaldo: definitivo, no se retira (el respaldo queda guardado).
5. *Confirmación.* El servidor verifica el respaldo, que no haya un borrado pendiente y que la lectura coincida; marca `retired`, guarda el respaldo en el destino y vacía la cola. Es idempotente: una confirmación repetida no hace nada.

Un fallo común se reintenta hasta 3 veces; al tercero, o ante un fallo definitivo, o a la hora de abierto, el retiro se cierra y **el destino vuelve a sincronizar solo**. Dirección puede cancelar mientras está `retirando`; una confirmación tardía del puente después de cancelar se rechaza.

**Qué se conserva:** archivo, permisos, ID de planilla (`sheet_targets.sheet_id`, el enlace `padron/link` sigue funcionando), datos, historial y el respaldo. Lo que no pasa: la revisión del padrón desde Sheets y la proyección de esa actividad mientras esté retirada. Quien edite CargaPadron en una planilla retirada no será leído; hay que avisar a Coordinación (pendiente de mejora: un aviso dentro del archivo).

## Reconexión

Botón **Reconectar planilla** → `/api/sheets/reconnect` → `mc_reconnect_sheet`. Vuelve a `active` con el **mismo** archivo, exige una lectura nueva de CargaPadron (`ready=false`, sin atajo por huella) y encola la regeneración. El puente comprueba la marca del archivo al sincronizar: si el archivo ya no existe o no es el de la actividad, queda en `error` y se informa. Los cambios hechos en la planilla mientras estuvo retirada llegan como cargas a revisar en Muni360. Un retiro cerrado queda en `sheet_retirements` como historial.

## Libros nuevos

Sin cambios de diseño respecto del commit anterior (madre independiente sin deportistas, con enlaces a los destinos **vigentes**: ahora los retirados no figuran; padrón general vacío con Personas e Inscripciones y columnas para IDs futuros; orden Resumen, CargaPadron, Padrón, grupos activos y resto). Se sumó la adopción de archivos huérfanos y la prueba de alta y renombre de grupos en el orden de pestañas. La pestaña histórica `Padron` se respeta.

## Qué se comprobó

**Local, con datos ficticios, Google simulado y base PGlite (migraciones 001–034):**

- `sheet-lifecycle.test.mjs` (SQL): estados, permisos, fallo y reordenamiento de la cola, todos los bloqueos del retiro, doble clic, falla entre pasos, respaldo distinto, confirmación repetida o tardía, cancelación, vencimiento, reconexión, y que datos, permisos y destinos no cambian.
- `sheet-lifecycle-routes.test.mjs` (Edge + SQL): permisos de Dirección, Coordinación y Profe (los dos últimos rechazados en todas las rutas); «verificado» no aparece con una regeneración en cola; retiro bloqueado por cargas sin aplicar; retiro y reconexión de punta a punta; el Profe sigue leyendo el padrón de una actividad retirada.
- `sheet-retire-bridge.test.cjs` (Apps Script): respaldo privado, cero escrituras en la planilla, cargas sin leer, Equipos sin leer, edición simultánea, carpeta compartida, planilla ajena, respaldo corrupto, confirmación perdida y reintento sin duplicar, tres fallas y que los registros no llevan nombres ni IDs de archivo.
- `bridge.test.cjs` y `muni360-sheet-templates.test.cjs`: aislamiento por planilla, adopción de archivos huérfanos (uno, dos, ajenos, papelera), marca faltante, alta y renombre de grupos, libros institucionales y portal.
- Completo: 227 pruebas del portal, 191 del servidor, 15 del Gimnasio Mental, lint JS/CSS, `check:muni360-public` y los tres recorridos de `check:server:browser` en Edge (Windows).

**Simulado (no probado contra el servicio real):** Google Sheets, Drive, permisos del archivo, la carpeta privada, el bloqueo de script de Apps Script y la concurrencia real entre sesiones. La concurrencia se probó por intercalado secuencial de las llamadas; la garantía real se apoya en `for update` sobre la fila de la actividad, que serializa solicitud, confirmación y retiro.

**Comprobado en entorno real:** nada. No se tocó Supabase ni Google de producción.

## Pendiente

- Aplicar 034 en un entorno separado y repetir las pruebas con archivos de Google de prueba (cuenta propietaria) antes de producción: retiro con CargaPadron editada a mano, doble ejecución simultánea del disparador, borrado de Drive entre pasos.
- Recorrido en navegador del retiro (la interfaz sólo tiene prueba de código fuente y los recorridos existentes siguen en verde).
- El índice de planillas de `PlantillasMuni360.gs` (`mc_prepare_sheet_templates`) todavía lista una planilla retirada como una más.
- `SheetsCompleto.gs` (variante histórica) no recibió estos cambios; sólo `SheetsInstitucional.gs` y `PlantillasMuni360.gs`.
- Aviso visible dentro de un archivo retirado.
- La lista de PR abiertos no se pudo consultar desde esta PC (sin GitHub CLI); el commit anterior informa cero. `main` local coincide con `origin/main` (`ef7c961e`).

## Puesta en marcha

**Hecho el 01/12/2026:** pasos 1 y 3. **Falta:** 2 y 4. Para el paso 2 la CLI de Supabase necesita una sesión (`npx supabase login`, o la variable `SUPABASE_ACCESS_TOKEN`); transcribir los 11 archivos a mano por el conector no permite comparar byte a byte, así que no se hizo.

Orden: (1) aplicar `034_sheet_lifecycle.sql` (después de 033; es transaccional y no toca registros); (2) desplegar `server/supabase/functions/muni360/` (11 archivos, `verify_jwt: false`, comparar byte a byte); (3) publicar `SheetsInstitucional.gs` y `PlantillasMuni360.gs`; (4) integrar y publicar el portal. Si el puente nuevo queda publicado antes que 034, la primera llamada a `mc_retire_worker` falla y se ignora (se registra) sin afectar la sincronización; si 034 se aplica antes que el puente, el puente viejo sigue funcionando (sólo ve destinos activos). Reversión: el puente y la función previos siguen siendo compatibles con la base nueva.
