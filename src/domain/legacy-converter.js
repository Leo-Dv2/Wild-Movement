// Convierte una copia de "Entrenamiento (2).html" (clave trn1) al modelo nuevo. Función pura: no toca la base.
// Reglas de conversión:
//  - Cada semana del HTML antiguo pasa a tener sus propias sesiones y ejercicios prescritos (independencia real).
//  - Lo prescrito (series, RPE objetivo, rango de reps) va a prescribedExercises/prescribedSets.
//  - Lo realizado (reps, RIR/RPE, kg) va a workoutLogs/setLogs, con una foto (snapshot) de lo planificado.
//  - Las fechas de los registros son estimadas (inicio del programa + semanas), porque el HTML no guardaba el día.
import { newId, nowIso } from '../shared/ids.js';
import { exerciseKey, parseRepRange, toNumber } from './exercise.js';
import { muscleIdFromLabel } from './muscles.js';
import { weekStartDate } from './schedule.js';

export function normalizeLegacy(raw) {
  let r = raw;
  if (typeof raw === 'string') { try { r = JSON.parse(raw); } catch { return null; } }
  if (r && Array.isArray(r.plans)) return r;
  if (r && Array.isArray(r.ss)) return { cur: 0, plans: [{ name: 'Planificación 1', ...r }] };
  return null;
}

const hasValue = (v) => v != null && String(v).trim() !== '';

export function convertLegacy(raw, { userId, existingExercises = new Map(), source = null, now = nowIso(), idGen = newId } = {}) {
  const legacy = normalizeLegacy(raw);
  if (!legacy) return null;

  const out = {
    exercises: [], programs: [], blocks: [], weeks: [], sessions: [], prescribedExercises: [], prescribedSets: [],
    assignments: [], programRevisions: [], workoutLogs: [], setLogs: [],
  };
  const warnings = [];
  const exByKey = new Map(existingExercises);
  const created = { exercises: 0, reused: 0 };
  const base = () => ({ ownerId: userId, createdAt: now, updatedAt: now, deletedAt: null });

  const exerciseFor = (name, muscleLabel) => {
    const key = exerciseKey(name);
    const muscle = muscleIdFromLabel(muscleLabel);
    if (exByKey.has(key)) {
      created.reused++;
      return exByKey.get(key);
    }
    const ex = {
      ...base(), id: idGen(), name: name.trim(), nameKey: key, primaryMuscle: muscle, secondaryMuscles: [],
      isCustom: true,
    };
    out.exercises.push(ex);
    exByKey.set(key, ex.id);
    created.exercises++;
    return ex.id;
  };

  legacy.plans.forEach((p, pi) => {
    const scale = p.sc === 'RIR' ? 'RIR' : 'RPE';
    const nw = Math.max(1, Number(p.nw) || 8);
    const start = p.start || null;
    const program = {
      ...base(), id: idGen(), name: p.name || `Planificación ${pi + 1}`, status: pi === (legacy.cur || 0) ? 'active' : 'archived',
      isTemplate: false, startDate: start, durationWeeks: nw, intensityScale: scale, coachId: userId,
      importSource: source,
    };
    out.programs.push(program);
    const block = { ...base(), id: idGen(), programId: program.id, name: 'Bloque 1', order: 0, startWeek: 1, endWeek: nw };
    out.blocks.push(block);
    const assignment = { ...base(), id: idGen(), programId: program.id, athleteId: userId, coachId: userId, status: 'active', startDate: start };
    out.assignments.push(assignment);
    out.programRevisions.push({
      ...base(), id: idGen(), programId: program.id, revision: 1, authorId: userId,
      summary: 'Importado desde Entrenamiento (2).html', changes: [],
    });

    for (let w = 1; w <= nw; w++) {
      const week = { ...base(), id: idGen(), programId: program.id, blockId: block.id, number: w };
      out.weeks.push(week);

      (p.ss || []).forEach((s, si) => {
        const session = { ...base(), id: idGen(), programId: program.id, weekId: week.id, name: s.n || `Sesión ${si + 1}`, order: si };
        out.sessions.push(session);
        const snapshot = { programName: program.name, weekNumber: w, sessionName: session.name, scale, exercises: [] };
        const sets = [];
        let weekNote = false;
        const exerciseNotes = {};

        (s.e || []).filter((e) => e && String(e.n || '').trim()).forEach((e, ei) => {
          const d = (e.w && e.w[w]) || {};
          const rows = Array.isArray(d.k) ? d.k : [];
          const logged = rows.map((t, idx) => ({ t, idx })).filter(({ t }) => (t || []).some(hasValue));
          const planned = Math.min(12, Math.max(0, Math.floor(toNumber(d.s) ?? logged.length)));
          const [repMin, repMax] = parseRepRange(e.r);
          const targetRpe = hasValue(d.o) ? String(d.o).trim() : null;
          const exerciseId = exerciseFor(e.n, e.m);
          const pe = {
            ...base(), id: idGen(), programId: program.id, sessionId: session.id, exerciseId, order: ei,
            repMin, repMax, targetRpe, notes: null,
          };
          out.prescribedExercises.push(pe);
          const snapSets = [];
          for (let k = 1; k <= planned; k++) {
            const ps = { ...base(), id: idGen(), programId: program.id, prescribedExerciseId: pe.id, order: k, repMin, repMax, targetRpe, targetLoadKg: null };
            out.prescribedSets.push(ps);
            snapSets.push({ index: k, repMin, repMax, targetRpe, targetLoadKg: null });
          }
          snapshot.exercises.push({ prescribedExerciseId: pe.id, exerciseId, exerciseName: e.n.trim(), repMin, repMax, targetRpe, sets: snapSets });
          if (hasValue(d.t)) { exerciseNotes[pe.id] = String(d.t); weekNote = true; }
          for (const { t, idx } of logged) {
            sets.push({ pe, exerciseId, idx, t, plannedSet: snapSets[idx] ?? null });
          }
        });

        if (sets.length || weekNote) {
          const plannedTotal = snapshot.exercises.reduce((a, x) => a + x.sets.length, 0);
          const log = {
            ...base(), id: idGen(), assignmentId: assignment.id, programId: program.id, weekId: week.id, sessionId: session.id,
            athleteId: userId, date: start ? weekStartDate(start, w) : now.slice(0, 10), dateEstimated: true, revision: 1,
            plannedSnapshot: snapshot, status: sets.length >= plannedTotal && sets.length > 0 ? 'completed' : 'partial',
            exerciseNotes,
          };
          out.workoutLogs.push(log);
          for (const x of sets) {
            out.setLogs.push({
              ...base(), id: idGen(), workoutLogId: log.id, exerciseId: x.exerciseId, prescribedExerciseId: x.pe.id,
              setIndex: x.idx + 1, reps: toNumber(x.t[0]), intensity: toNumber(x.t[1]), intensityScale: scale,
              loadKg: toNumber(x.t[2]), plannedSnapshot: x.plannedSet,
            });
          }
        }
      });
    }
  });

  if (out.exercises.some((e) => !e.primaryMuscle)) warnings.push('Algunos ejercicios no tenían músculo asignado.');
  const summary = {
    programas: out.programs.length, semanas: out.weeks.length, sesiones: out.sessions.length,
    ejerciciosNuevos: created.exercises, ejerciciosPrescritos: out.prescribedExercises.length,
    entrenamientosRegistrados: out.workoutLogs.length, seriesRegistradas: out.setLogs.length,
  };
  return { records: out, summary, warnings };
}
