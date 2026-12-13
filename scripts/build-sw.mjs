// Genera sw.js con la lista exacta de archivos a precargar y un hash de versión.
// Uso: node scripts/build-sw.mjs   (ejecutar tras cualquier cambio en la app)
import { readdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { createHash } from 'node:crypto';

const root = new URL('..', import.meta.url).pathname;
const walk = (dir) => readdirSync(dir).flatMap((n) => {
  const p = join(dir, n);
  return statSync(p).isDirectory() ? walk(p) : [p];
});
export function listAssets() {
  const files = [...walk(join(root, 'src')), ...walk(join(root, 'icons'))].filter((f) => !/LICENSE/.test(f));
  const rel = files.map((f) => './' + relative(root, f)).sort();
  return ['./', './index.html', './manifest.webmanifest', ...rel];
}
const assets = listAssets();
const hash = createHash('sha256');
for (const a of assets) if (a !== './') hash.update(readFileSync(join(root, a)));
const out = readFileSync(join(root, 'scripts/sw.template.js'), 'utf8')
  .replace('__VERSION__', hash.digest('hex').slice(0, 10))
  .replace('__ASSETS__', JSON.stringify(assets, null, 2));
writeFileSync(join(root, 'sw.js'), out);
console.log(`sw.js generado con ${assets.length} archivos`);
