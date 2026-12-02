# Muni360 · Traspaso: qué falta publicar de las planillas (02/12/2026)

Documento autocontenido para que otra IA (o una persona) termine el trabajo. Leer antes [AGENTS.md](../AGENTS.md) y [muni360-planillas-ciclo-de-vida.md](muni360-planillas-ciclo-de-vida.md).

**Traspaso cerrado.** La función v34, el puente y el portal están publicados. Dirección UGI completó el ensayo en Judo. El registro del ensayo y sus límites está en [continuidad](muni360-continuidad.md). Los pasos 1–3 que siguen se conservan como referencia histórica.

## Instrucciones originales del traspaso

> Trabajás en el repositorio `ugiccba-prog/ugiccba-site`, rama `feature/muni360-sheets-v2` (commit `765119e` o posterior). Leé `AGENTS.md`, `docs/muni360-planillas-ciclo-de-vida.md` y `docs/muni360-traspaso-pendientes.md`. La base de datos de producción (migraciones 033 y 034) y el puente de Apps Script ya están publicados. Falta: (1) desplegar la Edge Function `muni360` desde esa rama, (2) integrar la rama en `main` para publicar el portal, (3) verificar en producción, (4) los pendientes menores de la última sección. No uses datos reales de menores. No borres datos de Supabase. Verificá cada paso y registralo en `docs/muni360-continuidad.md`.

## Estado en producción (verificado el 02/12/2026 00:20 UTC)

| Pieza | Estado |
|---|---|
| Supabase `kaalffshnrkxviqaymhv` | Migraciones **033** y **034** aplicadas. 25/25 destinos `active`, 24 usuarios, 25 lecturas listas. |
| Puente Apps Script (`SheetsInstitucional.gs`, `PlantillasMuni360.gs`) | Publicado con clasp; coincide por SHA-256 (`609803ca…` y `93256dd6…`). Respaldo del código anterior: `C:\Users\Juan Machado\Projects\Muni360-Privado\respaldo-src-20261201`. |
| Primer ciclo del puente nuevo | Cola 10 → 7, cero errores, primera confirmación (`sheet_confirmed_at`) registrada. |
| Edge Function `muni360` | **v33 (sin cambios).** Compatible con la base nueva. Falta la versión de la rama (`core.mjs` agrega `/api/sheets/status`, `/retire`, `/retire/cancel`, `/reconnect` y endurece `/api/sheets/sync`). Los otros 10 archivos no cambiaron. |
| Portal `/muni360/` | Sin publicar. La rama está subida a GitHub, sin PR integrado. |

## Paso 1 · Desplegar la Edge Function

Se hizo a mano por el conector de Supabase en sesiones anteriores, pero **no permite comparar byte a byte lo que se sube**, así que se recomienda la CLI:

```powershell
cd "C:\Users\Juan Machado\.codex\worktrees\muni360-sheets\ugiccba-site"
npx supabase login
npx supabase functions deploy muni360 --project-ref kaalffshnrkxviqaymhv --no-verify-jwt
```

Verificar: descargar la función publicada y comparar con `server/supabase/functions/muni360/` (los 11 archivos). Mirar los registros de la función unos minutos. Lo que debería verse: `POST` sin token a `/api/sheets/status` → 401 `Ingresá con Google`.

Si hay que volver atrás: `git show ef7c961:server/supabase/functions/muni360/core.mjs` es la versión v33 de `core.mjs`; los demás archivos son iguales en la rama y en `main`.

## Paso 2 · Integrar el portal

PR: https://github.com/ugiccba-prog/ugiccba-site/pull/new/feature/muni360-sheets-v2

Antes de integrar, comprobar los cuatro controles de GitHub Actions. Después de integrar, GitHub Pages publica `/muni360/`. Verificar que el HTML publicado coincide por SHA-256 con `muni360/index.html` de `main`.

No hay GitHub CLI en la PC de Juan; se hace desde el navegador o con otra herramienta con acceso.

## Paso 3 · Verificación en producción (con una cuenta Dirección UGI)

1. Entrar a `/muni360/` como Dirección UGI: debe verse el texto de estado de Sheets junto a los botones.
2. **Crear o regenerar planilla** → «Solicitud recibida…», luego «Procesando…», luego «Sheets confirmado tras leer Google». Nunca debe decir «verificado» antes de la confirmación.
3. **Actualizar vistas de Sheets** con la cola pendiente → debe responder que la copia todavía no está confirmada.
4. Probar el retiro sólo con la actividad menos usada y con la ayuda de Dirección, siguiendo el protocolo de [muni360-planillas-ciclo-de-vida.md](muni360-planillas-ciclo-de-vida.md): primero un caso bloqueado (editar una fila de CargaPadron sin esperar la lectura → debe negarse), después uno limpio, y **reconectar** al terminar. El archivo y sus permisos no deben cambiar.
5. Consultas de control (sólo lectura):

```sql
select estado, count(*) from (
  select (mc_private.sheet_status('<uid del propietario>', name)->>'estado') estado
  from mc_private.activities where enabled) s group by 1;
select count(*) outbox, count(*) filter (where last_error_at is not null) con_error from mc_private.outbox;
select activity, state from mc_private.sheet_targets where state<>'active';
```

## Pendientes menores (código)

1. `PlantillasMuni360.gs` (`mc_prepare_sheet_templates`, migración 011) lista una planilla retirada como una más en el índice: agregar `state` a esa respuesta y mostrarla como «Retirada».
2. `SheetsCompleto.gs` (variante histórica) no recibió los cambios de aislamiento por planilla ni de adopción de archivos huérfanos. Decidir si se retira o se actualiza.
3. Aviso visible dentro de una planilla retirada (hoy una persona que edite CargaPadron no sabe que no se lee).
4. Recorrido en navegador del retiro (`check:server:browser` no lo cubre; hoy sólo hay prueba de código fuente de la interfaz).
5. Probar con archivos de Google de prueba (cuenta propietaria): retiro con CargaPadron editada a mano, dos disparadores a la vez, archivo borrado entre pasos.
6. `AGENTS.md` y la guía de despliegue ya describen 034; actualizar la versión de la función cuando se publique.

## Reglas que no se pueden saltar

- Datos de menores: sólo ficticios en commits, pruebas y herramientas externas.
- Nunca editar `muni360/` a mano: `npm run build:muni360-public` y `npm run check:muni360-public`.
- Pruebas antes de publicar (en esta PC, con `MUNI_PGLITE_MODULE=$PWD/pilots/supabase/node_modules/@electric-sql/pglite`): `npm run test:muni360` (227), `npm run test:server` (191), `npm run test:mental` (15), `npm run lint:js`, `npm run lint:css`, y con `MUNI360_BROWSER_PATH` apuntando a Edge: `npm run check:server:browser`.
- No saltear ni desactivar pruebas; documentar cada cambio en `docs/muni360-continuidad.md`.
