# Gimnasio Mental · Publicar cambios del Apps Script

**Qué es:** el proyecto «Gimnasio Mental UGI - Resultados y ranking» recibe los resultados de los juegos y arma las tablas de posiciones. Su código es `apps-script/Codigo.gs` del repositorio.

**Cómo funciona desde ahora:** cada vez que `apps-script/Codigo.gs` cambia en `main`, GitHub Actions (workflow «Gimnasio Apps Script») lo sube al proyecto y publica una versión nueva en la **misma** implementación. La URL no cambia, así que la web no hay que tocarla.

## Lo que hay que hacer una sola vez (lo hace Juan)

Esto solo se hace una vez, porque necesita iniciar sesión con la cuenta `ugiccba@gmail.com`. Ningún asistente puede hacerlo por vos.

1. **Obtener la llave de acceso de clasp.** En una terminal de tu PC (con Node.js instalado):
   ```
   npx @google/clasp login
   ```
   Se abre el navegador, elegís `ugiccba@gmail.com` y aceptás. Al terminar se crea un archivo llamado `.clasprc.json` en tu carpeta de usuario (en Windows: `C:\Users\<tu usuario>\.clasprc.json`).
2. **Guardarla como secreto en GitHub.** Abrí el archivo con el Bloc de notas, copiá **todo** el contenido y en GitHub entrá a *Settings → Secrets and variables → Actions → New repository secret*. Nombre: `CLASPRC_JSON`. Valor: lo que copiaste. Guardar.
   > ⚠️ Ese archivo da acceso al proyecto. No lo pegues en chats ni lo subas al repositorio.
3. *(Opcional)* En *Settings → Environments* crear `gimnasio-apps-script` para poder ver quién publica.

Listo: a partir de ahí, cualquier cambio a `Codigo.gs` se publica solo. Para probarlo a mano: pestaña **Actions → Gimnasio Apps Script → Run workflow**.

## Cómo se verifica

- En **Actions**, el run debe quedar en verde. Su último paso abre la URL pública y espera `"ok":true`.
- Manualmente: `https://script.google.com/macros/s/AKfycbzzz9bgYenOAydgE78qgL6ChB7L7cpQq8_REOPXZrpGcN3t74XKPnCXy5tTUKQWiXky/exec?juego=GM_REACCION_CALENTAMIENTO&callback=x`

## Si algo falla

- **«Falta el secreto CLASPRC_JSON»:** no se creó o tiene otro nombre. Repetí el paso 2.
- **Error de autorización o «invalid_grant»:** la llave venció. Repetí el paso 1 y actualizá el secreto.
- **La URL no responde ok:** mirá el log del último paso del run. Si el error viene de `Codigo.gs`, revisá el último cambio.

## Clave de Firebase (API key) — pasos en el navegador

Esto no lo hace el workflow. Se hace una vez, en https://console.cloud.google.com, con la cuenta de Google del proyecto `muni360-ugi-ensayo`:

1. *APIs y servicios → Credenciales →* la clave que empieza con `AIzaSyBxKn…` (la de `assets/scripts/muni360-config.js`).
2. **Restricciones de aplicación → Sitios web**, agregar:
   - `https://ugiccba.com.ar/*`
   - `https://www.ugiccba.com.ar/*`
   - `https://ugiccba-prog.github.io/*`
   - `https://muni360-ugi-ensayo.firebaseapp.com/*`
   - `https://muni360-ugi-ensayo.web.app/*`
3. **Restricciones de API**: marcar Identity Toolkit API, Token Service API (securetoken), Firebase Installations API y Firebase Cloud Messaging API. Antes de guardar, revisá en *Métricas* qué APIs usó la clave en los últimos días: si falta alguna, el ingreso con Google deja de funcionar.
4. Guardar y probar el ingreso en `ugiccba.com.ar/muni360/`.
5. En GitHub: *Security → Secret scanning*, abrir la alerta de la clave y elegir **Close as → Won't fix** con el comentario "Clave web de Firebase, pública por diseño y restringida por dominio y API".

Vista previa del piloto de Supabase (`muni360-ugi-ensayo--supabase-piloto-…web.app`) y `localhost`: no están incluidos; si se usan, agregarlos en el paso 2.
