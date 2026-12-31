// Registro de entrenos: foto de lo planificado y comparación planificado ↔ realizado. Lógica pura.
// Regla de oro: el esfuerzo (RIR/RPE) solo se compara con objetivos de SU MISMA escala; nunca se convierte ni se mezcla.
import { parseRepRange } from './exercise.js';

/** Escala de un ejercicio dentro de una foto (las fotos antiguas solo tienen la de la sesión). */
export const snapshotScale = (snap, ex) => ex.intensityScale ?? snap.scale ?? 'RPE';

/** Foto de lo prescrito en el momento de empezar el entreno. `session` es un nodo del árbol del programa. */
export function buildSnapshot({ program, week, session, revision }) {
  const sessionScale = session.intensityScale ?? program.intensityScale;
  return {
    programName: program.name, weekNumber: week.number, sessionName: session.name, scale: sessionScale, revision,
    exercises: session.exercises.map((pe) => ({
      prescribedExerciseId: pe.id, exerciseId: pe.exerciseId, exerciseName: pe.exercise?.name ?? 'Ejercicio',
      repMin: pe.repMin ?? null, repMax: pe.repMax ?? null, targetRpe: pe.targetRpe ?? null,
      intensityScale: pe.intensityScale ?? sessionScale, notes: pe.notes ?? null,
      sets: pe.sets.map((s) => ({ index: s.order, repMin: s.repMin ?? null, repMax: s.repMax ?? null, targetRpe: s.targetRpe ?? pe.targetRpe ?? null, targetLoadKg: s.targetLoadKg ?? null })),
    })),
  };
}

/** Compara una serie realizada con la planificada. `log` puede ser null (serie sin registrar). */
export function compareSet(plannedSet, snapEx, scale, log) {
  const done = !!log && log.reps != null;
  const repMin = plannedSet?.repMin ?? snapEx.repMin, repMax = plannedSet?.repMax ?? snapEx.repMax;
  let repStatus = null;
  if (done && repMin != null && repMax != null) repStatus = log.reps < repMin ? 'below' : log.reps > repMax ? 'above' : 'in';
  const target = plannedSet?.targetLoadKg ?? null;
  let loadStatus = null;
  if (log?.loadKg != null && target != null) loadStatus = log.loadKg < target ? 'below' : log.loadKg > target ? 'above' : 'on';
  let effortStatus = null;
  const [a, b] = parseRepRange(plannedSet?.targetRpe ?? snapEx.targetRpe);
  if (log?.failed) effortStatus = 'harder'; // fallo = esfuerzo máximo (RIR 0 / RPE 10), sin necesidad de anotar el valor
  else if (log?.intensity != null && a != null) {
    if (log.intensityScale !== scale) effortStatus = 'mismatch'; // distinta escala: no se compara
    else if (scale === 'RIR') effortStatus = log.intensity < a ? 'harder' : log.intensity > b ? 'easier' : 'on';
    else effortStatus = log.intensity > b ? 'harder' : log.intensity < a ? 'easier' : 'on';
  }
  return { done, repStatus, loadStatus, effortStatus };
}

/** Comparación de un ejercicio: una fila por serie planificada o realizada (las no planificadas son «extra»). */
export function compareExercise(snapEx, snap, setLogs) {
  const scale = snapshotScale(snap, snapEx);
  const logs = setLogs.filter((s) => s.prescribedExerciseId === snapEx.prescribedExerciseId);
  const max = Math.max(snapEx.sets.length ? Math.max(...snapEx.sets.map((s) => s.index)) : 0, ...logs.map((l) => l.setIndex), 0);
  const rows = [];
  for (let i = 1; i <= max; i++) {
    const planned = snapEx.sets.find((s) => s.index === i) ?? null;
    const log = logs.find((l) => l.setIndex === i) ?? null;
    if (!planned && !log) continue;
    rows.push({ index: i, planned, log, extra: !planned, ...compareSet(planned, snapEx, scale, log) });
  }
  const count = (k, v) => rows.filter((r) => r[k] === v).length;
  const tonnage = rows.reduce((a, r) => a + (r.done && r.log.loadKg != null ? r.log.reps * r.log.loadKg : 0), 0);
  return {
    scale, rows, plannedSets: snapEx.sets.length, doneSets: rows.filter((r) => !r.extra && r.done).length, extraSets: rows.filter((r) => r.extra && r.done).length,
    inRange: count('repStatus', 'in'), belowRange: count('repStatus', 'below'), aboveRange: count('repStatus', 'above'),
    failedSets: rows.filter((r) => r.log?.failed).length, harder: count('effortStatus', 'harder'), easier: count('effortStatus', 'easier'), onTarget: count('effortStatus', 'on'),
    loadBelow: count('loadStatus', 'below'), loadAbove: count('loadStatus', 'above'), tonnage,
  };
}

export function compareSession(snap, setLogs) {
  const exercises = snap.exercises.map((e) => ({ ex: e, ...compareExercise(e, snap, setLogs) }));
  const plannedSets = exercises.reduce((a, e) => a + e.plannedSets, 0);
  const doneSets = exercises.reduce((a, e) => a + e.doneSets, 0);
  return { exercises, plannedSets, doneSets, extraSets: exercises.reduce((a, e) => a + e.extraSets, 0),
    compliance: plannedSets ? Math.round((doneSets / plannedSets) * 100) : null };
}
