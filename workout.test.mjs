import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryRepository } from '../src/data/memory-repository.js';
import { ensureLocalProfile } from '../src/services/profile-service.js';
import { ProgramEditor } from '../src/services/program-editor-service.js';
import { ExerciseLibrary } from '../src/services/exercise-library-service.js';
import { WorkoutService, todayStr } from '../src/services/workout-service.js';
import { runLegacyImport } from '../src/services/legacy-import-service.js';
import { compareSet, compareExercise } from '../src/domain/workout.js';
import { checkReferences } from '../src/data/schema.js';
import { legacySample } from './helpers.mjs';

async function setup() {
  const repo = new MemoryRepository(); const user = await ensureLocalProfile(repo);
  return { repo, user, ed: new ProgramEditor(repo, user.id), ws: new WorkoutService(repo, user.id), lib: new ExerciseLibrary(repo, user.id) };
}
const week = (t, n) => t.weeks.find((w) => w.number === n);
// Programa con RIR por defecto: Press banca (hereda RIR) y Crunch (RPE propio)
async function torso(ed, extra = {}) {
  const id = await ed.createProgram({ name: 'Torso', durationWeeks: 3, structure: 'torsopierna', intensityScale: 'RIR', startDate: '2026-01-05', ...extra });
  const s = week(await ed.loadTree(id), 1).sessions[0];
  await ed.addExercise(s.id, { name: 'Press banca', muscle: 'pectoral' }); await ed.addExercise(s.id, { name: 'Crunch', muscle: 'abdomen' });
  const [a, b] = week(await ed.loadTree(id), 1).sessions[0].exercises;
  await ed.updateExercise(a.id, { repMin: 8, repMax: 10, targetRpe: '2-3' }); await ed.updateSet(a.sets[0].id, { targetLoadKg: '80' });
  await ed.updateExercise(b.id, { repMin: 10, repMax: 15, targetRpe: '8' }); await ed.setExerciseScale(b.id, 'RPE');
  return { id, sessionId: s.id, a: week(await ed.loadTree(id), 1).sessions[0].exercises[0], b: week(await ed.loadTree(id), 1).sessions[0].exercises[1] };
}

test('comparar serie: reps, carga y esfuerzo (RIR y RPE en sentido contrario, sin mezclar escalas)', () => {
  const ex = { repMin: 8, repMax: 10, targetRpe: '2-3' };
  const planned = { repMin: 8, repMax: 10, targetRpe: '2-3', targetLoadKg: 80 };
  const set = (o) => ({ reps: 9, loadKg: 80, intensity: 2, intensityScale: 'RIR', ...o });
  assert.deepEqual(compareSet(planned, ex, 'RIR', set({})), { done: true, repStatus: 'in', loadStatus: 'on', effortStatus: 'on' });
  assert.equal(compareSet(planned, ex, 'RIR', set({ reps: 7 })).repStatus, 'below');
  assert.equal(compareSet(planned, ex, 'RIR', set({ reps: 11 })).repStatus, 'above');
  assert.equal(compareSet(planned, ex, 'RIR', set({ loadKg: 77.5 })).loadStatus, 'below');
  assert.equal(compareSet(planned, ex, 'RIR', set({ intensity: 1 })).effortStatus, 'harder');       // RIR menor = más duro
  assert.equal(compareSet(planned, ex, 'RIR', set({ intensity: 4 })).effortStatus, 'easier');
  const rpe = { ...planned, targetRpe: '7-8' };
  assert.equal(compareSet(rpe, ex, 'RPE', set({ intensity: 9, intensityScale: 'RPE' })).effortStatus, 'harder'); // RPE mayor = más duro
  assert.equal(compareSet(rpe, ex, 'RPE', set({ intensity: 6, intensityScale: 'RPE' })).effortStatus, 'easier');
  assert.equal(compareSet(rpe, ex, 'RPE', set({ intensity: 8 })).effortStatus, 'mismatch');         // registrado en RIR frente a objetivo RPE: no se compara
  assert.equal(compareSet(planned, ex, 'RIR', null).done, false);
});

test('empezar: foto de lo planificado con la escala de cada ejercicio, retomar y evitar duplicados', async () => {
  const { ed, ws } = await setup(); const { id, sessionId } = await torso(ed);
  const r = await ws.start({ programId: id, weekNumber: 1, sessionId });
  const { log } = await ws.detail(r.id);
  assert.equal(log.status, 'in_progress'); assert.equal(log.date, todayStr()); assert.equal(log.dateEstimated, false);
  const snap = log.plannedSnapshot;
  assert.deepEqual(snap.exercises.map((e) => [e.exerciseName, e.intensityScale]), [['Press banca', 'RIR'], ['Crunch', 'RPE']]);
  assert.equal(snap.exercises[0].sets[0].targetLoadKg, 80); assert.equal(snap.exercises[0].sets.length, 3);
  assert.equal((await ws.start({ programId: id, weekNumber: 1, sessionId })).resumed, true);           // retoma el mismo
  await ws.finish(r.id, 'completed');
  await assert.rejects(() => ws.start({ programId: id, weekNumber: 1, sessionId }), { code: 'ALREADY_LOGGED' });
});

test('plantillas no se entrenan y no se admiten fechas futuras', async () => {
  const { ed, ws } = await setup(); const { id, sessionId } = await torso(ed);
  const tpl = await ed.saveAsTemplate(id, {});
  const ts = week(await ed.loadTree(tpl), 1).sessions[0];
  await assert.rejects(() => ws.start({ programId: tpl, weekNumber: 1, sessionId: ts.id }), { code: 'VALIDATION' });
  await assert.rejects(() => ws.start({ programId: id, weekNumber: 1, sessionId, date: '2999-01-01' }), { code: 'VALIDATION' });
  await assert.rejects(() => ws.start({ programId: id, weekNumber: 1, sessionId, date: 'ayer' }), { code: 'VALIDATION' });
});

test('guardar series: autoguardado, validaciones, escala por ejercicio y borrado al vaciar', async () => {
  const { repo, ed, ws } = await setup(); const { id, sessionId, a, b } = await torso(ed);
  const { id: logId } = await ws.start({ programId: id, weekNumber: 1, sessionId });
  const s1 = await ws.saveSet(logId, a.id, 1, { reps: '9', loadKg: '80', intensity: '2' });
  assert.deepEqual([s1.reps, s1.loadKg, s1.intensity, s1.intensityScale], [9, 80, 2, 'RIR']);
  const c1 = await ws.saveSet(logId, b.id, 1, { reps: 12, loadKg: null, intensity: '8,5' });
  assert.deepEqual([c1.intensity, c1.intensityScale], [8.5, 'RPE']);                                    // cada ejercicio, su escala
  await ws.saveSet(logId, a.id, 1, { reps: '10', loadKg: '82,5', intensity: '1' });                      // editar: misma fila
  const list = (await ws.detail(logId)).setLogs; assert.equal(list.length, 2); assert.equal(list.find((s) => s.prescribedExerciseId === a.id).loadKg, 82.5);
  assert.equal(list.find((s) => s.prescribedExerciseId === a.id).plannedSnapshot.targetLoadKg, 80);
  await assert.rejects(() => ws.saveSet(logId, a.id, 1, { reps: '9.5' }), { code: 'VALIDATION' });
  await assert.rejects(() => ws.saveSet(logId, a.id, 1, { reps: 300 }), { code: 'VALIDATION' });
  await assert.rejects(() => ws.saveSet(logId, a.id, 1, { intensity: '21' }), { code: 'VALIDATION' });   // RIR: hasta 20
  await assert.rejects(() => ws.saveSet(logId, b.id, 1, { reps: 10, intensity: '11' }), { code: 'VALIDATION' }); // RPE: hasta 10
  await assert.rejects(() => ws.saveSet(logId, a.id, 1, { intensity: '2.3' }), { code: 'VALIDATION' });
  await assert.rejects(() => ws.saveSet(logId, 'no-existe', 1, { reps: 5 }), { code: 'NOT_FOUND' });
  assert.equal((await ws.detail(logId)).setLogs.find((s) => s.prescribedExerciseId === a.id).reps, 10);  // un error no altera lo guardado
  await ws.saveSet(logId, b.id, 1, {}); assert.equal((await ws.detail(logId)).setLogs.length, 1);        // vaciar elimina
  await ws.saveSet(logId, a.id, 5, { reps: 6, loadKg: 70 });                                             // serie extra no planificada
  assert.equal((await ws.detail(logId)).setLogs.find((s) => s.setIndex === 5).plannedSnapshot, null);
  assert.deepEqual(checkReferences(await repo.exportAll()), []);
});

test('planificado frente a realizado', async () => {
  const { ed, ws } = await setup(); const { id, sessionId, a, b } = await torso(ed);
  const { id: logId } = await ws.start({ programId: id, weekNumber: 1, sessionId });
  await ws.saveSet(logId, a.id, 1, { reps: 10, loadKg: 80, intensity: 2 });
  await ws.saveSet(logId, a.id, 2, { reps: 7, loadKg: 80, intensity: 1 });
  await ws.saveSet(logId, a.id, 4, { reps: 6, loadKg: 70 });
  await ws.saveSet(logId, b.id, 1, { reps: 12, intensity: 9 });
  const { comparison: c } = await ws.detail(logId);
  const press = c.exercises[0];
  assert.deepEqual([press.plannedSets, press.doneSets, press.extraSets, press.inRange, press.belowRange, press.harder, press.onTarget], [3, 2, 1, 1, 2, 1, 1]); // las series extra también se comparan con el rango de repeticiones
  assert.equal(press.tonnage, 10 * 80 + 7 * 80 + 6 * 70);
  assert.equal(c.exercises[1].harder, 1);                                                                // RPE 9 frente a 8
  assert.deepEqual([c.plannedSets, c.doneSets, c.extraSets, c.compliance], [6, 3, 1, 50]);
});

test('editar o borrar la programación después de empezar no cambia el entreno ni sus series', async () => {
  const { repo, ed, ws } = await setup(); const { id, sessionId, a, b } = await torso(ed);
  const { id: logId } = await ws.start({ programId: id, weekNumber: 1, sessionId });
  await ws.saveSet(logId, a.id, 1, { reps: 9, loadKg: 80, intensity: 2 });
  const before = await ws.detail(logId);
  await ed.updateExercise(a.id, { repMin: 3, repMax: 5, targetRpe: '0-1' });
  await ed.setExerciseScale(a.id, 'RPE');                                                                // cambia la escala del ejercicio en el programa
  await ed.removeExercise(b.id); await ed.deleteSession(sessionId);
  const after = await ws.detail(logId);
  assert.deepEqual(after.log.plannedSnapshot, before.log.plannedSnapshot);
  assert.deepEqual(after.setLogs, before.setLogs); assert.equal(after.setLogs[0].intensityScale, 'RIR');   // la serie conserva su escala
  assert.equal(after.log.plannedSnapshot.exercises[0].intensityScale, 'RIR');
  await ws.saveSet(logId, a.id, 2, { reps: 8, loadKg: 80, intensity: 3 });                               // se puede seguir registrando con la foto
  assert.equal((await ws.detail(logId)).setLogs.find((s) => s.setIndex === 2).intensityScale, 'RIR');
  assert.deepEqual(checkReferences(await repo.exportAll()), []);
});

test('revisión del programa: tras registrar un entreno, el siguiente cambio abre una revisión nueva', async () => {
  const { ed, ws } = await setup(); const { id, sessionId } = await torso(ed);
  const n = (await ed.history(id)).length;
  await ws.start({ programId: id, weekNumber: 1, sessionId });
  await ed.renameSession(sessionId, 'Torso pesado');
  assert.equal((await ed.history(id)).length, n + 1);
});

test('notas, incidencias, fecha, estados y reabrir', async () => {
  const { ed, ws } = await setup(); const { id, sessionId, a } = await torso(ed);
  const { id: logId } = await ws.start({ programId: id, weekNumber: 1, sessionId });
  await ws.setExerciseNote(logId, a.id, ' Pausa de 1 s '); await ws.setIncident(logId, a.id, 'Molestia en el hombro'); await ws.setNotes(logId, 'Buen día');
  let { log } = await ws.detail(logId);
  assert.deepEqual([log.exerciseNotes[a.id], log.incidents[a.id], log.notes], ['Pausa de 1 s', 'Molestia en el hombro', 'Buen día']);
  await ws.setIncident(logId, a.id, '  '); assert.equal((await ws.detail(logId)).log.incidents[a.id], undefined);
  await ws.setDate(logId, '2026-01-06'); assert.equal((await ws.detail(logId)).log.date, '2026-01-06');
  await assert.rejects(() => ws.setDate(logId, '2999-01-01'), { code: 'VALIDATION' });
  await assert.rejects(() => ws.finish(logId, 'hecho'), { code: 'VALIDATION' });
  const done = await ws.finish(logId, 'partial'); assert.equal(done.log.status, 'partial'); assert.ok(done.log.finishedAt);
  await ws.reopen(logId); assert.equal((await ws.detail(logId)).log.status, 'in_progress');
});

test('omitir y volver a empezar; eliminar conserva los datos (borrado lógico)', async () => {
  const { repo, ed, ws } = await setup(); const { id, sessionId, a } = await torso(ed);
  const { id: logId } = await ws.start({ programId: id, weekNumber: 1, sessionId });
  await ws.finish(logId, 'skipped');
  assert.equal((await ws.start({ programId: id, weekNumber: 1, sessionId })).id, logId);                  // reutiliza el omitido
  await ws.saveSet(logId, a.id, 1, { reps: 9 });
  await ws.remove(logId);
  assert.equal((await ws.history()).length, 0);
  assert.ok(await repo.get('workoutLogs', logId, { includeDeleted: true }));
  assert.equal((await repo.list('setLogs', { includeDeleted: true })).length, 1);
  await assert.rejects(() => ws.detail(logId), { code: 'NOT_FOUND' });
});

test('sesiones de la semana, siguiente entreno e historial con datos importados', async () => {
  const { repo, user, ed, ws } = await setup();
  await runLegacyImport(repo, JSON.stringify(legacySample), user.id);
  const p = (await repo.list('programs'))[0];
  const w = await ws.sessionsForWeek(p.id, 1);
  assert.deepEqual(w.sessions.map((s) => s.state), ['partial', 'pending']);                              // Torso ya registrado; Pierna sin registrar
  const h = await ws.history(); assert.equal(h.length, 2); assert.equal(h[0].log.dateEstimated, true);
  assert.equal(h.find((x) => x.log.plannedSnapshot.weekNumber === 1).comparison.doneSets, 3);
  const next = await ws.next(new Date('2026-09-08T10:00:00'));
  assert.equal(next.session.name, 'Pierna'); assert.equal(next.weekNumber, 1);
  // las series importadas se pueden corregir
  const log = h.find((x) => x.log.plannedSnapshot.weekNumber === 1).log; const pe = log.plannedSnapshot.exercises[0];
  await ws.saveSet(log.id, pe.prescribedExerciseId, 1, { reps: 11, loadKg: 80, intensity: 7 });
  assert.equal((await ws.detail(log.id)).setLogs.find((s) => s.setIndex === 1).reps, 11);
  void ed;
});

test('la última vez de un ejercicio sale del entreno anterior y respeta ejercicios fusionados', async () => {
  const { repo, ed, ws, lib } = await setup(); const { id, sessionId, a } = await torso(ed);
  const w2s = week(await ed.loadTree(id), 2).sessions[0];
  await ed.addExercise(w2s.id, { exerciseId: a.exerciseId });                                             // semana 2, mismo ejercicio
  const first = (await ws.start({ programId: id, weekNumber: 1, sessionId, date: '2026-01-05' })).id;
  await ws.saveSet(first, a.id, 1, { reps: 9, loadKg: 80, intensity: 2 }); await ws.finish(first, 'completed');
  const pe2 = week(await ed.loadTree(id), 2).sessions[0].exercises[0];
  const second = (await ws.start({ programId: id, weekNumber: 2, sessionId: w2s.id, date: '2026-01-12' })).id;
  const last = await ws.lastTime(second);
  assert.deepEqual(last[pe2.id], { date: '2026-01-05', estimated: false, sets: [{ reps: 9, loadKg: 80, intensity: 2, scale: 'RIR' }] });
  assert.deepEqual(await ws.lastTime(first), {});                                                         // la primera vez no tiene referencia
  void repo; void lib;
});
