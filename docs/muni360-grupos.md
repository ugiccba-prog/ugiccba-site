# Muni360 · Equipos y grupos con identidad permanente

Objetivo: que Coordinación cree, renombre y archive sus equipos/grupos/tiras desde el Google Sheets de cada actividad, sin depender de Dirección UGI. Este documento registra las decisiones y el estado de cada etapa. Si contradice a la propuesta original, manda este documento.

## Decisiones (01/12/2026)

| Tema | Decisión |
|---|---|
| Identidad | Cada par **Equipo/Grupo + Tira/Subgrupo** de una actividad es un grupo con ID permanente (`mc_private.grupos.id`, UUID). Renombrar no crea otro grupo. |
| Nombres | Únicos dentro de la actividad, sin distinguir mayúsculas, tildes, espacios ni signos (`Sub 13` = `sub-13`). Incluye los archivados: volver a usar un nombre archivado es **reactivarlo**. Actividades distintas son independientes aunque usen el mismo nombre. Sin nomenclatura obligatoria. Tira vacía = `General`. |
| Duración | Los grupos duran entre temporadas: se archivan al terminar y se reactivan si vuelven. |
| Borrado | Nunca. Sólo se archivan (la base rechaza `DELETE`; el historial no se modifica). |
| Archivar | Sólo sin personas activas. Un grupo archivado no recibe personas, asistencias ni evaluaciones. |
| Asignaciones de profes | Se guardan con el ID. Al archivar quedan **en pausa** (el Profe deja de ver el grupo); al reactivar vuelven. Guardar asignaciones desde el panel no borra las que están en pausa. |
| Historial | Cada fila de padrón, asistencia y evaluación guarda `grupoId`. Una persona que cambia de grupo conserva su ID; sus asistencias y evaluaciones anteriores siguen apuntando al grupo de ese momento. Las temporadas archivadas conservan el nombre de su momento y reciben el ID. |
| Permisos | Dirección UGI: todas las actividades. Coordinación: sólo sus actividades. Profe: sólo consulta sus grupos asignados y activos. Consulta: consulta sin administrar. |
| Unir grupos | Etapa posterior, no prioritaria. Columna `unido_a` reservada. Mueve personas activas, no toca registros históricos y no traslada asignaciones sin confirmación de Coordinación. |

### Cómo se guarda (variante elegida)

El ID es la identidad; el nombre vigente es una etiqueta única. Las claves internas de `mc_private.records` y `versions` siguen armándose con el nombre vigente, que es único, y cada fila lleva además `grupoId`. Al renombrar, una sola transacción cambia la etiqueta de la temporada vigente (padrón, asistencias, evaluaciones, inscripciones, alertas abiertas, cuestionarios y asignaciones) sin tocar ningún ID.

Se eligió así porque el portal, el puente de Sheets, Inteligencia, el panel y Competencia leen la etiqueta directamente y siguen funcionando sin cambios. La alternativa, reescribir todas las claves con el ID, obligaba a cambiar unas 300 referencias del portal y a coordinar un despliegue en modo de sólo lectura, sin ganar garantías.

## Etapas

| # | Etapa | Estado |
|---|---|---|
| 1 | Identidad permanente, estructura, permisos e historial | **Hecha en la rama `claude/muni360-permanent-group-identity-sxeg1j`, sin desplegar** |
| 2 | Pestaña `Equipos` por actividad y desplegables dependientes en `CargaPadron` | Pendiente |
| 3 | Integración con **Revisar padrón desde Sheets** (grupos nuevos, renombrados y archivados en la misma revisión) | Pendiente |
| 4 | Pruebas completas con Colonia | Pendiente |
| 5 | Pruebas con un deporte con varias categorías y tiras | Pendiente |
| 6 | Las 25 actividades | Pendiente |

## Etapa 1 · Qué se hizo

### Migración `031_grupos.sql`

- **Tablas:** `mc_private.grupos` (`id`, `activity`, `equipo_grupo`, `tira`, `name_key`, `estado` activo/archivado, `unido_a`, `origen` migracion/padron/muni360/sheets, autor y fechas) y `mc_private.grupos_historial` (ALTA, RENOMBRE, ARCHIVO, REACTIVACION, UNION; antes/después, autor, operación). Con RLS y sin permisos para `anon`/`authenticated`. Índice único `(activity, name_key)`.
- **Funciones de normalización:** `grupo_fold`, `grupo_clave` (igual a `grupoClave` en `domain.mjs`).
- **Migración de las claves actuales** (`mc_private.grupos_migrar`, idempotente):
  1. Junta los pares de padrón, asistencias, evaluaciones, temporadas archivadas, asignaciones de profes e inscripciones.
  2. Crea un grupo por par normalizado. Si hay grafías distintas (`Mini`/`mini`), conserva la que tiene más personas activas y registra las variantes en el historial.
  3. Queda **activo** si tiene personas activas o profes asignados; si no, **archivado**.
  4. Pone `grupoId` y el nombre registrado en cada fila de la temporada vigente; unifica los documentos de padrón de grafías distintas. **Si dos grafías tienen asistencias o evaluaciones del mismo día, la migración se cancela** y pide unificarlas.
  5. Agrega `grupoId` a las temporadas archivadas (sin cambiar sus nombres) y a cada asignación de profe. Sólo cambia la `revision` del usuario, no la `version`: nadie tiene que volver a ingresar.
  6. Completa `grupo_id` en inscripciones, alertas de Inteligencia y cuestionarios (por disparador).
  7. Encola la nueva proyección de Sheets.
- **Escritura** (`commit_snapshot`): cada fila recibe el ID del grupo de su etiqueta. Un par nuevo sólo se crea desde una carga de padrón (`origen='padron'`). Se rechaza:
  - un grupo inexistente en asistencias o evaluaciones;
  - un nombre que difiere sólo en mayúsculas o tildes de uno registrado;
  - datos nuevos en un grupo archivado.
- **`public.mc_grupos`:** `list`, `crear`, `renombrar`, `archivar`, `reactivar`, con permisos por rol y actividad, bloqueo del padrón, respeto del modo mantenimiento y del borrado de prueba pendiente, reintento idempotente por `requestId`, evento en Cambios (`GRUPO_*`) y nueva proyección de Sheets.
- **`mc_team_access`:** lista los grupos activos del catálogo (también los que todavía no tienen personas), guarda el ID y conserva las asignaciones en pausa.
- **Respaldos:** cada actividad del respaldo incluye `grupos` y `gruposHistorial`. Al restaurar se recrean con el mismo ID; un respaldo anterior a 031 se migra con las mismas reglas.

### Edge Function (v31)

- `domain.mjs`: `grupoClave`, `grupoDelCatalogo`. La revisión del padrón usa el nombre registrado, marca error en grupos archivados y devuelve `gruposNuevos`.
- `core.mjs`: rutas `/api/grupos/list|crear|renombrar|archivar|reactivar` (sin pantalla: las usará la etapa 3); catálogo en la revisión y aplicación del padrón y en las altas manuales. Sin la migración 031 se comporta como antes.
- `policy.mjs`: una asignación compara IDs cuando la fila y la asignación los tienen e ignora las asignaciones en pausa.

El portal, `CargaPadron` y el puente de Sheets no cambian en esta etapa.

### Pruebas

- `server/supabase/tests/grupos.test.mjs` (8 pruebas, datos ficticios): migración con variantes, temporada archivada, asignaciones, inscripciones, alertas y cuestionarios; idempotencia; corte ante asistencias duplicadas por grafía; permisos por rol y actividad; mismo nombre en dos actividades; base que impide borrar; renombre que conserva IDs, asistencias, evaluaciones y asignaciones; archivo bloqueado con personas activas; asignación en pausa y reactivación; padrón desde Sheets con nombre registrado, grupo nuevo y grupo archivado; rechazos directos en la base.
- `core.test`, `reset-pruebas.test`, `maintenance.test` (respaldo y restauración con grupos) y `browser-flow.cjs` ahora aplican 031.
- Compatibilidad comprobada en las dos direcciones: el código actual de la Edge Function (v30) pasa `core`, `reset-pruebas`, `maintenance` y el recorrido en navegador con 031 aplicada; el nuevo pasa toda la suite sin 031.

### Limitaciones conocidas de la etapa 1

- Renombrar crea una pestaña `Asist · <nombre nuevo>` y la anterior queda como «Sin registros de esta temporada». En la etapa 2 se identificarán las pestañas por ID (metadato `muni360.grupoId`) para renombrarlas en lugar de crear otra.
- Una carga sin conexión hecha con el nombre anterior a un renombre se rechaza con conflicto; hay que actualizar y volver a cargar.
- Las versiones (`mc_private.versions`) del nombre anterior quedan sin uso; no afectan el control de conflictos porque cada guardado compara también el documento completo.
- Un cuestionario o alerta de un par que no existe en ningún padrón queda con `grupo_id` vacío.

## Despliegue de la etapa 1 (pendiente, requiere aprobación)

No se aplicó nada en producción. Orden propuesto:

1. **Consulta de sólo lectura** en Supabase para ver qué va a pasar. Grafías distintas del mismo grupo y asistencias/evaluaciones del mismo día que cortarían la migración:

   ```sql
   with pares as (
     select d.activity, d.kind, d.key, r->>'categoria' g, coalesce(nullif(btrim(r->>'equipo'),''),'General') t
     from mc_private.records d cross join lateral jsonb_array_elements(coalesce(d.data->'rows','[]')) r
     where d.kind in ('padron','asistencia','evaluaciones'))
   select activity, lower(btrim(g)) || ' · ' || lower(btrim(t)) as grupo, array_agg(distinct g || ' · ' || t) as grafias
   from pares group by 1,2 having count(distinct g || ' · ' || t) > 1;
   ```

   Para ver los documentos de grafías distintas que caerían en la misma clave, aplicar 031 en una rama de Supabase o correr la migración dentro de una transacción con `rollback`.
2. Confirmar que no haya un borrado de prueba pendiente.
3. Aplicar `031_grupos.sql`. Es una sola transacción; si encuentra un problema no cambia nada.
4. Revisar el aviso `Equipos/grupos migrados` y `select activity, equipo_grupo, tira, estado from mc_private.grupos order by 1,2,3`.
5. Desplegar la Edge Function `muni360` (v31) con el procedimiento de `AGENTS.md`: los 11 archivos, primero en una función de verificación y comparación byte a byte.
6. Comprobar en Colonia: lectura, asistencia de un Profe, revisión del padrón y `function_logs`.

No hace falta actualizar Apps Script ni el portal, ni pasar a modo de sólo lectura: la base con 031 acepta la Edge Function anterior y la nueva funciona sin 031.

## Guía para revisar la etapa 1 (personas o IA)

Leer antes [AGENTS.md](../AGENTS.md) y este documento. Archivos a revisar, en este orden:

1. `server/supabase/sql/031_grupos.sql`: tablas, `grupos_migrar`, `commit_snapshot` (envoltorio), `mc_grupos`, `mc_team_access`, respaldo y restauración.
2. `server/supabase/functions/muni360/domain.mjs` (`grupoClave`, `grupoDelCatalogo`, cambios en `planPadron` y `previewPadron`), `core.mjs` (`catalogoGrupos`, `grupoCanonico`, rutas `/api/grupos/*`) y `policy.mjs` (`equipoAsignado`).
3. `server/supabase/tests/grupos.test.mjs` y los cambios en `core.test.mjs`, `reset-pruebas.test.mjs`, `maintenance.test.mjs` y `browser-flow.cjs` (solo agregan 031 a la cadena de migraciones).

Preguntas concretas para la revisión:

- **Diseño:** ¿alcanza con "ID como identidad + nombre único como etiqueta" para cumplir las definiciones 1 y 4 (renombrar sin crear otra entidad; el historial apunta al grupo de su momento)? La alternativa descartada era reescribir todas las claves de `records`/`versions` con el ID.
- **Migración:** ¿hay datos que `grupos_migrar` pueda clasificar mal (activo/archivado, grafía elegida, documentos de padrón unificados)? ¿El corte ante asistencias o evaluaciones del mismo día con dos grafías es suficiente?
- **Normalización:** `grupo_fold` (SQL) y `fold` (JS) deben dar la misma clave. Revisar caracteres no latinos y la diferencia entre `[:alnum:]` y `\p{L}\p{N}`.
- **Concurrencia:** `mc_grupos` toma el bloqueo exclusivo 3602027, el mismo del padrón. Las escrituras normales toman el compartido. ¿Puede un renombre cruzarse con una asistencia en curso? (El `commit` compara documento antes/después y reintenta.)
- **Permisos:** Coordinación fuera de su actividad, Profe y Consulta no pueden escribir; el Profe solo ve lo asignado y activo. ¿Falta algún camino?
- **Compatibilidad:** la Edge Function v30 con 031 y la v31 sin 031 funcionan (probado). ¿Queda algún caso sin cubrir, por ejemplo colas sin conexión de los navegadores?
- **Respaldos:** cada actividad incluye `grupos` y `gruposHistorial`; un respaldo anterior a 031 se migra al restaurar.
- **Limitaciones aceptadas** (ver arriba): pestaña `Asist · …` duplicada al renombrar hasta la etapa 2; versiones viejas sin uso; carga sin conexión con nombre anterior rechazada.

Comandos para reproducir (ver `AGENTS.md`):

```bash
npm ci && npm ci --prefix pilots/supabase
export MUNI_PGLITE_MODULE=$PWD/pilots/supabase/node_modules/@electric-sql/pglite
node --test server/supabase/tests/grupos.test.mjs   # 8 pruebas de esta etapa
npm run test:server                                  # 141
MUNI360_PLAYWRIGHT_MODULE=$PWD/pilots/supabase/node_modules/playwright npm run check:server:browser
npm run test:muni360 && npm run test:mental && npm run lint:js && npm run lint:css && npm run check:muni360-public
```

Nada de esto toca producción: no aplicar 031 ni desplegar la Edge Function sin aprobación de Dirección UGI.
