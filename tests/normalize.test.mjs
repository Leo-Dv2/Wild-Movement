import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryRepository } from '../src/data/memory-repository.js';
import { ensureLocalProfile } from '../src/services/profile-service.js';
import { normalizeLibrary } from '../src/services/normalize-service.js';
import { ExerciseLibrary } from '../src/services/exercise-library-service.js';
import { runLegacyImport } from '../src/services/legacy-import-service.js';
import { createBackup, parseBackup, restoreBackup } from '../src/services/backup-service.js';
import { normalizeExercise } from '../src/domain/exercise-normalize.js';
import { PATTERNS, EQUIPMENT, STARTER_PACK, idsOf } from '../src/domain/catalog.js';
import { checkReferences } from '../src/data/schema.js';
import { legacySample } from './helpers.mjs';

const ex = (o) => ({ id: o.id ?? Math.random().toString(36).slice(2), ownerId: 'u', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', deletedAt: null,
  name: 'X', nameKey: 'x' + Math.random(), secondaryMuscles: [], isCustom: true, ...o });
async function setup() { const repo = new MemoryRepository(); const user = await ensureLocalProfile(repo); return { repo, user, lib: new ExerciseLibrary(repo, user.id) }; }

test('catálogos: listas exactas pedidas', () => {
  assert.deepEqual(PATTERNS.map(([, t]) => t), ['Tracción horizontal', 'Tracción vertical', 'Empuje horizontal', 'Empuje vertical', 'Bisagra de cadera', 'Triple flexo-extensión', 'Aislamiento', 'Otro']);
  assert.ok(EQUIPMENT.some(([k, t]) => k === 'maquina-polea' && t === 'Máquina / polea'));
  assert.ok(!EQUIPMENT.some(([k]) => k === 'polea' || k === 'maquina'));
  for (const x of STARTER_PACK) { assert.ok(idsOf(PATTERNS).includes(x.movementPattern), x.name); assert.ok(idsOf(EQUIPMENT).includes(x.equipment), x.name); }
});

test('adaptación de valores antiguos: equivalencias, desconocidos y idempotencia', () => {
  const map = (p, e) => normalizeExercise(ex({ movementPattern: p, equipment: e }));
  assert.equal(map('sentadilla', 'barra').movementPattern, 'triple-flexoextension');
  assert.equal(map('zancada', null).movementPattern, 'triple-flexoextension');
  assert.equal(map('core', null).movementPattern, 'otro');
  assert.equal(map('inventado', null).movementPattern, 'otro');
  assert.equal(map(null, 'polea').equipment, 'maquina-polea');
  assert.equal(map(null, 'maquina').equipment, 'maquina-polea');
  assert.equal(map(null, 'raro').equipment, 'otro');
  for (const [p, e] of [['bisagra', 'barra'], ['traccion-vertical', 'maquina-polea'], ['aislamiento', null], [null, null], ['empuje-horizontal', 'otro']]) assert.equal(map(p, e), null);
  const once = map('sentadilla', 'polea'); assert.equal(normalizeExercise(once), null);
});

test('al arrancar: corrige la biblioteca sin perder ni duplicar nada y sin tocar programas ni registros', async () => {
  const { repo, user } = await setup();
  await runLegacyImport(repo, JSON.stringify(legacySample), user.id);
  const old = [ex({ name: 'Prensa', nameKey: 'prensa', movementPattern: 'sentadilla', equipment: 'maquina', notes: 'Pies altos', primaryMuscle: 'cuadriceps', secondaryMuscles: ['gluteo'], videoUrl: 'https://x.com/p' }),
    ex({ name: 'Jalón', nameKey: 'jalon', movementPattern: 'traccion-vertical', equipment: 'polea' }),
    ex({ name: 'Crunch', nameKey: 'crunch', movementPattern: 'core', equipment: 'maquina' }),
    ex({ name: 'Borrado', nameKey: 'borrado', movementPattern: 'zancada', equipment: 'polea', deletedAt: '2026-02-01T00:00:00.000Z' }),
    ex({ name: 'Remo', nameKey: 'remo-b', movementPattern: 'bisagra', equipment: 'barra' })];
  await repo.insertRecords({ exercises: old });
  const before = { n: (await repo.list('exercises', { includeDeleted: true })).length, logs: await repo.list('workoutLogs'), sets: await repo.list('setLogs'), pes: await repo.list('prescribedExercises') };
  assert.equal(await normalizeLibrary(repo), 4);                                           // Remo (bisagra/barra) ya estaba bien
  const all = await repo.list('exercises', { includeDeleted: true });
  assert.equal(all.length, before.n);                                                       // no se duplica ni se pierde ninguno
  const by = Object.fromEntries(all.map((e) => [e.name, e]));
  assert.deepEqual([by.Prensa.movementPattern, by.Prensa.equipment], ['triple-flexoextension', 'maquina-polea']);
  assert.deepEqual([by['Jalón'].movementPattern, by['Jalón'].equipment], ['traccion-vertical', 'maquina-polea']);
  assert.deepEqual([by.Crunch.movementPattern, by.Crunch.equipment], ['otro', 'maquina-polea']);
  assert.equal(by.Borrado.equipment, 'maquina-polea'); assert.ok(by.Borrado.deletedAt);
  assert.equal(by.Prensa.notes, 'Pies altos'); assert.deepEqual(by.Prensa.secondaryMuscles, ['gluteo']); assert.equal(by.Prensa.videoUrl, 'https://x.com/p');   // el resto de la ficha intacto
  assert.deepEqual(await repo.list('workoutLogs'), before.logs); assert.deepEqual(await repo.list('setLogs'), before.sets); assert.deepEqual(await repo.list('prescribedExercises'), before.pes);
  assert.equal(await normalizeLibrary(repo), 0);                                            // idempotente
  assert.deepEqual(checkReferences(await repo.exportAll()), []);
});

test('la biblioteca solo acepta las categorías nuevas', async () => {
  const { lib } = await setup();
  const e = await lib.create({ name: 'Prensa', movementPattern: 'triple-flexoextension', equipment: 'maquina-polea' });
  assert.equal(e.equipment, 'maquina-polea');
  await assert.rejects(() => lib.create({ name: 'A', equipment: 'polea' }), { code: 'VALIDATION' });
  await assert.rejects(() => lib.create({ name: 'B', movementPattern: 'sentadilla' }), { code: 'VALIDATION' });
  await lib.update(e.id, { movementPattern: 'bisagra' });
});

test('copias de seguridad antiguas se adaptan al importarlas', async () => {
  const { repo } = await setup();
  await repo.insertRecords({ exercises: [ex({ name: 'Prensa', nameKey: 'prensa', movementPattern: 'sentadilla', equipment: 'maquina' })] });
  const backup = await createBackup(repo);                                                  // simula una copia hecha con la v0.4.0
  const parsed = parseBackup(JSON.stringify(backup));
  const other = new MemoryRepository(); await ensureLocalProfile(other);
  await restoreBackup(other, parsed.backup);
  const [e] = (await other.list('exercises')).filter((x) => x.name === 'Prensa');
  assert.deepEqual([e.movementPattern, e.equipment], ['triple-flexoextension', 'maquina-polea']);
});
