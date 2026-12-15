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

// ---------- v0.3.1: carga lineal y escala por sesión ----------
async function withExercise(ed) {
  const id = await demo(ed);
  const s = week((await ed.loadTree(id)), 1).sessions[0];
  await ed.addExercise(s.id, { name: 'Press banca', muscle: 'pectoral' });
  const get = async () => week(await ed.loadTree(id), 1).sessions[0].exercises[0];
  return { id, s, get };
}
const loads = (pe) => pe.sets.map((x) => x.targetLoadKg);

test('carga lineal: la carga de una serie se copia a las siguientes que tenían su mismo valor', async () => {
  const { ed } = await setup(); const { get } = await withExercise(ed);
  let pe = await get();
  await ed.updateSet(pe.sets[0].id, { targetLoadKg: '80' });
  assert.deepEqual(loads(await get()), [80, 80, 80]);
  await ed.updateSet(pe.sets[2].id, { targetLoadKg: '75' });                 // excepción en la última serie
  assert.deepEqual(loads(await get()), [80, 80, 75]);
  await ed.updateSet(pe.sets[0].id, { targetLoadKg: '82,5' });               // cambia la general: la excepción se respeta
  assert.deepEqual(loads(await get()), [82.5, 82.5, 75]);
  await ed.updateSet(pe.sets[1].id, { targetLoadKg: '85' });                 // una serie intermedia solo afecta a las siguientes iguales
  assert.deepEqual(loads(await get()), [82.5, 85, 75]);
  await ed.updateSet(pe.sets[0].id, { targetLoadKg: '' });                   // vaciar también se propaga
  assert.deepEqual(loads(await get()), [null, 85, 75]);
  await assert.rejects(() => ed.updateSet(pe.sets[0].id, { targetLoadKg: '-5' }), { code: 'VALIDATION' });
});

test('carga lineal: las series nuevas heredan la carga general', async () => {
  const { ed } = await setup(); const { get } = await withExercise(ed);
  let pe = await get();
  await ed.updateSet(pe.sets[0].id, { targetLoadKg: '60' });
  await ed.updateSet(pe.sets[2].id, { targetLoadKg: '50' });
  await ed.setSetCount(pe.id, 5);
  assert.deepEqual(loads(await get()), [60, 60, 50, 60, 60]);
});

test('carga lineal: se conserva al copiar la semana', async () => {
  const { ed, } = await setup(); const { id, get } = await withExercise(ed);
  const pe = await get(); await ed.updateSet(pe.sets[0].id, { targetLoadKg: '70' });
  await ed.copyWeekTo(id, 1, [2]);
  assert.deepEqual(loads(week(await ed.loadTree(id), 2).sessions[0].exercises[0]), [70, 70, 70]);
});

test('escala por sesión: convierte objetivos, hereda del programa y se copia a otras semanas', async () => {
  const { ed } = await setup(); const { id, s, get } = await withExercise(ed);
  const pe = await get();
  await ed.updateExercise(pe.id, { targetRpe: '7-8' });
  let r = await ed.setSessionScale(s.id, 'RIR');
  assert.deepEqual([r.converted, r.skipped, r.scale], [1, 0, 'RIR']);
  pe.sets = (await get()).sets;
  assert.equal((await get()).targetRpe, '2-3');
  assert.ok((await get()).sets.every((x) => x.targetRpe === '2-3'));
  assert.equal(week(await ed.loadTree(id), 1).sessions[0].intensityScale, 'RIR');
  assert.equal(week(await ed.loadTree(id), 2).sessions[0].intensityScale ?? null, null);      // otras semanas no cambian
  await ed.applySessionToWeeks(s.id, [2]);
  assert.equal(week(await ed.loadTree(id), 2).sessions[0].intensityScale, 'RIR');             // se copia con la sesión
  r = await ed.setSessionScale(s.id, null);                                                   // vuelve a heredar (RPE del programa)
  assert.deepEqual([r.converted, r.scale], [1, 'RPE']);
  assert.equal((await get()).targetRpe, '7-8');
  r = await ed.setSessionScale(s.id, 'RPE');                                                  // explícita pero igual a la efectiva: sin conversión
  assert.equal(r.converted, 0); assert.equal((await get()).targetRpe, '7-8');
  await assert.rejects(() => ed.setSessionScale(s.id, 'XYZ'), { code: 'VALIDATION' });
});

test('escala por sesión: lo no convertible se deja tal cual y se avisa', async () => {
  const { ed } = await setup(); const { s, get } = await withExercise(ed);
  const pe = await get(); await ed.updateExercise(pe.id, { targetRpe: 'fallo' });
  const r = await ed.setSessionScale(s.id, 'RIR');
  assert.deepEqual([r.converted, r.skipped], [0, 1]);
  assert.equal((await get()).targetRpe, 'fallo');
});

test('escala por sesión: queda en el historial y no toca los registros', async () => {
  const { repo, user, ed } = await setup();
  await runLegacyImport(repo, JSON.stringify(legacySample), user.id);
  const [prog] = await repo.list('programs'); const before = await repo.list('setLogs');
  const s = week(await ed.loadTree(prog.id), 1).sessions[0];
  await ed.setSessionScale(s.id, 'RIR');
  assert.deepEqual(await repo.list('setLogs'), before);
  assert.match((await ed.history(prog.id))[0].changes.at(-1).label, /usa RIR/);
});

// ---------- v0.4.1: escala de esfuerzo por ejercicio ----------
import { effectiveScale } from '../src/domain/intensity.js';

async function twoExercises(ed) {
  const id = await demo(ed); const s = week(await ed.loadTree(id), 1).sessions[0];
  await ed.addExercise(s.id, { name: 'Press banca', muscle: 'pectoral' }); await ed.addExercise(s.id, { name: 'Crunch', muscle: 'abdomen' });
  const get = async (n = 1) => week(await ed.loadTree(id), n).sessions[0].exercises;
  const [a, b] = await get(); await ed.updateExercise(a.id, { targetRpe: '7-8' }); await ed.updateExercise(b.id, { targetRpe: '8' });
  return { id, s, get };
}

test('escala por ejercicio: cambia solo ese ejercicio y convierte su objetivo', async () => {
  const { ed } = await setup(); const { s, get } = await twoExercises(ed);
  let [a, b] = await get();
  const r = await ed.setExerciseScale(b.id, 'RIR');
  assert.deepEqual([r.converted, r.skipped, r.scale], [1, 0, 'RIR']);
  [a, b] = await get();
  assert.equal(b.targetRpe, '2'); assert.ok(b.sets.every((x) => x.targetRpe === '2')); assert.equal(b.intensityScale, 'RIR');
  assert.equal(a.targetRpe, '7-8'); assert.equal(a.intensityScale ?? null, null);                          // el otro ejercicio no cambia
  assert.equal(effectiveScale(a, s, { intensityScale: 'RPE' }), 'RPE'); assert.equal(effectiveScale(b, s, { intensityScale: 'RPE' }), 'RIR');
  const back = await ed.setExerciseScale(b.id, null);                                                       // heredar: vuelve a RPE y reconvierte
  assert.deepEqual([back.converted, back.scale], [1, 'RPE']); assert.equal((await get())[1].targetRpe, '8');
  assert.equal((await ed.setExerciseScale(b.id, null)).converted, 0);                                       // sin cambio: no hace nada
  await assert.rejects(() => ed.setExerciseScale(b.id, 'XYZ'), { code: 'VALIDATION' });
});

test('escala por ejercicio: prioridad ejercicio > sesión > programa', async () => {
  const { ed } = await setup(); const { s, get } = await twoExercises(ed);
  const [a, b] = await get();
  await ed.setExerciseScale(b.id, 'RPE');                                                                   // explícita (igual a la del programa)
  await ed.setSessionScale(s.id, 'RIR');                                                                    // la sesión pasa a RIR
  const [a2, b2] = await get();
  assert.equal(a2.targetRpe, '2-3');                                                                        // hereda: se convierte
  assert.equal(b2.targetRpe, '8'); assert.equal(b2.intensityScale, 'RPE');                                  // escala propia: no se toca
  assert.equal(a2.intensityScale ?? null, null);
});

test('escala por ejercicio: no convertible se deja tal cual y las copias la conservan', async () => {
  const { ed } = await setup(); const { id, get } = await twoExercises(ed);
  let [a, b] = await get();
  await ed.updateExercise(a.id, { targetRpe: 'fallo' });
  const r = await ed.setExerciseScale(a.id, 'RIR'); assert.deepEqual([r.converted, r.skipped], [0, 1]);
  assert.equal((await get())[0].targetRpe, 'fallo');
  await ed.setExerciseScale(b.id, 'RIR');
  await ed.copyWeekTo(id, 1, [2]);
  const w2 = await get(2); assert.deepEqual(w2.map((x) => x.intensityScale), ['RIR', 'RIR']); assert.equal(w2[1].targetRpe, '2');
  const dup = await ed.duplicateProgram(id, {});
  assert.deepEqual(week(await ed.loadTree(dup), 1).sessions[0].exercises.map((x) => x.intensityScale), ['RIR', 'RIR']);
  assert.match((await ed.history(id))[0].changes.map((c) => c.label).join('|'), /usa RIR/);
});

test('escala por ejercicio: no altera los registros históricos', async () => {
  const { repo, user, ed } = await setup();
  await runLegacyImport(repo, JSON.stringify(legacySample), user.id);
  const p = (await repo.list('programs'))[0]; const before = { s: await repo.list('setLogs'), l: await repo.list('workoutLogs') };
  const pe = week(await ed.loadTree(p.id), 1).sessions[0].exercises[0];
  await ed.setExerciseScale(pe.id, 'RIR');
  assert.deepEqual(await repo.list('setLogs'), before.s); assert.deepEqual(await repo.list('workoutLogs'), before.l);
});
