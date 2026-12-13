# Muni360 · Despliegue de cambios en Supabase y Google Sheets

## Reloj de operaciones y tablero · 13/12/2026

Edge Function `muni360` **v37** desplegada el 13/12/2026 desde `main` (`bc0c3dc`, PR #39). Descarga cotejada 11/11 con GitHub, `verify_jwt: false` sin cambios y comprobación del tablero sin sesión HTTP 401. SHA-256 del paquete: `938c87f60cba21d378e8adfa04d02ee4600cf9cb1b79c189a814fe8952c6d723`. Sólo cambia el uso del reloj en `core.mjs`: el tablero y el guardado consultan la misma fuente y en producción sigue siendo la hora del servidor. No requiere una migración SQL, cambios de permisos, republicar el portal ni modificar el puente de Sheets. La regresión se verificó con la base local de prueba y datos ficticios.

## Migración 037 y función v35 (revisión integral) · 04/12/2026

Despliegue en producción (`kaalffshnrkxviqaymhv`) ejecutado el 04/12/2026:

1. **Base de datos:** migración `037_seguridad_y_estabilidad` (`20261204132742`) aplicada después de la `036`. Endurece `comunidad.service`, `reset_pruebas`, `grupos_aplicar`, `worker_jobs_base`, `mc_surveys`, `notices`/`source_tasks`, `inteligencia_scan`, `mc_competencia`, poda `teams` en `mc_private.service`, tolera formato legado en `groups_without_attendance` y agrega políticas RLS `deny_direct` explícitas en `mc_private`.
2. **Edge Function:** `muni360` **v35** desplegada con los 11 archivos (`verify_jwt: false`, `ezbr_sha256: 07bac922a792918a392c337e48af2cea41b7fdc47156fdaed3e602eed31931c3`) tras validación previa en `muni360-verificacion` (`verify_jwt: true`, v8) y restauración del stub `410` (v9). Descarga cotejada 11/11 contra `server/supabase/functions/muni360/`. Por defecto `COMUNIDAD_ENABLED` permanece deshabilitada (`/api/comunidad/*` responde `503 NO_DISPONIBLE`).
3. **Asesores de seguridad (`get_advisors`):** cero errores y cero advertencias; sólo 2 avisos informativos (`INFO`) `rls_enabled_no_policy` en `mc_private.demo_runs` y `mc_private.demo_run_records`.
4. **Frontend:** publicado en `main` (`46bcc7e`); Actions y Pages en verde.
5. **Puente institucional:** `clasp push` desde `apps-script-madre` el 04/12/2026 a las 10:50 ART. La descarga posterior coincide por SHA-256 con `server/supabase/tools/` (`SheetsInstitucional`, `MantenimientoOriginal`, `PlantillasMuni360`, `PuenteUtilidades`) y el manifiesto no cambió. La corrida de las 10:55 ART releyó 25/25 planillas, con la cola vacía. Respaldo previo en `Muni360-Privado\respaldo-src-20261204`.
6. **Opcional, sin hacer:** configurar el secreto `GEMINI_API_KEY` en Supabase si se habilita IA externa en Inteligencia.

## Panel de asistencia por categoría y grupo · 02/12/2026

Cambio validado en la copia local. La Edge Function usa la misma regla de marcas de asistencia para presentes diarios, el total de actividad y el detalle de categorías y equipos. Las marcas sin registrar y los estados antiguos que no equivalen a Presente, Tarde o Ausente quedan fuera del porcentaje. El semáforo sigue contando las observaciones por separado.

La publicación de este ajuste requiere desplegar la carpeta completa de `muni360` según [AGENTS.md](../AGENTS.md) y publicar el paquete del portal por GitHub Pages. El cambio usa el esquema y el puente actuales.

## Padrón y puente institucional · 01/12/2026

La función conserva las marcas históricas de asistencia y reconoce la revisión por ID al editar una evaluación asignada. La lectura cruda de staging se retiró del portal. El puente respeta las actividades reservadas por el borrado y comprueba una captura de la planilla antes de confirmar el vaciado. Un cambio simultáneo deja la operación pendiente, con las filas recuperadas delante de cualquier entrada posterior. El servidor mantiene el bloqueo de un vaciado incierto hasta que se reconcilia la planilla. Estas correcciones usan las migraciones existentes hasta la 032.

Producción usa la Edge Function `muni360` v34, las migraciones hasta la 035 y el puente institucional vinculado a «Muni360 · Planilla madre». Ver [continuidad](muni360-continuidad.md) para el recambio de planillas, la mudanza del puente y las verificaciones.

## Guía de la revisión del 24/11/2026

**Fecha de actualización:** 26/11/2026
**Estado:** Pasos 1 (SQL) y 2 (Edge Function `muni360`, los 11 archivos incluyendo `competencia.mjs` y `competencia-config.mjs`) aplicados y verificados en `kaalffshnrkxviqaymhv` el 26/11/2026. El 27/11/2026 se redesplegó la Edge Function `muni360` (**versión 23**, `verify_jwt: false`) con `policy.mjs` actualizado para habilitar Evaluar sin requerir verificación previa de ficha jugador. Queda para aplicar manualmente en la carpeta privada externa de Apps Script el Paso 3 (`SheetsInstitucional.gs`) si aún no se subió.
**Objetivo:** Guía paso a paso para aplicar en Supabase (SQL + Edge Function) y en el proyecto de Google Apps Script de mantenimiento (`SheetsInstitucional.gs`) los cambios de la revisión integral del 24/11/2026.

---

## Datos del entorno

- **Proyecto Supabase:** `kaalffshnrkxviqaymhv` (`https://kaalffshnrkxviqaymhv.supabase.co`)
- **Edge Function:** `muni360` (fuente en `server/supabase/functions/muni360/`, entrypoint `index.ts`, **`--no-verify-jwt`** porque la función valida criptográficamente el JWT de Firebase mediante `mc_identity`).
- **Puente institucional de Google Sheets (Apps Script):** carpeta privada local `apps-script-madre`, vinculado a «Muni360 · Planilla madre» (`1GOA2_PwHx57yIxTb-RyYBF3uIz3WEFq8A59LajdX5cA`), con 4 archivos: `PuenteUtilidades`, `MantenimientoOriginal`, `SheetsInstitucional` y `PlantillasMuni360`.
- **Frontend público:** `/muni360/` (generado con `npm run build:muni360-public`, publicado vía rama `main` en GitHub Pages).

---

## Paso 1 · Aplicar SQL en Supabase

Ejecutá el siguiente bloque en **Supabase Dashboard → SQL Editor** (o mediante `execute_sql` del MCP de Supabase). Es idempotente (`create or replace function`) y actualiza únicamente las dos funciones modificadas:

1. `public.mc_surveys(p_action text, p jsonb)` (desde `server/supabase/sql/015_surveys.sql`): agrega tope de 500 respuestas por cuestionario y validación del lado servidor de preguntas obligatorias, escala `1–5`, opciones `single`/`multi` y texto en `public_submit`.
2. `mc_private.manage_user_archive(p_action text, p jsonb)` (desde `server/supabase/sql/017_archive_access.sql`): amplía la paginación de `/api/users/list` de 50 a 200 usuarios por página.

```sql
begin;

create or replace function public.mc_surveys(p_action text,p jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
#variable_conflict use_variable
declare
 c mc_private.settings%rowtype;
 u jsonb;
 uid text:=p->>'uid';
 v_now timestamptz:=coalesce((p->>'now')::timestamptz,now());
 v_areas jsonb;
 v_survey mc_private.surveys%rowtype;
 v_code text;
 v_status text;
 v_q jsonb;
 v_qid text;
 v_qtype text;
 v_val jsonb;
 v_resp_count integer;
begin
 if p_action='public_get' then
  v_code:=trim(coalesce(p->>'code',''));
  select * into v_survey from mc_private.surveys where public_code=v_code;
  if v_survey.id is null or v_survey.status='draft' then
   raise exception using errcode='PT409',message='Cuestionario no disponible.';
  end if;
  if v_survey.status='closed' then
   return jsonb_build_object('ok',true,'closed',true,'survey',jsonb_build_object(
    'title',v_survey.title,'activity',v_survey.activity,'categoria',v_survey.categoria,'equipo',v_survey.equipo,'status',v_survey.status
   ));
  end if;
  return jsonb_build_object('ok',true,'closed',false,'survey',jsonb_build_object(
   'title',v_survey.title,'description',v_survey.description,'activity',v_survey.activity,
   'categoria',v_survey.categoria,'equipo',v_survey.equipo,'questions',v_survey.questions,'status',v_survey.status
  ));
 end if;

 if p_action='public_submit' then
  v_code:=trim(coalesce(p->>'code',''));
  select * into v_survey from mc_private.surveys where public_code=v_code for share;
  if v_survey.id is null or v_survey.status<>'active' then
   raise exception using errcode='PT409',message='Este cuestionario ya no recibe respuestas.';
  end if;
  select count(*) into v_resp_count from mc_private.survey_responses where survey_id=v_survey.id;
  if v_resp_count>=500 then
   raise exception using errcode='PT409',message='Este cuestionario alcanzó el límite de respuestas.';
  end if;
  for v_q in select * from jsonb_array_elements(coalesce(v_survey.questions,'[]'::jsonb)) loop
   v_qid:=v_q->>'id';
   v_qtype:=v_q->>'type';
   v_val:=coalesce(p->'answers','{}'::jsonb)->v_qid;
   if coalesce((v_q->>'required')::boolean,false) and (
    v_val is null or jsonb_typeof(v_val)='null'
    or (jsonb_typeof(v_val)='string' and btrim(v_val#>>'{}')='')
    or (jsonb_typeof(v_val)='array' and jsonb_array_length(v_val)=0)
   ) then
    raise exception using errcode='22023',message='Respondé las preguntas obligatorias.';
   end if;
   if v_val is not null and jsonb_typeof(v_val)<>'null' then
    if v_qtype='scale' then
     if jsonb_typeof(v_val)<>'number' or (v_val#>>'{}') !~ '^[1-5]$' then
      raise exception using errcode='22023',message='Valor de escala inválido.';
     end if;
    elsif v_qtype='single' then
     if jsonb_typeof(v_val)<>'string' or (btrim(v_val#>>'{}')<>'' and not (coalesce(v_q->'options','[]'::jsonb) ? (v_val#>>'{}'))) then
      raise exception using errcode='22023',message='Opción inválida.';
     end if;
    elsif v_qtype='multi' then
     if jsonb_typeof(v_val)<>'array' or exists(select 1 from jsonb_array_elements_text(v_val) as opt where not (coalesce(v_q->'options','[]'::jsonb) ? opt)) then
      raise exception using errcode='22023',message='Opción múltiple inválida.';
     end if;
    elsif v_qtype='text' then
     if jsonb_typeof(v_val)<>'string' then
      raise exception using errcode='22023',message='Respuesta de texto inválida.';
     end if;
    end if;
   end if;
  end loop;
  insert into mc_private.survey_responses(survey_id,answers,submitted_at)
  values(v_survey.id,coalesce(p->'answers','{}'::jsonb),v_now);
  perform mc_private.surveys_enqueue_outbox(v_survey.activity,v_now);
  return jsonb_build_object('ok',true);
 end if;

 select * into strict c from mc_private.settings where id;
 select record into u from mc_private.users where mc_private.users.uid=uid for share;
 if u is null or u->>'status'<>'activo' or (u->>'expiresAt' is not null and (u->>'expiresAt')::timestamptz<=v_now) then
  raise exception using errcode='42501',message='Tu acceso está pendiente, suspendido o vencido.';
 end if;
 if uid<>c.owner_uid and u->>'rol' not in ('Coordinación','Dirección UGI') then
  raise exception using errcode='42501',message='Este módulo requiere autorización de Coordinación o Dirección.';
 end if;
 v_areas:=case when uid=c.owner_uid then c.areas else coalesce(u->'areas','[]'::jsonb) end;

 if p_action='create' then
  if not (v_areas ? (p->>'activity')) then
   raise exception using errcode='42501',message='No tenés acceso a esa actividad.';
  end if;
  v_code:=substr(replace(gen_random_uuid()::text,'-',''),1,12);
  v_status:=coalesce(nullif(p->>'status',''),'active');
  if v_status not in ('draft','active') then v_status:='active'; end if;
  insert into mc_private.surveys(public_code,activity,categoria,equipo,title,description,questions,status,created_by,created_at,updated_at)
  values(
   v_code,
   p->>'activity',
   trim(coalesce(p->>'categoria','')),
   trim(coalesce(p->>'equipo','')),
   left(trim(p->>'title'),120),
   left(trim(coalesce(p->>'description','')),400),
   coalesce(p->'questions','[]'::jsonb),
   v_status,
   uid,
   v_now,
   v_now
  ) returning * into v_survey;
  perform mc_private.surveys_enqueue_outbox(v_survey.activity,v_now);
  return jsonb_build_object('ok',true,'survey',to_jsonb(v_survey));
 end if;

 if p_action='set_status' then
  select * into v_survey from mc_private.surveys where id=p->>'surveyId' for update;
  if v_survey.id is null then raise exception using errcode='PT409',message='Cuestionario inexistente.'; end if;
  if not (v_areas ? v_survey.activity) then raise exception using errcode='42501',message='No tenés acceso a esa actividad.'; end if;
  v_status:=p->>'status';
  if v_status not in ('draft','active','closed') then raise exception using errcode='PT409',message='Estado inválido.'; end if;
  update mc_private.surveys set status=v_status,updated_at=v_now where id=v_survey.id returning * into v_survey;
  perform mc_private.surveys_enqueue_outbox(v_survey.activity,v_now);
  return jsonb_build_object('ok',true,'survey',to_jsonb(v_survey));
 end if;

 if p_action='list' then
  return jsonb_build_object(
   'ok',true,
   'surveys',coalesce((
    select jsonb_agg(
     to_jsonb(s) || jsonb_build_object(
      'responseCount',(select count(*) from mc_private.survey_responses sr where sr.survey_id=s.id),
      'responses',coalesce((
       select jsonb_agg(sr.answers order by sr.submitted_at desc)
       from mc_private.survey_responses sr
       where sr.survey_id=s.id
      ),'[]'::jsonb)
     )
     order by s.created_at desc
    )
    from mc_private.surveys s
    where v_areas ? s.activity
      and (nullif(p->>'activity','') is null or s.activity=p->>'activity')
   ),'[]'::jsonb)
  );
 end if;

 raise exception 'Acción de cuestionarios desconocida.';
end$$;

create or replace function mc_private.manage_user_archive(p_action text,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 owner_uid text;
 actor jsonb;
 target mc_private.users%rowtype;
 previous jsonb;
 updated jsonb;
 event_id text;
 actor_uid text:=p->>'uid';
 archive_view boolean:=coalesce((p->>'archived')::boolean,false);
begin
 select settings.owner_uid into strict owner_uid from mc_private.settings where id;
 select record into actor from mc_private.users where uid=actor_uid for share;
 if actor_uid is distinct from owner_uid or (actor->>'status') is distinct from 'activo'
   or (actor->>'expiresAt')::timestamptz<=now() then
  raise exception using errcode='42501',message='Sólo el propietario administra permisos.';
 end if;

 if p_action='users' then
  return jsonb_build_object(
   'users',coalesce((
    select jsonb_agg(users_page.record||jsonb_build_object('noticeStatus',notice.status) order by users_page.uid)
    from (
     select uid,record from mc_private.users
     where (record ? 'archivedAt')=archive_view
     order by uid limit 200 offset coalesce((p->>'offset')::integer,0)
    ) users_page
    left join lateral (
     select case when status='sending' and claimed_at<now()-interval '15 minutes' then 'review' else status end as status
     from mc_private.access_notices where uid=users_page.uid
     order by created_at desc,id desc limit 1
    ) notice on true
   ),'[]'::jsonb),
   'total',(select count(*) from mc_private.users where (record ? 'archivedAt')=archive_view)
  );
 end if;

 if p->>'target'=owner_uid then
  raise exception using errcode='42501',message='El propietario no se modifica desde el panel.';
 end if;
 select * into target from mc_private.users where uid=p->>'target' for update;
 previous:=target.record;
 if previous is null or coalesce((previous->>'revision')::bigint,0) is distinct from (p->>'revision')::bigint then
  raise exception using errcode='PT409',message='Los permisos cambiaron. Actualizá.';
 end if;

 if p_action='updateUser' then
  if previous ? 'archivedAt' then
   raise exception using errcode='PT409',message='Restaurá el acceso antes de editar sus permisos.';
  end if;
  return mc_private.service(p_action,p);
 end if;

 if archive_view then
  if previous ? 'archivedAt' then
   raise exception using errcode='PT409',message='El acceso ya está archivado.';
  end if;
  if previous->>'status'='activo' and coalesce((previous->>'expiresAt')::timestamptz>now(),true) then
   raise exception using errcode='PT409',message='Suspendé el acceso vigente antes de archivarlo.';
  end if;
  updated:=previous||jsonb_build_object('archivedAt',now());
 else
  if not (previous ? 'archivedAt') then
   raise exception using errcode='PT409',message='El acceso ya está en el listado principal.';
  end if;
  updated:=previous-'archivedAt';
 end if;
 updated:=updated||jsonb_build_object('status','suspendido','version',gen_random_uuid()::text,'revision',(p->>'revision')::bigint+1);
 update mc_private.users set record=updated where uid=target.uid;
 event_id:=gen_random_uuid()::text;
 insert into mc_private.permission_history(id,event) values(event_id,jsonb_build_object(
  'id',event_id,'fecha',now(),'actor',actor_uid,'autor',actor->>'nombre','target',previous->>'email',
  'antes',previous,'despues',updated,'motivo',case when archive_view then 'Acceso archivado' else 'Acceso restaurado como suspendido' end
 ));
 return jsonb_build_object('user',updated,'authorizationUpdated',true);
end$$;

commit;
```

### Comprobación en SQL

```sql
select
  n.nspname || '.' || p.proname as fn,
  (p.prosrc like '%v_resp_count>=500%') as has_survey_validation,
  (p.prosrc like '%limit 200%') as has_200_limit
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where (n.nspname = 'public' and p.proname = 'mc_surveys')
   or (n.nspname = 'mc_private' and p.proname = 'manage_user_archive');
```

Resultado esperado:
- `public.mc_surveys`: `has_survey_validation = true`
- `mc_private.manage_user_archive`: `has_200_limit = true`

---

## Paso 2 · Desplegar la Edge Function `muni360` en Supabase

El cambio en `server/supabase/functions/muni360/core.mjs` actualiza `nextCursor` de `/api/users/list` a bloques de `200` usuarios.

### Archivos de la función (los 11 archivos deben subirse juntos)

Desde `server/supabase/functions/muni360/`:
- `index.ts` (entrypoint)
- `core.mjs`
- `competencia.mjs`
- `competencia-config.mjs`
- `domain.mjs`
- `policy.mjs`
- `dashboard.mjs`
- `presence.mjs`
- `inteligencia.mjs`
- `surveys.mjs`
- `comunidad.mjs`

### Con Supabase CLI (PowerShell)

```powershell
npx supabase functions deploy muni360 --project-ref kaalffshnrkxviqaymhv --no-verify-jwt
```

*(Si usás el MCP de Supabase desde ChatGPT o Antigravity: `deploy_edge_function` con `project_id: "kaalffshnrkxviqaymhv"`, `name: "muni360"`, `entrypoint_path: "index.ts"`, `verify_jwt: false`, enviando los 11 archivos del directorio `server/supabase/functions/muni360/`).*

---

## Paso 3 · Actualizar Google Sheets (`SheetsInstitucional.gs`) en Apps Script

El archivo `server/supabase/tools/SheetsInstitucional.gs` organiza en `estilosYOrdenSheetsUGI` las pestañas `Asist · <grupo>` activas después de `AsistenciaPorGrupo` y mueve las vacías de temporada anterior (`Sin registros de esta temporada`) al final, antes de `EstadoSync`.

1. Copiar `server/supabase/tools/SheetsInstitucional.gs` al proyecto privado de mantenimiento `apps-script-institucional` (o reemplazar el contenido de `SheetsInstitucional` en el editor de Google Apps Script con la cuenta propietaria).
2. Si se usa `clasp`:
   ```powershell
   clasp push
   ```
3. No hace falta recrear los activadores de 5 minutos existentes ni cambiar credenciales en Propiedades del script (`UGI_SUPABASE_MAINTENANCE_KEY`).

*(Nota: si también usás la plantilla `SheetsCompleto.gs` en algún proyecto de prueba, ya quedó sincronizada en `server/supabase/tools/SheetsCompleto.gs` con la misma lógica).*

---

## Paso 4 · Comprobación posterior al despliegue

1. En el repo local (si también publicás frontend):
   ```powershell
   npm run check:muni360-public
   npm run lint:js
   npm run test:muni360
   ```
2. Verificación rápida de la Edge Function publicada (PowerShell):
   ```powershell
   $r = Invoke-WebRequest -Uri "https://kaalffshnrkxviqaymhv.supabase.co/functions/v1/muni360" `
     -Method POST -ContentType "text/plain;charset=UTF-8" `
     -Body '{"path":"/api/comunidad/feed"}' -SkipHttpErrorCheck
   $r.StatusCode
   $r.Content
   ```
   Debe devolver HTTP `200` y `"backendVersion":"supabase-1.0.0"`.
3. En `/muni360/admin/` (con sesión de Dirección): abrir el listado, comprobar que carga usuarios y filtro **Archivados** sin errores.
4. En un cuestionario activo de `/muni360/encuesta/`: intentar enviar sin completar una pregunta obligatoria o con datos alterados y verificar que responde error de validación (`400` / `VALIDACION`).

---

## Actualización del 30/11/2026 · Padrón desde Sheets

- **Edge Function `muni360` (versión 27, desplegada el 30/11/2026 a las 21:16 UTC, `verify_jwt: false`):** cambian `core.mjs`, `domain.mjs`, `policy.mjs`, `dashboard.mjs`, `presence.mjs` y `competencia.mjs` (siguen siendo 11 archivos). Verificada con `muni360-verificacion` y descargada después: 11/11 idénticos al repo. Al transcribir por el conector, los escapes `\uXXXX` dentro de expresiones regulares pueden llegar convertidos en el carácter; usar clases como `\p{M}` o comparar siempre después de desplegar. Agrega la ruta `/api/padron/preview`, la operación `PADRON_SYNC` y la baja lógica (`activo:false`). Compatible con el portal anterior.
- **Apps Script:** `server/supabase/tools/CargaPadron.gs` (incluido en `SheetsInstitucional.gs` y `SheetsCompleto.gs`) lee `CargaPadron` con 6 columnas, escribe `Estado` y migra el formato anterior.
- **Migración `021_staging_padron.sql` (`muni360_staging_padron`, aplicada el 30/11/2026):** `mc_private.worker_staging` exigía `jugador` no vacío en cada fila y rechazaba todo el lote del formato nuevo (que manda `apellido` y `nombre`). Ahora acepta filas incompletas (Muni360 las muestra como error) y sólo controla campos conocidos y largos máximos. Se detectó en la primera prueba real con Colonia: la columna Estado se completaba pero `mc_private.staging` seguía vacío.
- Volver atrás es redesplegar la v26 y el Apps Script anterior; las personas dadas de baja con `activo:false` seguirían en el padrón (la v26 no las filtra).

## Actualización del 27/11/2026 · Profesores por grupo en Colonia y COYFD

- **Migración aplicada (`kaalffshnrkxviqaymhv`):** `server/supabase/sql/020_team_access_colonia_coyfd.sql` (`muni360_team_access_colonia_coyfd`), que actualiza `public.mc_team_access` para habilitar la asignación y el filtrado por grupo en **Colonia** y **COYFD**.
- **Edge Function `muni360` (versión 24, `verify_jwt: false`):** redesplegada con `server/supabase/functions/muni360/core.mjs` y `server/supabase/functions/muni360/policy.mjs` actualizados para aceptar `/api/team-access/*` y restringir alcance de **Profe** por equipo/grupo también en **Colonia** y **COYFD**.

---

## Actualización del 27/11/2026 · Versión 25 (revisión integral)

- **Edge Function `muni360` (versión 25, `verify_jwt: false`):** cambia sólo `index.ts`. Los errores internos de Postgres/PostgREST ya no llegan al navegador (se mantienen los mensajes de negocio y los `RAISE` simples, P0001) y el registro `MUNI_REQUEST_FAILED` incluye `dbCode`. Los avisos push de Comunidad reutilizan el token de FCM y se envían en lotes de 10.
- **Método:** primero se desplegó una copia en `muni360-verificacion` (con JWT obligatorio) y se comparó con el repositorio; luego se desplegó `muni360` y se volvió a comparar: 11 de 11 archivos idénticos. La función auxiliar `muni360-verificacion` quedó como stub que respondía 410 y se eliminó el 29/11/2026. Para futuras comparaciones, desplegar una función temporal con JWT obligatorio y retirarla al terminar.
- **Sin migraciones SQL nuevas.** Volver a la v24 es redesplegar los mismos archivos del commit `4ba6d96`.


## Actualización 30/11/2026 · Padrón institucional 2027

- Publicación: `0ce913fa0be4316840d4bf8e80cc71da50d7177d`, rama de trabajo integrada en `main`. Portal y JS públicos comprobados HTTP 200.
- Supabase: migración conjunta `muni360_padron_institucional_2027` (SQL 022–026) aplicada; Edge Function `muni360` v28 activa con autenticación propia (`verify_jwt: false`), HTTP 200 en consulta pública de diagnóstico. Se conservaron 24 usuarios, 25 actividades/planillas y 36 registros; se inicializaron 295 personas e inscripciones. No se borraron datos de prueba.
- Apps Script institucional: `clasp push` confirmado con los 11 archivos; se descargó antes la versión existente y se guardó copia local del puente. No se cambiaron credenciales ni se recrearon activadores.
- Verificación local: 223/223 pruebas de Muni360, 120/120 de servidor; 2.000 filas en snapshot transaccional y restauración aislada de personas/inscripciones/movimientos. Los lotes son de hasta 500 filas, no un límite de personas; se mantiene protección por tamaño de solicitud.
- Lectura certificada: el portal requiere snapshot completo y reciente (15 minutos), confirma la revisión y vuelve a validar identidad/versión en la transacción. Un lote parcial no permite bajas. El disparador existente refresca aproximadamente cada 5 minutos. No se debe declarar verificada la operación real hasta que el staging tenga lecturas recientes; ejecución manual mediante API de Apps Script devolvió NOT_FOUND.
- La copia privada local del puente tenía diferencias respecto a la versión descargada; no fue sobrescrita para preservar cambios. Antes de un próximo `clasp push`, ejecutar `clasp pull` y revisar diferencias con el código publicado.

### Verificación posterior al despliegue (30/11/2026, 20:28 ART)

- Confirmadas dos rondas automáticas de Apps Script en producción (20:21–20:22 y 20:26 ART): 25/25 lecturas completas y recientes, 25/25 versiones de proyección al día, cola outbox vacía. El archivo `SheetsInstitucional.js` descargado del proyecto real con clasp coincide con `SheetsInstitucional.gs` del repositorio.
- Se conservaron 295 personas/inscripciones y 24 usuarios. CargaPadron de Colonia: 286 filas, todas con ID de fila válido y distinto, sin datos obligatorios incompletos; DNI vacío en las 286 (opcional). Las 286 tienen una coincidencia de nombre normalizado única en el padrón vigente. Las otras 24 planillas están vacías en la pestaña de entrada; no se ejecutaron bajas ni vinculaciones automáticas (0 inscripciones vinculadas a ID de fila al momento de la auditoría).
- El fallo de GitHub Actions [46535338391](https://github.com/ugiccba-prog/ugiccba-site/actions/runs/46535338391) fue de la prueba de navegador, no de la migración SQL: el fixture no cargaba las migraciones 021–026 ni certificaba el staging; además esperaba bajas con filas inválidas. Los tests de servidor del workflow sí habían pasado. Corregido en `0e8d17da0d5c181176de5c552d52a3947a3c17db` (sólo prueba): Chrome local aislado pasó en los tres portales, 99 llamadas de ensayo; prueba explícita de bloqueo de bajas ante errores y baja autorizada posterior. Nuevo workflow [46536856941](https://github.com/ugiccba-prog/ugiccba-site/actions/runs/46536856941) iniciado. No se modificó producción para ejecutar las pruebas.
- No se pudo consultar directamente el buzón institucional ni Cloud Logging de Apps Script (clasp no tiene GCP project ID configurado); no atribuir todos los correos al mismo incidente sin verlos. El respaldo registrado era anterior al despliegue; comprobar el siguiente respaldo institucional.

## Migración 031 y piloto de Colonia · publicado el 01/12/2026

El [PR #25](https://github.com/ugiccba-prog/ugiccba-site/pull/25) se integró a `main` en `f28be7e`. La revisión previa encontró 18 grupos, cero conflictos, cero posibles duplicados y cero borrados pendientes. Se aplicó `muni360_grupos_031`. Los 11 archivos de la función `muni360` v31 coincidieron con la rama al descargarlos. La función temporal volvió a responder 410 desde su código. Se actualizó el puente institucional por clasp y se verificó por hash tras descargarlo. El HTML público de Colonia coincidió por SHA-256 con el repositorio.

El 01/12/2026, a las 10:56 de Buenos Aires, la planilla oficial de Colonia tenía 500 filas con los dos desplegables activos. Supabase recibió los 16 grupos con sus identificadores y nombres correspondientes, y leyó 286 filas de padrón. Las otras actividades tenían cero listas de Equipos recibidas. Las 25 lecturas de padrón estaban vigentes y la cola de proyección estaba vacía. La validación en producción cubrió la sincronización y las listas. Los cambios de grupo y la recuperación de asistencia se probaron con datos ficticios.

[Seguimiento del piloto](muni360-grupos.md).

## Migración 032 · Equipos habilitado por actividad · aplicada el 01/12/2026

La migración `muni360_equipos_habilitados_032` quedó aplicada y el puente institucional se publicó por clasp. El 01/12/2026 a las 14:49 ART se desplegó `muni360` v32 con `verify_jwt: false`. Se descargó la función publicada y sus 11 archivos coincidieron byte a byte con `bd10c9a`. El primer uso de verificación respondió HTTP 200 a las 14:50 ART. Los registros de la v32 mostraron el arranque y la respuesta. Equipos sigue habilitado únicamente en Colonia. [Detalle de la migración y del despliegue](muni360-grupos.md#habilitar-equipos-en-otra-actividad-migración-032).

## Actualización 01/12/2026 · Cancelar borrado de prueba

- Migración `029_reset_cancelar.sql` (`muni360_reset_cancelar_029`): agrega el estado `cancelled` a `mc_private.reset_jobs` y `mc_private.reset_cancel` / `public.mc_reset_cancel` (solo `service_role`; la Edge Function exige la cuenta propietaria). Edge Function `muni360` con la ruta `/api/admin/reset-cancelar`. No cambia el Apps Script.
- `muni360-verificacion` se reemplazó por un stub que responde 410: ya no contiene código de la app.

### Preparación local de planillas nuevas (01/12/2026)

- Para una futura puesta en marcha autorizada, aplicar `033_sheet_projection_request.sql` después de la migración 032 y publicar la Edge Function y el portal del mismo cambio. La solicitud de Dirección agrega a la cola la última versión de una actividad. Se bloquea durante un borrado en curso de esa actividad. El puente solo confirma una proyección tras leer las vistas en Sheets.
- Los dos puentes incluyen el orden de pestañas actualizado. El menú del proyecto institucional **Muni360 → Preparar la nueva planilla madre y el padrón general** crea dos libros separados en la cuenta institucional. El índice de actividades de la madre nueva se actualiza al volver a ejecutar el menú. Los libros se identifican con las propiedades `UGI_MADRE_SHEETS_V2` y `UGI_PADRON_GENERAL_V1`. La madre anterior conserva la vinculación al Apps Script y los activadores. No hay importación automática ni generación de IDs en el padrón general.
- **Retiro, estado de la copia y reconexión (migración 034 aplicada).** Orden de puesta en marcha, sólo con autorización de Dirección: aplicar `034_sheet_lifecycle.sql` después de la 033 (transaccional; no modifica registros, versiones, permisos ni destinos; renombra `worker_jobs`, `worker_padron_batch` y `worker_equipos` a `*_base` y las envuelve); desplegar los 11 archivos de la Edge Function (`core.mjs` agrega `/api/sheets/status`, `/retire`, `/retire/cancel` y `/reconnect`, y endurece `/api/sheets/sync`); publicar `SheetsInstitucional.gs` y `PlantillasMuni360.gs`; publicar el portal. El puente anterior sigue funcionando con la base nueva, y el nuevo tolera la base anterior. El protocolo, los bloqueos, la recuperación y lo pendiente están en [muni360-planillas-ciclo-de-vida.md](muni360-planillas-ciclo-de-vida.md). El retiro no usa el borrado de pruebas y no toca el archivo ni sus permisos.

### Función v34 en producción · 01/12/2026, 21:40 ART

Las migraciones 033 y 034 y el puente institucional estaban publicados. Se desplegó `muni360` con la CLI 2.75.0, `--use-api` y `--no-verify-jwt`. La CLI confirmó la versión 34 activa. La descarga a un directorio separado coincidió con los 11 archivos locales de `27de996` por SHA-256. La función exigió sesión en la prueba de estado.

### Puente institucional · 02/12/2026, 09:50 ART

`SheetsInstitucional.gs` crea y adopta planillas solo con el título `Muni360 Oficial · <actividad>`, mantiene la propiedad `MC_DESTINO_*` igual al destino del servidor y no reutiliza una planilla en la papelera. Publicado con `clasp push` (con `NODE_OPTIONS=--use-system-ca` en esta PC) y verificado con `clasp pull`: SHA-256 `087bd782…`, los otros 10 archivos sin cambios. Respaldo previo en `Muni360-Privado\respaldo-src-20261202`. Detalle en [muni360-continuidad.md](muni360-continuidad.md).

---

## Puente en planilla madre nueva y migración 035 · 02/12/2026

- **Proyecto Apps Script institucional:** vinculado a **«Muni360 · Planilla madre»** (`1GOA2_PwHx57yIxTb-RyYBF3uIz3WEFq8A59LajdX5cA`, proyecto Apps Script `1WROZUnJ_QcdvFa-N3OzByjePd0P1qxX2n7ZL3CZ12Sdi-xhoyeH1zukv`). Carpeta privada local de publicación: `apps-script-madre` (en Windows `clasp` requiere `$env:NODE_OPTIONS='--use-system-ca'`).
- **Archivos publicados (4 + manifiesto `appsscript.json`):**
  1. `PuenteUtilidades.gs` (`ceb6bfa6…`): define `sha` e `instalarDisparadorPuenteUGI()` (verifica propiedades, marcas, libro activo, propietario e instala el disparador único `tareasSupabaseUGI` cada 5 minutos).
  2. `MantenimientoOriginal.gs` (`54a49211…`): versión operativa al momento de la mudanza, previa a la habilitación del aviso de asistencia documentada abajo.
  3. `SheetsInstitucional.gs` (`087bd782…`).
  4. `PlantillasMuni360.gs` (`93256dd6…`).
- **Propiedades del script (9, sin secretos en el repo):**
  - `UGI_DATA_SHEET_ID`: ID de «Muni360 · Planilla madre» (`1GOA2_PwHx57yIxTb-RyYBF3uIz3WEFq8A59LajdX5cA`).
  - `UGI_SUPABASE_READONLY`: `'true'`.
  - `UGI_SUPABASE_BACKUP_FOLDER`: carpeta privada de respaldos diarios (`1t89NTKaN33A-BeHv8rFMeTmv8dpbYpyg`, «02 · Respaldos Privados Supabase (No borrar)»).
  - `UGI_PLANTILLAS_UI_V1` y `UGI_DRIVE_ORDEN_V1`: `'true'` (marcas de tareas únicas ya ejecutadas).
  - `UGI_MADRE_SHEETS_V2` y `UGI_PADRON_GENERAL_V1`: referencias a la madre nueva y a «Muni360 · Padrón general» (`11TQw1s5Qs-_WnHzc9XrPG1ModlIZe2wI8RE80W8ZZI8`).
  - `UGI_SUPABASE_MAINTENANCE_KEY`: clave secreta institucional (`mci_…`), cargada manualmente en Propiedades del script.
  - `UGI_SUPABASE_RESET_BACKUP_FOLDER`: carpeta privada exclusiva de respaldos de borrado de pruebas / retiros.
- **Disparador único:** `tareasSupabaseUGI` cada 5 minutos (instalado mediante `instalarDisparadorPuenteUGI` tras apagar `enviarAvisosAccesoUGI` en el proyecto anterior).
- **Migración `035_retirar_piloto.sql`:** aplicada en `kaalffshnrkxviqaymhv` el 02/12/2026 a las 13:38 UTC. Simplifica `mc_private.worker_auth` para validar únicamente mediante `mc_private.source_auth` y elimina el esquema `mp_private` y las funciones `public.mp_*` del piloto de noviembre sin tocar `mc_private`.
- **Planilla madre anterior:** «Muni360 · Planilla Madre de Control (Oficial)» (`1s8bmpNq_4RkxKQjm2Rn2_fBqZ7aWrI8suetSSxix-uA`, que alojaba el proyecto de Apps Script viejo `11B4Nfn84rYQU51pSzz0W1L9U3Z7XStXFH69Gt9obNZO-eFgY8Z5CFkZP`) quedó en la papelera de `ugiccba@gmail.com` sin vaciar.

## Migración 036 y aviso semanal de asistencia · 02/12/2026

- Aplicar `036_asistencia_semanal.sql` antes de actualizar Apps Script. Reemplaza el cálculo del aviso semanal con el padrón vigente y las marcas de asistencia agrupadas por ID. La función interna carece de permiso de ejecución para usuarios web. La Edge Function no requiere un despliegue para este cambio.
- `MantenimientoOriginal.gs` (`dbebee7c…`) habilita el aviso de asistencia a Coordinación desde las 09:00 ART los viernes en el disparador existente. Se cotejó el proyecto completo con `clasp pull` tras publicar. La copia privada de publicación contiene la versión cotejada.
- Validación: 199 pruebas del servidor y tres recorridos en Edge aprobados. En producción, consulta de solo lectura sobre 25 actividades, sin grupos pendientes ni avisos abiertos al desplegar. Queda pendiente observar el primer envío programado con faltantes reales.

### Baja individual desde Colonia

Aplicar la migración 038 en orden. Después publicar el puente institucional, la Edge Function y el portal, en ese orden. La excepción de la base se limita a Colonia y exige el destino y la lectura vigentes. Se usa la cola existente. El puente solo retira A:G del ID vinculado y valida la huella antes y después. La escritura captura la entrada en la misma operación y recupera las celdas si una edición llegó entre lectura y escritura. Tras verificar el retiro, confirma la proyección normal. Una fila cambiada o duplicada queda pendiente de revisión, y el padrón conserva la baja y su historial.

### Planificación mensual de Colonia (039)

Las hojas con título Colonia AAAA-MM usan las cinco primeras columnas de CargaPadron. El puente publica una lectura de solo nombres y grupos para Coordinación y Dirección en el turno de Colonia. El DNI permanece en la planilla oficial para la importación vigente. Colonia por confirmar documenta las incidencias y queda fuera del padrón. Publicar después de la 038 y comprobar tanto el recuento mensual como que el padrón vigente conserva sus filas.

**Verificación de producción del 04/12/2026.** Migraciones 038 y 039 aplicadas después de la 037. Función muni360 v36 activa con verify_jwt desactivado y los once archivos verificados frente al código. Puente institucional publicado y verificado tras releer los cinco archivos. SHA-256 de SheetsInstitucional.js publicado: db5cc60e11cd35eed71bfab0376df384dcb2b972335232e0ee3584eaf7803800. A las 11:17:15 ART el puente registró 48 y 119 filas de planificación para diciembre y enero. CargaPadron mantuvo 48 filas vigentes y la cola estaba vacía. La prueba de baja se realizó con datos ficticios.
