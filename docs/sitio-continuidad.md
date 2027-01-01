# Sitio UGI: estado y pendientes

Cubre las páginas institucionales, los contenidos y el dominio. El Gimnasio Mental tiene su propia [continuidad](gimnasio-mental-continuidad.md).

## Estado vigente

Última comprobación: 01/01/2027, 20:30 (hora de Buenos Aires).

- El sitio está publicado en https://ugiccba.com.ar desde la rama `main`, con GitHub Pages.
- `http://` y `www` redirigen a la dirección segura. «Enforce HTTPS» está activado desde el 01/01/2027.
- El único contacto publicado es ugiccba@gmail.com, además del Instagram @ugiccba.
- «Avisos» (`comunidad/`) todavía no está habilitado y la portada lo presenta como «Próximamente».

## Pendientes

| Pendiente | Responsable | Plazo |
|---|---|---|
| Definir si los resultados de los juegos se borran cada cierto tiempo. Hoy se guardan hasta que alguien pida borrarlos | Dirección UGI | Sin definir |
| Hacer revisar el texto de privacidad, incluido quién figura como responsable | Dirección UGI, con legales del Club | Sin definir |
| Publicar las fechas de los talleres para familias | Dirección UGI | Cuando se confirmen |
| Publicar los días y horarios 2027 de Ciudad Integrado | Dirección UGI | Cuando se confirmen |
| Cambiar «autodiagnóstico» por «autoevaluación» en el PDF «El Otro Equipo» | Dirección UGI, que tiene que aprobarlo | Sin definir |
| Decidir si se agrega un espacio para entrenadores | Dirección UGI | Sin definir |
| Probar en un celular físico, con cámara real, y comprobar la carga de la tabla de posiciones | Sin asignar | Sin definir |
| Poner al día `package-lock.json` para npm 10: `npm ci` falló en un entorno de trabajo, aunque pasa con Node 24 en GitHub | Sin asignar | Sin definir |

## Criterios de contenido

- No se publican nombres de integrantes de la UGI sin su acuerdo.
- No se mencionan profesionales, fechas ni horarios que no estén confirmados.
- Se usa «autoevaluación» o «para pensar» en lugar de «diagnóstico». Nunca se publican datos de diagnóstico de los chicos.
- Si cambia qué datos se guardan o a qué servicio se envían, hay que actualizar [`pages/privacidad.html`](../pages/privacidad.html).

## Registro de cambios

### 01/01/2027 · Revisión del sitio y correcciones

Pedido y autorizado por Dirección UGI. Preparado con Claude.

**Revisión.** Se recorrieron 17 direcciones en tamaño celular, tablet y PC, más un recorrido con clics en TinyFish. No había enlaces internos rotos, imágenes caídas ni desbordes.

**Primera publicación** (commit `d67309a`):

| Cambio | Motivo | Archivos |
|---|---|---|
| Página de privacidad, enlazada desde el pie, el Gimnasio y la Zona de Calma | Los juegos piden nombre y deporte a menores, y no se explicaba su uso | `pages/privacidad.html`, pies de página, `sitemap.xml` |
| «Próximamente» en «Avisos y horarios» | La portada ofrecía avisos que no estaban habilitados | `index.html` |
| Aviso de nombre abreviado antes de anotarse en la tabla | Solo lo aclaraba el Gimnasio nuevo | `apps/training/stroop.html`, `reaccion.html`, `vision.html` |
| «Autoevaluación» y «Para pensar» | Evitar la palabra «diagnóstico» | `index.html`, `pages/familias.html`, `pages/jugadores-juegos.html`, `ansiedad/index.html` |

**Segunda publicación** (commit «Talleres y Ciudad Integrado»):

| Cambio | Motivo | Archivos |
|---|---|---|
| Talleres con «Fechas a confirmar» y sin la mención a psicólogos deportivos y pedagogos | Decía «Talleres 2026» y daba por confirmados datos que no lo están | `pages/familias.html` |
| Mail visible y aviso para quien no tiene el correo configurado | El formulario solo abre el correo del dispositivo | `pages/familias.html` |
| Sección «Cómo sumarse» | Faltaba cómo consultar y aclarar que los horarios 2027 no están confirmados | `pages/ciudad-integrado.html` |

**Verificación**

- Aprobadas: vista sin desbordes en los tres tamaños, `npm run test:mental` (15 pruebas), `check:muni360-public`, recorrido de navegador del Gimnasio con cámara simulada y «Site checks» en GitHub para la primera publicación.
- No ejecutadas: celular físico, cámara real, carga de la tabla de posiciones contra la planilla e ingreso a Muni360.

**Volver atrás.** Revertir el commit correspondiente con `git revert` y publicar `main`. No hay cambios en el receptor de Apps Script ni en los datos guardados.
