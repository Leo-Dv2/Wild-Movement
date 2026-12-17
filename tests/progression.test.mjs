import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareExercise } from '../src/domain/workout.js';
import { evaluateExercise, performanceOf, detectStall, improved, resolveRules, validateRules, roundLoad, DEFAULT_RULES } from '../src/domain/progression.js';

// Press banca 3 × 8–10, RIR 2–3, 80 kg
const snapEx = (o = {}) => ({ prescribedExerciseId: 'pe', exerciseId: 'ex', exerciseName: 'Press banca', repMin: 8, repMax: 10, targetRpe: '2-3', intensityScale: 'RIR',
  sets: [1, 2, 3].map((i) => ({ index: i, repMin: 8, repMax: 10, targetRpe: '2-3', targetLoadKg: 80 })), ...o });
const snap = { scale: 'RIR' };
const logs = (arr, scale = 'RIR') => arr.map(([reps, kg, eff], i) => ({ prescribedExerciseId: 'pe', setIndex: i + 1, reps, loadKg: kg, intensity: eff, intensityScale: scale }));
const evalWith = (sets, { rules = DEFAULT_RULES, history = [], ex = snapEx(), scale = 'RIR' } = {}) =>
  evaluateExercise({ snapEx: ex, comparison: compareExercise(ex, snap, logs(sets, scale)), rules, history });
const types = (r) => r.map((x) => x.type);

test('doble progresión: todo en el máximo con esfuerzo correcto → sube la carga', () => {
  const [r] = evalWith([[10, 80, 2], [10, 80, 2], [10, 80, 3]]);
  assert.equal(r.type, 'increase_load'); assert.equal(r.payload.toLoadKg, 82.5); assert.equal(r.title, 'Sube a 82,5 kg');
  assert.match(r.reason, /80 kg × 10, 10, 10 \(RIR 2, 2, 3\)/);
});
test('doble progresión: dentro del rango pero no arriba → mantener e intentar una repetición más', () => {
  const r = evalWith([[10, 80, 2], [9, 80, 2], [8, 80, 3]]);
  assert.deepEqual(types(r), ['add_reps']); assert.match(r[0].title, /Mantén 80 kg/);
});
test('esfuerzo más duro que el objetivo, o serie por debajo del mínimo → mantener sin subir', () => {
  assert.deepEqual(types(evalWith([[10, 80, 2], [10, 80, 2], [10, 80, 1]])), ['keep_load']);          // RIR 1 < 2: más duro
  const r = evalWith([[10, 80, 2], [10, 80, 2], [7, 80, 2]]); assert.deepEqual(types(r), ['keep_load']); assert.match(r[0].reason, /por debajo del mínimo/);
});
test('RPE funciona al revés que RIR (mayor = más duro) y las escalas no se mezclan', () => {
  const ex = snapEx({ intensityScale: 'RPE', targetRpe: '7-8', sets: [1, 2, 3].map((i) => ({ index: i, repMin: 8, repMax: 10, targetRpe: '7-8', targetLoadKg: 80 })) });
  assert.deepEqual(types(evalWith([[10, 80, 8], [10, 80, 8], [10, 80, 8]], { ex, scale: 'RPE' })), ['increase_load']);
  assert.deepEqual(types(evalWith([[10, 80, 8], [10, 80, 8], [10, 80, 9]], { ex, scale: 'RPE' })), ['keep_load']);     // RPE 9 > 8: más duro
  const mixed = evalWith([[10, 80, 9], [10, 80, 9], [10, 80, 9]], { ex, scale: 'RIR' });                              // registrado en otra escala: no se compara
  assert.equal(mixed[0].type, 'increase_load'); assert.match(mixed[0].reason, /Sin esfuerzo registrado/);
});
test('sin esfuerzo registrado no bloquea la subida, pero lo indica', () => {
  const [r] = evalWith([[10, 80], [10, 80], [10, 80]]);
  assert.equal(r.type, 'increase_load'); assert.match(r.reason, /Sin esfuerzo registrado/);
});
test('series sin completar: no se sube', () => {
  const r = evalWith([[10, 80, 2], [10, 80, 2]]);
  assert.deepEqual(types(r), ['keep_load']); assert.match(r[0].reason, /2 de 3 series/);
  assert.deepEqual(evalWith([]), []);                                                                                  // nada registrado: nada que recomendar
});
test('carga de referencia = la mayor; incremento del ejercicio manda sobre el del programa; redondeo a 0,25', () => {
  const prog = { progressionRules: { model: 'double', incrementKg: 2.5, stallSessions: 3 } };
  assert.equal(resolveRules(prog, { loadIncrementKg: 1 }).incrementKg, 1); assert.equal(resolveRules(prog, {}).incrementKg, 2.5); assert.deepEqual(resolveRules({}, null), DEFAULT_RULES);
  const rules = resolveRules(prog, { loadIncrementKg: 1.1 });
  const [r] = evalWith([[10, 77.5, 2], [10, 80, 2], [10, 80, 2]], { rules });
  assert.equal(r.payload.fromLoadKg, 80); assert.equal(r.payload.toLoadKg, 81); assert.equal(roundLoad(81.1), 81);
});
test('modelo por peso: sube sin exigir el máximo del rango; no sube si hay series bajo el mínimo', () => {
  const rules = { ...DEFAULT_RULES, model: 'weight' };
  assert.deepEqual(types(evalWith([[8, 80, 2], [8, 80, 2], [9, 80, 2]], { rules })), ['increase_load']);
  assert.deepEqual(types(evalWith([[8, 80, 2], [7, 80, 2], [9, 80, 2]], { rules })), ['keep_load']);
});
test('modelo por repeticiones: nunca propone cambiar la carga', () => {
  const rules = { ...DEFAULT_RULES, model: 'reps' };
  const top = evalWith([[10, 80, 2], [10, 80, 2], [10, 80, 2]], { rules }); assert.deepEqual(types(top), ['keep_load']); assert.match(top[0].reason, /decide tú/);
  assert.deepEqual(types(evalWith([[9, 80, 2], [9, 80, 2], [9, 80, 2]], { rules })), ['add_reps']);
});
test('ejercicio sin carga (peso corporal): trabaja solo con repeticiones', () => {
  const [r] = evalWith([[10, null, 2], [10, null, 2], [10, null, 2]]);
  assert.equal(r.type, 'add_reps'); assert.match(r.reason, /no puedo proponer subir peso/);
});
const hist = (arr) => arr.map(([date, topLoad, repsAtTop, done = 3]) => ({ date, topLoad, repsAtTop, doneSets: done, plannedSets: 3, text: `${topLoad} kg × ${repsAtTop}` }));
test('estancamiento: ninguna mejora en las últimas N sesiones', () => {
  const cur = { topLoad: 80, repsAtTop: 27 };
  assert.equal(improved({ topLoad: 80, repsAtTop: 27 }, { topLoad: 82.5, repsAtTop: 20 }), true);          // más carga siempre mejora
  assert.equal(improved({ topLoad: 80, repsAtTop: 27 }, { topLoad: 80, repsAtTop: 28 }), true);
  assert.equal(improved({ topLoad: 80, repsAtTop: 27 }, { topLoad: 77.5, repsAtTop: 30 }), false);
  assert.equal(detectStall(cur, hist([['2026-01-12', 80, 27], ['2026-01-05', 80, 27]]), 3), true);
  assert.equal(detectStall(cur, hist([['2026-01-12', 80, 26], ['2026-01-05', 80, 27]]), 3), true);          // 27 → 26 → 27: empeorar y recuperar no es mejorar
  assert.equal(detectStall(cur, hist([['2026-01-12', 80, 27], ['2026-01-05', 77.5, 27]]), 3), false);       // hubo mejora dentro de la ventana
  assert.equal(detectStall(cur, hist([['2026-01-12', 80, 27]]), 3), false);                                  // faltan sesiones para opinar
  const out = evalWith([[9, 80, 2], [9, 80, 2], [9, 80, 2]], { history: hist([['2026-01-12', 80, 27], ['2026-01-05', 80, 27]]) });
  assert.deepEqual(types(out), ['add_reps', 'stall']);
});
test('series sin completar dos sesiones seguidas', () => {
  const out = evalWith([[9, 80, 2], [9, 80, 2]], { history: hist([['2026-01-05', 80, 18, 2]]) });
  assert.ok(types(out).includes('incomplete_sets'));
  assert.ok(!types(evalWith([[9, 80, 2], [9, 80, 2]], { history: hist([['2026-01-05', 80, 27, 3]]) })).includes('incomplete_sets'));
});
test('validar reglas', () => {
  assert.equal(validateRules({ model: 'double', incrementKg: '2,5', stallSessions: 3 }), null);
  for (const bad of [{ model: 'x', incrementKg: 2, stallSessions: 3 }, { model: 'double', incrementKg: 0, stallSessions: 3 }, { model: 'double', incrementKg: 99, stallSessions: 3 }, { model: 'double', incrementKg: 2, stallSessions: 1 }, { model: 'double', incrementKg: 2, stallSessions: 2.5 }]) assert.ok(validateRules(bad));
  assert.deepEqual(performanceOf(compareExercise(snapEx(), snap, logs([[10, 80, 2], [9, 77.5, 2], [8, 80, 2]]))), { topLoad: 80, repsAtTop: 18, doneSets: 3, plannedSets: 3 });
});
