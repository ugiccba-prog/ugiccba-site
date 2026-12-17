const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const root = path.join(__dirname, '..', 'muni360');
const manifest = JSON.parse(fs.readFileSync(path.join(root,'manifest.json'),'utf8'));
assert.equal(manifest.format, 'MUNI360_PUBLIC_BUNDLE_V1');
assert.equal(manifest.base, '/muni360/');
const read = f => {
  const b = fs.readFileSync(f);
  return /\.(?:png|woff2?|ico|jpe?g|webp)$/i.test(f) ? b : Buffer.from(b.toString().replace(/\r\n/g,'\n'));
};
const actual = fs.readdirSync(root,{recursive:true,withFileTypes:true})
  .filter(e=>!e.isDirectory()).map(e=>path.relative(root,path.join(e.parentPath,e.name)).split(path.sep).join('/'));
assert.deepEqual(actual.sort(),['manifest.json',...Object.keys(manifest.files)].sort());
for(const file of ['index.html','admin/index.html','colonia/index.html','coyfd/index.html','deportes/index.html','comunidad/index.html']) assert.ok(manifest.files[file],file);
for(const [file,hash] of Object.entries(manifest.files)){
  const data = read(path.join(root,file));
  assert.equal(crypto.createHash('sha256').update(data).digest('hex'),hash,file);
  if(file.startsWith('comunidad/') || file==='assets/styles/muni360-theme.css')
    {
      const source = read(path.join(root,'..',file));
      if(file==='comunidad/index.html') {
        const css = 'assets/styles/muni360-theme.css';
        const version = manifest.files[css].slice(0,12);
        assert.equal(data.toString(),source.toString().replace('../'+css+'"','../'+css+'?v='+version+'"'));
      } else assert.ok(data.equals(source),file);
    }
}
console.log('Distribución verificada:',actual.length,'archivos y compatibilidad de Comunidad.');
