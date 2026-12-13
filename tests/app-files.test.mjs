import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { listAssets } from '../scripts/build-sw.mjs';

const root = new URL('..', import.meta.url).pathname;

test('sw.js precarga todos los archivos de la app y existen', () => {
  const sw = readFileSync(root + 'sw.js', 'utf8');
  for (const a of listAssets()) {
    assert.ok(sw.includes(JSON.stringify(a)), `falta en sw.js: ${a} (ejecuta node scripts/build-sw.mjs)`);
    if (a !== './') assert.ok(existsSync(root + a), `no existe: ${a}`);
  }
});

test('los imports relativos de src/ apuntan a archivos existentes', () => {
  const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(d + e.name + '/') : [d + e.name]);
  for (const f of walk(root + 'src/').filter((x) => x.endsWith('.js'))) {
    for (const m of readFileSync(f, 'utf8').matchAll(/from\s+'(\.[^']+)'/g)) {
      const target = new URL(m[1], 'file://' + f).pathname;
      assert.ok(existsSync(target), `${f} importa ${m[1]} que no existe`);
    }
  }
});

test('el manifiesto referencia iconos existentes', () => {
  const m = JSON.parse(readFileSync(root + 'manifest.webmanifest', 'utf8'));
  for (const i of m.icons) assert.ok(existsSync(root + i.src), i.src);
});
