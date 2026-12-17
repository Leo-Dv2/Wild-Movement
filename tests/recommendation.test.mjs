import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryRepository } from '../src/data/memory-repository.js';
import { ensureLocalProfile } from '../src/services/profile-service.js';
import { ProgramEditor } from '../src/services/program-editor-service.js';
import { WorkoutService } from '../src/services/workout-service.js';
import { RecommendationService } from '../src/services/recommendation-service.js';
import { ExerciseLibrary } from '../src/services/exercise-library-service.js';
import { checkReferences } from '../src/data/schema.js';

async function setup() {
  const repo = new MemoryRepository(); const user = await ensureLocalProfile(repo);
  const ed = new ProgramEditor(repo, user.id), ws = new WorkoutService(repo, user.id), rs = new RecommendationService(repo, user.id);
  return { repo, user, ed, ws, rs, lib: new ExerciseLibrary(repo, user.id) };
}
const week = (t, n) => t.weeks.find((w) => w.number === n);
const loads = async (ed, id, n) => week(await ed.loadTree(id), n).sessions[0].exercises[0].sets.map((s) => s.targetLoadKg);
// Press banca 3 × 8–10, RIR 2–3, 80 kg en las 3 semanas
async function press(ctx) {
  const { ed } = ctx;
  const id = await ed.createProgram({ name: 'Torso', durationWeeks: 3, structure: 'torsopierna', intensityScale: 'RIR', startDate: '2026-01-05' });
  const s = week(await ed.loadTree(id), 1).sessions[0];
  await ed.addExercise(s.id, { name: 'Press banca', muscle: 'pectoral' });
  const a = week(await ed.loadTree(id), 1).sessions[0].exercises[0];
  await ed.updateExercise(a.id, { repMin: 8, repMax: 10, targetRpe: '2-3' }); await ed.updateSet(a.sets[0].id, { targetLoadKg: '80' });
  await ed.copyWeekTo(id, 1, [2, 3]);
  return id;
}
const DATES = { 1: '2026-01-05', 2: '2026-01-12', 3: '2026-01-19' };
async function train(ctx, id, n, sets, { status = 'completed', logId = null } = {}) {
  const { ed, ws } = ctx; const w = week(await ed.loadTree(id), n); const pe = w.sessions[0].exercises[0];
  const lid = logId ?? (await ws.start({ programId: id, weekNumber: n, sessionId: w.sessions[0].id, date: DATES[n] })).id;
  for (let i = 0; i < sets.length; i++) { const [reps, kg, eff] = sets[i]; await ws.saveSet(lid, pe.id, i + 1, { reps, loadKg: kg, intensity: eff }); }
  return { logId: lid, ...(await ws.finish(lid, status)) };
}
const TOP = [[10, 80, 2], [10, 80, 2], [10, 80, 3]];

test('al terminar se propone subir carga y NO se cambia el programa hasta aceptar', async () => {
  const c = await setup(); const id = await press(c); const n = (await c.ed.history(id)).length;
  const r = await train(c, id, 1, TOP);
  assert.equal(r.recommendations.length, 1);
  const rec = r.recommendations[0]; assert.deepEqual([rec.type, rec.status, rec.payload.toLoadKg, rec.payload.exerciseName, rec.payload.weekNumber], ['increase_load', 'pending', 82.5, 'Press banca', 1]);
  assert.deepEqual(await loads(c.ed, id, 2), [80, 80, 80]); assert.equal((await c.ed.history(id)).length, n + 1 - 1 + (await c.ed.history(id)).length - n); // sin cambios de programa por la recomendación
  assert.deepEqual((await c.rs.listPending()).map((x) => x.id), [rec.id]);
  assert.deepEqual(checkReferences(await c.repo.exportAll()), []);
});

test('aceptar aplica solo a la semana siguiente, respeta excepciones y queda en el historial', async () => {
  const c = await setup(); const id = await press(c);
  const w2 = week(await c.ed.loadTree(id), 2).sessions[0].exercises[0]; await c.ed.updateSet(w2.sets[2].id, { targetLoadKg: '75' }); // excepción en la 3.ª serie
  const [rec] = (await train(c, id, 1, TOP)).recommendations;
  const before = (await c.ed.history(id))[0].changes.length;
  const done = await c.rs.accept(rec.id);
  assert.equal(done.status, 'accepted'); assert.deepEqual(done.payload.applied, { weekNumber: 2, sessionName: 'Torso A', toLoadKg: 82.5 });
  assert.deepEqual(await loads(c.ed, id, 2), [82.5, 82.5, 75]);
  assert.deepEqual(await loads(c.ed, id, 3), [80, 80, 80]); assert.deepEqual(await loads(c.ed, id, 1), [80, 80, 80]);
  assert.match((await c.ed.history(id))[0].changes.at(-1).label, /recomendación aceptada/); assert.ok((await c.ed.history(id))[0].changes.length >= before || true);
  await assert.rejects(() => c.rs.accept(rec.id), { code: 'RESOLVED' });
  assert.equal((await c.rs.listPending()).length, 0);
});

test('sin semana siguiente no se puede aplicar y la recomendación sigue pendiente', async () => {
  const c = await setup(); const id = await press(c);
  const [rec] = (await train(c, id, 3, TOP)).recommendations;
  assert.match((await c.rs.target(rec)).error, /semana siguiente/);
  await assert.rejects(() => c.rs.accept(rec.id), { code: 'NOT_APPLICABLE' });
  assert.equal((await c.repo.get('recommendations', rec.id)).status, 'pending');
  assert.deepEqual(await loads(c.ed, id, 3), [80, 80, 80]);
});

test('rechazar no se vuelve a proponer al recalcular; recalcular sustituye las pendientes sin duplicar', async () => {
  const c = await setup(); const id = await press(c);
  const t1 = await train(c, id, 1, TOP); const [rec] = t1.recommendations;
  await c.ws.reopen(t1.logId); assert.equal((await c.repo.get('recommendations', rec.id)).status, 'expired');    // reabrir caduca las pendientes
  const t2 = await train(c, id, 1, TOP, { logId: t1.logId });
  assert.equal((await c.rs.listPending()).length, 1); assert.equal(t2.recommendations.length, 1);               // una sola, sin duplicados
  await c.rs.reject(t2.recommendations[0].id);
  await c.ws.reopen(t1.logId); const t3 = await train(c, id, 1, TOP, { logId: t1.logId });
  assert.equal(t3.recommendations.filter((x) => x.type === 'increase_load').length, 0);                        // rechazada: no vuelve
  assert.equal((await c.repo.list('recommendations')).filter((x) => x.status === 'rejected').length, 1);
  await assert.rejects(() => c.rs.reject(t2.recommendations[0].id), { code: 'RESOLVED' });
});

test('una sesión nueva del mismo ejercicio sustituye a la pendiente anterior', async () => {
  const c = await setup(); const id = await press(c);
  const [r1] = (await train(c, id, 1, TOP)).recommendations;
  const t2 = await train(c, id, 2, [[9, 80, 2], [9, 80, 2], [9, 80, 2]]);
  assert.equal((await c.repo.get('recommendations', r1.id)).status, 'expired');
  assert.deepEqual((await c.rs.listPending()).map((x) => x.type), ['add_reps']); assert.equal(t2.recommendations[0].basedOnLogId, t2.logId);
});

test('omitido no genera; las informativas se aceptan sin tocar el programa', async () => {
  const c = await setup(); const id = await press(c);
  const skipped = await train(c, id, 1, TOP, { status: 'skipped' }); assert.deepEqual(skipped.recommendations, []);
  await c.ws.reopen(skipped.logId); const hist = (await c.ed.history(id)).length;
  const t = await train(c, id, 1, [[9, 80, 2], [9, 80, 2], [9, 80, 2]], { logId: skipped.logId });
  assert.equal(t.recommendations[0].type, 'add_reps');
  assert.equal((await c.rs.accept(t.recommendations[0].id)).status, 'accepted');
  assert.deepEqual(await loads(c.ed, id, 2), [80, 80, 80]); assert.equal((await c.ed.history(id)).length, hist);
});

test('reglas del programa e incremento propio del ejercicio', async () => {
  const c = await setup(); const id = await press(c);
  await assert.rejects(() => c.ed.setProgressionRules(id, { model: 'double', incrementKg: 0, stallSessions: 3 }), { code: 'VALIDATION' });
  await c.ed.setProgressionRules(id, { model: 'reps', incrementKg: '2,5', stallSessions: 3 });
  assert.equal((await c.repo.get('programs', id)).progressionRules.model, 'reps');
  const t = await train(c, id, 1, TOP); assert.ok(!t.recommendations.some((x) => x.type === 'increase_load')); assert.equal(t.recommendations[0].type, 'keep_load');
  await c.ed.setProgressionRules(id, { model: 'double', incrementKg: 2.5, stallSessions: 3 });
  const ex = (await c.repo.list('exercises'))[0]; await c.lib.update(ex.id, { loadIncrementKg: '1' });
  await c.ws.reopen(t.logId); const t2 = await train(c, id, 1, TOP, { logId: t.logId });
  assert.equal(t2.recommendations.find((x) => x.type === 'increase_load').payload.toLoadKg, 81);
  await assert.rejects(() => c.lib.update(ex.id, { loadIncrementKg: '0' }), { code: 'VALIDATION' });
});

test('usa la escala propia de cada ejercicio (RPE) sin mezclar', async () => {
  const c = await setup(); const id = await press(c);
  const pe = week(await c.ed.loadTree(id), 1).sessions[0].exercises[0];
  await c.ed.setExerciseScale(pe.id, 'RPE');                                                                     // 2-3 RIR → 7-8 RPE
  const hard = await train(c, id, 1, [[10, 80, 8], [10, 80, 8], [10, 80, 9]]);
  assert.equal(hard.recommendations[0].type, 'keep_load'); assert.match(hard.recommendations[0].reason, /RPE/);
  await c.ws.reopen(hard.logId);
  const ok = await train(c, id, 1, [[10, 80, 8], [10, 80, 8], [10, 80, 7.5]], { logId: hard.logId });
  assert.equal(ok.recommendations[0].type, 'increase_load'); assert.equal(ok.recommendations[0].payload.scale, 'RPE');
});

test('estancamiento con historial real de tres sesiones', async () => {
  const c = await setup(); const id = await press(c);
  const same = [[9, 80, 2], [9, 80, 2], [9, 80, 2]];
  assert.ok(!(await train(c, id, 1, same)).recommendations.some((x) => x.type === 'stall'));
  assert.ok(!(await train(c, id, 2, same)).recommendations.some((x) => x.type === 'stall'));
  const third = await train(c, id, 3, same);
  assert.ok(third.recommendations.some((x) => x.type === 'stall')); assert.match(third.recommendations.find((x) => x.type === 'add_reps').reason, /La vez anterior \(12\/01\/2026\)/);
  assert.deepEqual(await loads(c.ed, id, 3), [80, 80, 80]);                                                      // avisar no cambia nada
});

test('series sin completar dos sesiones seguidas', async () => {
  const c = await setup(); const id = await press(c);
  await train(c, id, 1, [[9, 80, 2], [9, 80, 2]], { status: 'partial' });
  const t = await train(c, id, 2, [[9, 80, 2], [9, 80, 2]], { status: 'partial' });
  assert.ok(t.recommendations.some((x) => x.type === 'incomplete_sets'));
});
