import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryRepository } from '../src/data/memory-repository.js';
import { ensureLocalProfile } from '../src/services/profile-service.js';
import { ProgramEditor } from '../src/services/program-editor-service.js';
import { ExerciseLibrary } from '../src/services/exercise-library-service.js';
import { VolumeSettings } from '../src/services/volume-settings-service.js';
import { runLegacyImport } from '../src/services/legacy-import-service.js';
import { createBackup, parseBackup, restoreBackup } from '../src/services/backup-service.js';
import { plannedVolume, volumeStatus } from '../src/domain/program-ops.js';
import { STARTER_PACK } from '../src/domain/catalog.js';
import { MUSCLE_IDS } from '../src/domain/muscles.js';
import { editDistance, findSimilar, duplicatePairs } from '../src/domain/similarity.js';
import { exerciseKey } from '../src/domain/exercise.js';
import { validateRecord, checkReferences } from '../src/data/schema.js';
import { legacySample } from './helpers.mjs';

async function setup() {
  const repo = new MemoryRepository(); const user = await ensureLocalProfile(repo);
  return { repo, user, ed: new ProgramEditor(repo, user.id), lib: new ExerciseLibrary(repo, user.id), vs: new VolumeSettings(repo, user.id) };
}
const week = (t, n) => t.weeks.find((w) => w.number === n);
const prog = (ed, name = 'P') => ed.createProgram({ name, durationWeeks: 2, structure: 'torsopierna' });
const addTo = async (ed, id, name, muscle, w = 1) => { const s = week(await ed.loadTree(id), w).sessions[0]; await ed.addExercise(s.id, { name, muscle }); };

test('crear ejercicio con ficha completa y validaciones', async () => {
  const { lib } = await setup();
  const e = await lib.create({ name: ' Press banca ', primaryMuscle: 'pectoral', secondaryMuscles: ['triceps'], movementPattern: 'empuje-horizontal', equipment: 'barra', type: 'multiarticular', notes: 'Pausa', videoUrl: 'https://youtu.be/x' });
  assert.equal(e.name, 'Press banca'); assert.equal(e.nameKey, 'press banca');
  await assert.rejects(() => lib.create({ name: 'press de banca' }), { code: 'DUPLICATE' });          // mismo nombre normalizado
  await assert.rejects(() => lib.create({ name: '  ' }), { code: 'VALIDATION' });
  await assert.rejects(() => lib.create({ name: 'A', primaryMuscle: 'pectoral', secondaryMuscles: ['pectoral'] }), { code: 'VALIDATION' });
  await assert.rejects(() => lib.create({ name: 'B', videoUrl: 'javascript:alert(1)' }), { code: 'VALIDATION' });
  await assert.rejects(() => lib.create({ name: 'C', equipment: 'inventado' }), { code: 'VALIDATION' });
});

test('renombrar corrige la errata en todos los programas sin tocar el histórico', async () => {
  const { repo, user, ed, lib } = await setup();
  await runLegacyImport(repo, JSON.stringify(legacySample), user.id);
  const logsBefore = await repo.list('workoutLogs'); const setsBefore = await repo.list('setLogs');
  const ex = (await repo.list('exercises')).find((e) => e.name === 'Press banca');
  const other = await prog(ed); await addTo(ed, other, 'Press banca', 'pectoral');
  await lib.update(ex.id, { name: 'Press de banca plano' });
  const t = await ed.loadTree(other);
  assert.equal(week(t, 1).sessions[0].exercises[0].exercise.name, 'Press de banca plano');
  assert.deepEqual(await repo.list('workoutLogs'), logsBefore);                                         // snapshot con el nombre de entonces
  assert.deepEqual(await repo.list('setLogs'), setsBefore);
  assert.equal(logsBefore[0].plannedSnapshot.exercises[0].exerciseName, 'Press banca');
  const rem = await lib.create({ name: 'Zancada inversa' });
  await assert.rejects(() => lib.update(rem.id, { name: 'Press de banca plano' }), { code: 'DUPLICATE' });
});

test('archivar oculta del selector pero no de los programas; añadir por nombre lo restaura', async () => {
  const { ed, lib } = await setup(); const id = await prog(ed);
  await addTo(ed, id, 'Curl', 'biceps');
  const ex = (await lib.pickerList())[0];
  await lib.archive(ex.id);
  assert.equal((await lib.pickerList()).length, 0);
  assert.equal(week(await ed.loadTree(id), 1).sessions[0].exercises[0].exercise.name, 'Curl');
  await addTo(ed, id, 'curl', undefined, 2);
  assert.equal((await lib.pickerList()).length, 1);
  assert.equal((await lib.pickerList())[0].archivedAt, null);
});

test('eliminar: solo sin uso; con uso hay que archivar o fusionar', async () => {
  const { repo, user, ed, lib } = await setup();
  const free = await lib.create({ name: 'Sin uso' });
  await lib.remove(free.id); assert.equal(await repo.get('exercises', free.id), null);
  const id = await prog(ed); await addTo(ed, id, 'Usado', 'dorsal');
  const used = (await lib.pickerList()).find((e) => e.name === 'Usado');
  await assert.rejects(() => lib.remove(used.id), { code: 'IN_USE' });
  await ed.removeExercise(week(await ed.loadTree(id), 1).sessions[0].exercises[0].id);                  // ya no está en ningún programa
  await lib.remove(used.id); assert.equal(await repo.get('exercises', used.id), null);
  await runLegacyImport(repo, JSON.stringify(legacySample), user.id);                                   // con registros: nunca se elimina
  const logged = (await repo.list('exercises')).find((e) => e.name === 'Press banca');
  const p = (await repo.list('programs')).find((x) => x.name === 'Hipertrofia A');
  await ed.removeExercise(week(await ed.loadTree(p.id), 1).sessions[0].exercises[0].id);                // sigue habiendo series registradas
  await assert.rejects(() => lib.remove(logged.id), { code: 'IN_USE' });
});

test('fusionar: reasigna programas con revisión, conserva los registros y evita cadenas', async () => {
  const { repo, user, ed, lib } = await setup();
  await runLegacyImport(repo, JSON.stringify(legacySample), user.id);
  const [imported] = await repo.list('programs');
  const typo = await lib.create({ name: 'Pres banca' });
  const p2 = await prog(ed, 'Otro'); await addTo(ed, p2, 'Pres banca', 'pectoral'); await addTo(ed, p2, 'Pres banca', 'pectoral', 2);
  const target = (await repo.list('exercises')).find((e) => e.name === 'Press banca');
  const logs = await repo.list('setLogs'); const snaps = await repo.list('workoutLogs');
  assert.deepEqual(await lib.mergeImpact(typo.id), { exercises: 2, programs: 1 });
  const r = await lib.merge(typo.id, target.id);
  assert.deepEqual(r, { programs: 1, exercises: 2 });
  const t = await ed.loadTree(p2);
  assert.equal(week(t, 1).sessions[0].exercises[0].exercise.id, target.id);
  assert.match((await ed.history(p2))[0].changes.at(-1).label, /«Pres banca» unido a «Press banca»/);
  const gone = await repo.get('exercises', typo.id, { includeDeleted: true });
  assert.equal(gone.mergedIntoId, target.id); assert.ok(gone.deletedAt);
  assert.deepEqual(await repo.list('setLogs'), logs); assert.deepEqual(await repo.list('workoutLogs'), snaps);   // histórico intacto
  assert.deepEqual(checkReferences(await repo.exportAll()), []);
  // cadena: A→B y luego B→C deja A apuntando a C
  const c = await lib.create({ name: 'Press banca plano' });
  await lib.merge(target.id, c.id);
  assert.equal((await repo.get('exercises', typo.id, { includeDeleted: true })).mergedIntoId, c.id);
  await assert.rejects(() => lib.merge(c.id, c.id), { code: 'VALIDATION' });
  assert.ok(imported);
});

test('pack inicial: válido, sin duplicados y repetible', async () => {
  const { repo, lib } = await setup();
  await lib.create({ name: 'Press de banca con barra' });                                               // ya existe uno equivalente
  const a = await lib.addStarterPack();
  assert.equal(a.skipped, 1);                                                                           // «Press de banca con barra» equivale a «Press banca con barra» tras normalizar
  const all = await repo.list('exercises');
  assert.ok(all.length >= 45);
  for (const e of all) assert.deepEqual(validateRecord('exercises', e), []);
  assert.equal(new Set(all.map((e) => e.nameKey)).size, all.length);
  const b = await lib.addStarterPack(); assert.equal(b.added, 0);
  for (const x of STARTER_PACK) { assert.ok(MUSCLE_IDS.includes(x.primaryMuscle)); assert.ok(x.secondaryMuscles.every((m) => MUSCLE_IDS.includes(m) && m !== x.primaryMuscle)); }
});

test('nombres parecidos: detecta erratas y parejas', () => {
  assert.equal(editDistance('pres banca', 'press banca'), 1);
  const ex = ['Press banca', 'Remo con barra', 'Curl martillo'].map((n) => ({ name: n, nameKey: exerciseKey(n) }));
  assert.deepEqual(findSimilar('Pres banca', ex).map((e) => e.name), ['Press banca']);
  assert.deepEqual(findSimilar('Sentadilla', ex), []);
  assert.deepEqual(findSimilar('Press banca', ex), []);                                                  // idéntico no es "parecido"
  const pairs = duplicatePairs([...ex, { name: 'Remo con baraa', nameKey: exerciseKey('Remo con baraa') }]);
  assert.equal(pairs.length, 1);
});

test('volumen: secundarios con peso configurable y objetivos editables', async () => {
  const { ed, lib, vs } = await setup(); const id = await prog(ed);
  const bench = await lib.create({ name: 'Press banca', primaryMuscle: 'pectoral', secondaryMuscles: ['triceps', 'deltoides-anterior'] });
  const s = week(await ed.loadTree(id), 1).sessions[0];
  await ed.addExercise(s.id, { exerciseId: bench.id });                                                   // 3 series
  const tree = await ed.loadTree(id);
  assert.equal(plannedVolume(tree)[0].byMuscle.pectoral, 3);
  assert.equal(plannedVolume(tree)[0].byMuscle.triceps, 1.5);                                            // por defecto: medio
  assert.equal(plannedVolume(tree, { secondaryWeight: 0 })[0].byMuscle.triceps, undefined);
  assert.equal(plannedVolume(tree, { secondaryWeight: 1 })[0].byMuscle.triceps, 3);
  assert.equal(volumeStatus(8, 'pectoral'), 'low');
  assert.equal(volumeStatus(8, 'pectoral', { pectoral: [6, 12] }), 'ok');

  assert.equal((await vs.get()).secondaryWeight, 0.5); assert.deepEqual((await vs.get()).targets.pectoral, [10, 20]);
  const t = (await vs.get()).targets; t.pectoral = [6, 12];
  await vs.setTargets(t); await vs.setSecondaryWeight(1);
  const got = await vs.get(); assert.deepEqual(got.targets.pectoral, [6, 12]); assert.equal(got.secondaryWeight, 1);
  t.dorsal = [20, 10]; await assert.rejects(() => vs.setTargets(t), { code: 'VALIDATION' });
  t.dorsal = [10, 'x']; await assert.rejects(() => vs.setTargets(t), { code: 'VALIDATION' });
  await assert.rejects(() => vs.setSecondaryWeight(0.7), { code: 'VALIDATION' });
  await vs.resetTargets(); assert.deepEqual((await vs.get()).targets.pectoral, [10, 20]);
});

test('compatibilidad: datos de la v0.3.1 siguen siendo válidos y las copias incluyen lo nuevo', async () => {
  const { repo, lib, vs } = await setup();
  const old = { id: 'e1', ownerId: 'u', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), deletedAt: null, name: 'X', nameKey: 'x', isCustom: true, secondaryMuscles: [] };
  assert.deepEqual(validateRecord('exercises', old), []);                                              // sin campos nuevos
  await lib.create({ name: 'Con ficha', primaryMuscle: 'dorsal', secondaryMuscles: ['biceps'], videoUrl: 'https://x.com/v' });
  await vs.setSecondaryWeight(0);
  const parsed = parseBackup(JSON.stringify(await createBackup(repo)));
  const other = new MemoryRepository(); await ensureLocalProfile(other);
  await restoreBackup(other, parsed.backup);
  assert.equal((await other.list('exercises'))[0].videoUrl, 'https://x.com/v');
  assert.equal((await other.list('coachProfiles'))[0].secondaryWeight, 0);
});
