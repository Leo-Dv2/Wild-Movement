import 'fake-indexeddb/auto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { IndexedDbRepository } from '../src/data/indexeddb-repository.js';
import { ensureLocalProfile } from '../src/services/profile-service.js';
import { previewLegacyImport, runLegacyImport } from '../src/services/legacy-import-service.js';
import { createBackup, parseBackup, restoreBackup, undoLastRestore } from '../src/services/backup-service.js';
import { checkReferences } from '../src/data/schema.js';
import { summarizePrograms } from '../src/services/program-service.js';
import { legacySample } from './helpers.mjs';

async function fresh() {
  const repo = new IndexedDbRepository({ name: 'imp-' + Math.random() });
  await repo.init();
  const user = await ensureLocalProfile(repo);
  return { repo, user };
}
const text = JSON.stringify(legacySample);

test('importador: convierte programación y registros con el recuento esperado', async () => {
  const { repo, user } = await fresh();
  const s = await runLegacyImport(repo, text, user.id);
  assert.equal(s.programas, 1);
  assert.equal(s.semanas, 3);
  assert.equal(s.sesiones, 6);                 // 2 sesiones × 3 semanas, independientes
  assert.equal(s.ejerciciosNuevos, 2);         // "Press banca" y "press  de banca" se unifican; fila vacía ignorada
  assert.equal(s.seriesRegistradas, 4);        // 3 en la semana 1 + 1 en la 2
  assert.equal(s.entrenamientosRegistrados, 2);
  const data = await repo.exportAll();
  assert.deepEqual(checkReferences(data), []);
  const log = data.workoutLogs.find((l) => l.plannedSnapshot.weekNumber === 1);
  assert.equal(log.dateEstimated, true);
  assert.equal(log.date, '2026-09-07');
  const sets = data.setLogs.filter((x) => x.workoutLogId === log.id).sort((a, b) => a.setIndex - b.setIndex);
  assert.deepEqual(sets.map((x) => [x.reps, x.intensity, x.loadKg]), [[10, 7, 80], [9, 8, 80], [8, 8, 80]]);
  assert.equal(data.setLogs.find((x) => x.loadKg === 82.5).setIndex, 1); // coma decimal
});

test('importador: no duplica la misma copia', async () => {
  const { repo, user } = await fresh();
  await runLegacyImport(repo, text, user.id);
  const n = (await repo.list('programs')).length;
  await assert.rejects(() => runLegacyImport(repo, text, user.id), { code: 'LEGACY_DUPLICATE' });
  assert.equal((await repo.list('programs')).length, n);
  assert.equal((await previewLegacyImport(repo, text, user.id)).alreadyImported, true);
});

test('importador: rechaza texto ilegible sin tocar datos', async () => {
  const { repo, user } = await fresh();
  await assert.rejects(() => runLegacyImport(repo, '{no es json', user.id), { code: 'LEGACY_UNREADABLE' });
  assert.equal((await repo.list('programs')).length, 0);
});

test('editar la programación NO altera el histórico (snapshot de lo prescrito)', async () => {
  const { repo, user } = await fresh();
  await runLegacyImport(repo, text, user.id);
  const logBefore = (await repo.list('workoutLogs')).find((l) => l.plannedSnapshot.weekNumber === 1);
  const pe = (await repo.list('prescribedExercises'))[0];
  await repo.update('prescribedExercises', pe.id, { repMin: 5, repMax: 6, targetRpe: '9' });
  const logAfter = await repo.get('workoutLogs', logBefore.id);
  assert.deepEqual(logAfter.plannedSnapshot, logBefore.plannedSnapshot);
});

test('copia de seguridad: ida y vuelta, validación y deshacer', async () => {
  const { repo, user } = await fresh();
  await runLegacyImport(repo, text, user.id);
  const backup = await createBackup(repo);
  const parsed = parseBackup(JSON.stringify(backup));
  assert.equal(parsed.counts.setLogs, 4);

  const other = await fresh();
  await restoreBackup(other.repo, parsed.backup);
  assert.equal((await other.repo.list('setLogs')).length, 4);
  await undoLastRestore(other.repo);
  assert.equal((await other.repo.list('setLogs')).length, 0);
  assert.equal((await other.repo.list('users')).length, 1);
});

test('copia de seguridad: rechaza archivos incorrectos o corruptos', async () => {
  const { repo, user } = await fresh();
  await runLegacyImport(repo, text, user.id);
  const b = await createBackup(repo);
  assert.throws(() => parseBackup('xx'), { code: 'BACKUP_JSON' });
  assert.throws(() => parseBackup('{"app":"otra"}'), { code: 'BACKUP_APP' });
  assert.throws(() => parseBackup(JSON.stringify({ ...b, schemaVersion: 99 })), { code: 'BACKUP_NEWER' });
  const broken = structuredClone(b); broken.stores.sessions[0].programId = 'no-existe';
  assert.throws(() => parseBackup(JSON.stringify(broken)), { code: 'BACKUP_INVALID' });
  const bad = structuredClone(b); delete bad.stores.programs[0].name;
  assert.throws(() => parseBackup(JSON.stringify(bad)), { code: 'BACKUP_INVALID' });
  // Un restore inválido no debe alterar los datos existentes
  await assert.rejects(() => repo.replaceAll({ ...broken.stores }), { code: 'INVALID_DATASET' });
  assert.equal((await repo.list('programs')).length, 1);
});

test('resumen de programas', async () => {
  const { repo, user } = await fresh();
  await runLegacyImport(repo, text, user.id);
  const [p] = await summarizePrograms(repo, new Date('2026-09-15T10:00:00'));
  assert.equal(p.currentWeek, 2);
  assert.equal(p.sessionsPerWeek, 2);
  assert.equal(p.logs, 2);
});
