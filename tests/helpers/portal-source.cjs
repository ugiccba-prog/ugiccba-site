// Lee un portal de Muni360 con la lógica compartida en línea, para que las pruebas
// que extraen y ejecutan los <script> del HTML vean el mismo código que el navegador.
//
// Deportes, Colonia y COYFD salen de una sola fuente (apps/muni360/source/portal/index.html).
// Para probar cada portal como lo genera el build se usan los nombres 'portal:deportes',
// 'portal:colonia' y 'portal:coyfd': Colonia y COYFD reciben window.MUNI_BASE_AREA.
const fs = require('node:fs'), path = require('node:path'), ROOT = path.resolve(__dirname, '../..');
const SHARED = /<script src="((?:\.\.?\/)assets\/scripts\/muni360-portal-comun\.js)(?:\?v=[^"]*)?"><\/script>/;
const PORTAL_SOURCE = path.join(ROOT, 'apps/muni360/source/portal/index.html');
const AREAS = { deportes: '', colonia: 'Colonia', coyfd: 'COYFD' };
const CONFIG = '<script src="../assets/scripts/muni360-config.js"></script>';
function readPortal(file) {
  const virtual = String(file).match(/(?:^|[\\/])portal:(deportes|colonia|coyfd)$/);
  const source = virtual ? PORTAL_SOURCE : file;
  let html = fs.readFileSync(source, 'utf8');
  if (virtual && AREAS[virtual[1]]) {
    if (!html.includes(CONFIG)) throw new Error('No se encontró muni360-config.js en la fuente del portal.');
    html = html.replace(CONFIG, '<script>window.MUNI_BASE_AREA=' + JSON.stringify(AREAS[virtual[1]]) + ';</script>\n  ' + CONFIG);
  }
  const match = html.match(SHARED);
  if (!match) return html;
  // En las fuentes (apps/muni360/source) '../assets' se resuelve recién al compilar.
  const near = path.resolve(path.dirname(source), match[1]);
  const shared = fs.readFileSync(fs.existsSync(near) ? near : path.join(ROOT, 'assets/scripts/muni360-portal-comun.js'), 'utf8');
  return html.replace(SHARED, () => '<script>\n' + shared + '\n</script>');
}
module.exports = { readPortal, PORTAL_SOURCE };
