import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryRepository } from '../src/data/memory-repository.js';
import { ensureLocalProfile } from '../src/services/profile-service.js';
import { ProgramEditor } from '../src/services/program-editor-service.js';
import { runLegacyImport } from '../src/services/legacy-import-service.js';
import { summarizePrograms } from '../src/services/program-service.js';
import { plannedVolume, volumeStatus } from '../src/domain/program-ops.js';
import { checkReferences } from '../src/data/schema.js';
import { legacySample } from './helpers.mjs';

async function setup() {
  const repo = new MemoryRepository(); const user = await ensureLocalProfile(repo);
  return { repo, user, ed: new ProgramEditor(repo, user.id) };
}
const week = (tree, n) => tree.weeks.find((w) => w.number === n);
const names = (w) => w.sessions.map((s) => s.name);

async function demo(ed, opts = {}) {
  const id = await ed.createProgram({ name: 'Demo', durationWeeks: 4, structure: 'torsopierna', startDate: '2026-09-07', ...opts });
  return id;
}

test('crear programa: estructura, semanas independientes, asignación y revisión', async () => {
  const { repo, ed } = await setup();
  const id = await ed.createProgram({ name: 'PPL', durationWeeks: 4, structure: 'ppl' });
  const t = await ed.loadTree(id);
  assert.equal(t.weeks.length, 4); assert.equal(t.blocks.length, 1);
  assert.deepEqual(names(week(t, 1)), ['Push A', 'Pull A', 'Legs A', 'Push B', 'Pull B', 'Legs B']);
  assert.equal((await repo.list('sessions')).length, 24);
  assert.equal((await repo.list('assignments')).length, 1);
  assert.equal((await ed.history(id)).length, 1);
  assert.deepEqual(checkReferences(await repo.exportAll()), []);
  await assert.rejects(() => ed.createProgram({ name: '  ' }), { code: 'VALIDATION' });
  await assert.rejects(() => ed.createProgram({ name: 'x', durationWeeks: 99 }), { code: 'VALIDATION' });
});

test('independencia: editar una semana no altera las demás', async () => {
  const { ed } = await setup(); const id = await demo(ed);
  let t = await ed.loadTree(id);
  const s1 = week(t, 1).sessions[0], s2 = week(t, 2).sessions[0];
  await ed.addExercise(s1.id, { name: 'Press banca', muscle: 'pectoral' });
  await ed.renameSession(s1.id, 'Torso pesado');
  t = await ed.loadTree(id);
  assert.equal(week(t, 1).sessions[0].exercises.length, 1);
  assert.equal(week(t, 2).sessions[0].exercises.length, 0);
  assert.equal(week(t, 1).sessions[0].name, 'Torso pesado');
  assert.equal(week(t, 2).sessions[0].name, 'Torso A');
  await ed.addExercise(s2.id, { name: 'press de banca' });       // mismo ejercicio de la biblioteca, sin duplicar
  await ed.updateExercise(week(await ed.loadTree(id), 2).sessions[0].exercises[0].id, { repMin: 5, repMax: 6 });
  t = await ed.loadTree(id);
  assert.equal(t.weeks.flatMap((w) => w.sessions).flatMap((s) => s.exercises).filter((e) => e.exercise.nameKey).length, 2);
  assert.equal(week(t, 1).sessions[0].exercises[0].repMin, 8);
  assert.equal(week(t, 2).sessions[0].exercises[0].repMin, 5);
});

test('copiar semana: copia profunda con ids nuevos y reemplaza el destino', async () => {
  const { repo, ed } = await setup(); const id = await demo(ed);
  const s = week(await ed.loadTree(id), 1).sessions[0];
  await ed.addExercise(s.id, { name: 'Remo', muscle: 'dorsal' });
  await ed.copyWeekTo(id, 1, [2, 3]);
  let t = await ed.loadTree(id);
  assert.equal(week(t, 3).sessions[0].exercises[0].exercise.name, 'Remo');
  assert.notEqual(week(t, 3).sessions[0].id, week(t, 1).sessions[0].id);
  assert.notEqual(week(t, 3).sessions[0].exercises[0].id, week(t, 1).sessions[0].exercises[0].id);
  await ed.setSetCount(week(t, 3).sessions[0].exercises[0].id, 5);       // editar la copia no toca el origen
  t = await ed.loadTree(id);
  assert.equal(week(t, 1).sessions[0].exercises[0].sets.length, 3);
  assert.equal(week(t, 3).sessions[0].exercises[0].sets.length, 5);
  assert.equal(week(t, 2).sessions.length, 4);                              // el destino no duplica sesiones
  assert.deepEqual(checkReferences(await repo.exportAll()), []);
  await assert.rejects(() => ed.copyWeekTo(id, 1, [1]), { code: 'VALIDATION' });
});

test('aplicar sesión a otras semanas sustituye la de su misma posición', async () => {
  const { ed } = await setup(); const id = await demo(ed);
  const s = week(await ed.loadTree(id), 1).sessions[1];                     // "Pierna A"
  await ed.addExercise(s.id, { name: 'Sentadilla', muscle: 'cuadriceps' });
  await ed.applySessionToWeeks(s.id, [3, 4]);
  const t = await ed.loadTree(id);
  assert.equal(week(t, 4).sessions.length, 4);
  assert.equal(week(t, 4).sessions[1].exercises[0].exercise.name, 'Sentadilla');
  assert.equal(week(t, 2).sessions[1].exercises.length, 0);
});

test('series, ejercicios y validaciones', async () => {
  const { ed } = await setup(); const id = await demo(ed);
  await ed.addExercise(week(await ed.loadTree(id), 1).sessions[0].id, { name: 'Curl', muscle: 'biceps' });
  let pe = week(await ed.loadTree(id), 1).sessions[0].exercises[0];
  await ed.updateExercise(pe.id, { repMin: 6, repMax: 8, targetRpe: '8' });
  pe = week(await ed.loadTree(id), 1).sessions[0].exercises[0];
  assert.ok(pe.sets.every((s) => s.repMin === 6 && s.repMax === 8 && s.targetRpe === '8'));
  await ed.updateSet(pe.sets[0].id, { targetLoadKg: '22,5' });
  await ed.updateExercise(pe.id, { repMin: 10, repMax: 12 });
  pe = week(await ed.loadTree(id), 1).sessions[0].exercises[0];
  assert.equal(pe.sets[0].targetLoadKg, 22.5);
  await assert.rejects(() => ed.updateExercise(pe.id, { repMin: 12, repMax: 8 }), { code: 'VALIDATION' });
  await assert.rejects(() => ed.setSetCount(pe.id, 0), { code: 'VALIDATION' });
  await ed.setSetCount(pe.id, 4); await ed.setSetCount(pe.id, 2);
  assert.equal(week(await ed.loadTree(id), 1).sessions[0].exercises[0].sets.length, 2);
  await ed.removeExercise(pe.id);
  assert.equal(week(await ed.loadTree(id), 1).sessions[0].exercises.length, 0);
});

test('reordenar sesiones y ejercicios', async () => {
  const { ed } = await setup(); const id = await demo(ed);
  const s = week(await ed.loadTree(id), 1).sessions;
  await ed.moveSession(s[0].id, 1);
  assert.deepEqual(names(week(await ed.loadTree(id), 1)).slice(0, 2), ['Pierna A', 'Torso A']);
  await ed.moveSession(s[0].id, 1); await ed.moveSession(s[0].id, 1); await ed.moveSession(s[0].id, 1);
  await ed.moveSession(s[0].id, 1);                                          // ya al final: no hace nada ni falla
  await ed.addExercise(s[1].id, { name: 'A', muscle: 'gluteo' }); await ed.addExercise(s[1].id, { name: 'B' });
  const ex = week(await ed.loadTree(id), 1).sessions.find((x) => x.id === s[1].id).exercises;
  await ed.moveExercise(ex[1].id, -1);
  assert.deepEqual(week(await ed.loadTree(id), 1).sessions.find((x) => x.id === s[1].id).exercises.map((e) => e.exercise.name), ['B', 'A']);
});

test('semanas y bloques: añadir, quitar, reorganizar y validar', async () => {
  const { repo, ed } = await setup(); const id = await demo(ed);
  const n = await ed.addWeek(id, { copyFromWeek: 4 }); assert.equal(n, 5);
  let t = await ed.loadTree(id);
  assert.equal(t.program.durationWeeks, 5); assert.equal(t.blocks[0].endWeek, 5); assert.equal(week(t, 5).sessions.length, 4);
  await ed.addWeek(id); assert.equal(week(await ed.loadTree(id), 6).sessions.length, 0);
  await assert.rejects(() => ed.setBlocks(id, [{ name: 'A', weeks: 2 }]), { code: 'VALIDATION' });
  await ed.setBlocks(id, [{ id: t.blocks[0].id, name: 'Acumulación', weeks: 4 }, { name: 'Intensificación', weeks: 2 }]);
  t = await ed.loadTree(id);
  assert.deepEqual(t.blocks.map((b) => [b.name, b.startWeek, b.endWeek]), [['Acumulación', 1, 4], ['Intensificación', 5, 6]]);
  assert.equal(week(t, 5).blockId, t.blocks[1].id);
  await ed.removeLastWeek(id); await ed.removeLastWeek(id);                  // el 2.º bloque queda vacío y se archiva
  t = await ed.loadTree(id);
  assert.equal(t.weeks.length, 4); assert.equal(t.blocks.length, 1);
  assert.deepEqual(checkReferences(await repo.exportAll()), []);
});

test('historial de modificaciones: se agrupa, y se separa cuando ya hay registros', async () => {
  const { repo, user, ed } = await setup();
  const id = await demo(ed);
  const s = week(await ed.loadTree(id), 1).sessions[0];
  await ed.renameSession(s.id, 'X'); await ed.addExercise(s.id, { name: 'Y' });
  let h = await ed.history(id);
  assert.equal(h.length, 1); assert.equal(h[0].changes.length, 3);          // creación + 2 cambios, agrupados
  assert.match(h[0].summary, /3 cambios/);
  // Un entreno registrado contra la revisión actual cierra esa revisión
  const t = await ed.loadTree(id); const asg = (await repo.list('assignments'))[0];
  await repo.insertRecords({ workoutLogs: [{ ...ed._base(new Date().toISOString()), id: 'log1', assignmentId: asg.id, programId: id, weekId: t.weeks[0].id, sessionId: s.id, athleteId: user.id, date: '2026-09-07', dateEstimated: false, revision: 1, plannedSnapshot: {}, status: 'completed' }] });
  await ed.renameSession(s.id, 'Z');
  h = await ed.history(id);
  assert.equal(h.length, 2); assert.equal(h[0].revision, 2);
});

test('el histórico realizado NO cambia al editar o borrar la programación', async () => {
  const { repo, user, ed } = await setup();
  await runLegacyImport(repo, JSON.stringify(legacySample), user.id);
  const [prog] = await repo.list('programs');
  const before = { logs: await repo.list('workoutLogs'), sets: await repo.list('setLogs') };
  let t = await ed.loadTree(prog.id);
  const pe = week(t, 1).sessions[0].exercises[0];
  await ed.updateExercise(pe.id, { repMin: 3, repMax: 4, targetRpe: '9' });
  await ed.setSetCount(pe.id, 1);
  await ed.removeExercise(pe.id);
  await ed.deleteSession(week(t, 2).sessions[0].id);
  await ed.copyWeekTo(prog.id, 3, [1, 2]);
  await ed.removeLastWeek(prog.id);
  const after = { logs: await repo.list('workoutLogs'), sets: await repo.list('setLogs') };
  assert.deepEqual(after, before);
  assert.deepEqual(checkReferences(await repo.exportAll()), []);
  const ws = await ed.logsPerWeek(prog.id);
  assert.ok(ws.get(1) >= 1);
});

test('duplicar, plantillas y crear desde plantilla (sin copiar registros)', async () => {
  const { repo, user, ed } = await setup();
  await runLegacyImport(repo, JSON.stringify(legacySample), user.id);
  const [prog] = await repo.list('programs');
  const dup = await ed.duplicateProgram(prog.id, { name: 'Copia' });
  assert.equal((await repo.list('workoutLogs', { where: { programId: dup } })).length, 0);
  assert.equal((await repo.list('sessions', { where: { programId: dup } })).length, 6);
  const tpl = await ed.saveAsTemplate(dup, { name: 'Mi plantilla' });
  assert.equal((await repo.list('assignments', { where: { programId: tpl } })).length, 0);
  const fromTpl = await ed.createFromTemplate(tpl, { name: 'Nuevo mes', startDate: '2027-01-11' });
  assert.equal((await repo.get('programs', fromTpl)).isTemplate, false);
  assert.equal((await repo.list('assignments', { where: { programId: fromTpl } })).length, 1);
  // independencia entre original y copia
  const t1 = await ed.loadTree(dup); await ed.removeExercise(week(t1, 1).sessions[0].exercises[0].id);
  assert.equal(week(await ed.loadTree(prog.id), 1).sessions[0].exercises.length, 2);
  const rows = await summarizePrograms(repo);
  assert.equal(rows.filter((r) => r.isTemplate).length, 1);
  assert.deepEqual(checkReferences(await repo.exportAll()), []);
});

test('eliminar programa: desaparece de las listas pero se conserva', async () => {
  const { repo, user, ed } = await setup();
  await runLegacyImport(repo, JSON.stringify(legacySample), user.id);
  const [prog] = await repo.list('programs');
  await ed.deleteProgram(prog.id);
  assert.equal((await summarizePrograms(repo)).length, 0);
  assert.ok(await repo.get('programs', prog.id, { includeDeleted: true }));
  assert.ok((await repo.list('workoutLogs')).length > 0);
});

test('volumen planificado por músculo', async () => {
  const { ed } = await setup(); const id = await demo(ed);
  const s = week(await ed.loadTree(id), 1).sessions[0];
  await ed.addExercise(s.id, { name: 'Press', muscle: 'pectoral' }); await ed.addExercise(s.id, { name: 'Aperturas', muscle: 'pectoral' });
  const vol = plannedVolume(await ed.loadTree(id));
  assert.equal(vol[0].byMuscle.pectoral, 6); assert.equal(vol[1].total, 0);
  assert.equal(volumeStatus(6, 'pectoral'), 'low'); assert.equal(volumeStatus(12, 'pectoral'), 'ok'); assert.equal(volumeStatus(25, 'pectoral'), 'high');
});
