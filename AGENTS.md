# UGI CCBA

Sitio institucional del Club Ciudad de Buenos Aires en https://ugiccba.com.ar. Incluye las páginas de programas, materiales para familias, Gimnasio Mental y el acceso a Muni360.

## Mantenimiento

- Sitio y contenidos en index.html, pages/, ansiedad/ y assets/.
- Gimnasio Mental en apps/training/ y apps-script/Codigo.gs. Consultar [continuidad](docs/gimnasio-mental-continuidad.md) y [publicación de Apps Script](docs/gimnasio-apps-script.md).
- Usar desarrollo para pruebas y main para publicar con autorización. Validar con Node 24, npm ci, npm run lint:js, npm run lint:css, npm run test:mental y npm run check:muni360-public.

## Muni360 y Comunidad

Desde el 13/12/2026, las fuentes de la plataforma, sus pruebas y servicios se mantienen en ugiccba-prog/muni360. La historia conjunta se conserva hasta d80f436. Este repositorio sirve la distribución generada en muni360/, la ruta histórica comunidad/ y assets/styles/muni360-theme.css. No editar esos archivos a mano. Para actualizar, usar scripts/entrega-ugi.cjs desde el repositorio de Muni360. Revisar el diff, validar la entrega y publicar solo con autorización. El dominio permanece en este repositorio.

El cambio de estructura conserva el paquete web. Para volver a una entrega previa, recuperar juntos los tres destinos desde la misma revisión validada y verificar el manifiesto antes de publicar.

Respetar la identidad de UGI, la política de seguridad de contenido y el español rioplatense. No guardar secretos, datos de menores ni información de socios. Usar datos ficticios para pruebas. No hacer cambios en sistemas reales sin autorización explícita. Documentar cambios en docs/.
