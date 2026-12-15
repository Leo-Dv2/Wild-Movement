// Lógica pura de programación: construir el árbol de un programa, clonar contenido y calcular volumen.
// No toca la base de datos: recibe y devuelve registros.
import { MUSCLES } from './muscles.js';
import { newId } from '../shared/ids.js';

export const MAX_WEEKS = 52;

export const STRUCTURES = {
  fullbody: { label: 'Full Body', sessions: ['Full Body A', 'Full Body B', 'Full Body C'] },
  torsopierna: { label: 'Torso-Pierna', sessions: ['Torso A', 'Pierna A', 'Torso B', 'Pierna B'] },
  ppl: { label: 'Push-Pull-Legs', sessions: ['Push A', 'Pull A', 'Legs A', 'Push B', 'Pull B', 'Legs B'] },
  epp: { label: 'Empuje-Tirón-Pierna', sessions: ['Empuje A', 'Tirón A', 'Pierna A', 'Empuje B', 'Tirón B', 'Pierna B'] },
  custom: { label: 'Personalizada', sessions: [] },
};

export const byOrder = (a, b) => a.order - b.order;
const group = (rows, key) => {
  const m = new Map();
  for (const r of rows) { if (!m.has(r[key])) m.set(r[key], []); m.get(r[key]).push(r); }
  return m;
};

/** Árbol: programa → bloques, semanas → sesiones → ejercicios prescritos → series. Solo registros vivos. */
export function buildTree({ program, blocks, weeks, sessions, prescribedExercises, prescribedSets, exercises }) {
  const exById = new Map(exercises.map((e) => [e.id, e]));
  const setsByPe = group(prescribedSets, 'prescribedExerciseId');
  const pesBySession = group(prescribedExercises, 'sessionId');
  const sessByWeek = group(sessions, 'weekId');
  const weekNodes = weeks.slice().sort((a, b) => a.number - b.number).map((w) => ({
    ...w,
    sessions: (sessByWeek.get(w.id) ?? []).slice().sort(byOrder).map((s) => ({
      ...s,
      exercises: (pesBySession.get(s.id) ?? []).slice().sort(byOrder).map((pe) => ({
        ...pe, exercise: exById.get(pe.exerciseId) ?? null, sets: (setsByPe.get(pe.id) ?? []).slice().sort(byOrder),
      })),
    })),
  }));
  return { program, blocks: blocks.slice().sort(byOrder), weeks: weekNodes };
}

/** Copia sesiones (con sus ejercicios y series) hacia otra semana, con identificadores nuevos. */
export function cloneSessions(sessionNodes, { programId, weekId, userId, now, idGen = newId }) {
  const base = () => ({ ownerId: userId, createdAt: now, updatedAt: now, deletedAt: null });
  const out = { sessions: [], prescribedExercises: [], prescribedSets: [] };
  for (const s of sessionNodes) {
    const ns = { ...base(), id: idGen(), programId, weekId, name: s.name, order: s.order, intensityScale: s.intensityScale ?? null };
    out.sessions.push(ns);
    for (const pe of s.exercises) {
      const npe = {
        ...base(), id: idGen(), programId, sessionId: ns.id, exerciseId: pe.exerciseId, order: pe.order,
        repMin: pe.repMin ?? null, repMax: pe.repMax ?? null, targetRpe: pe.targetRpe ?? null, notes: pe.notes ?? null,
        intensityScale: pe.intensityScale ?? null,
      };
      out.prescribedExercises.push(npe);
      for (const st of pe.sets) {
        out.prescribedSets.push({
          ...base(), id: idGen(), programId, prescribedExerciseId: npe.id, order: st.order,
          repMin: st.repMin ?? null, repMax: st.repMax ?? null, targetRpe: st.targetRpe ?? null, targetLoadKg: st.targetLoadKg ?? null,
        });
      }
    }
  }
  return out;
}

/** Copia completa de un programa (bloques, semanas, sesiones, ejercicios, series). Nunca copia registros realizados. */
export function cloneProgramTree(tree, { program, userId, now, idGen = newId }) {
  const base = () => ({ ownerId: userId, createdAt: now, updatedAt: now, deletedAt: null });
  const out = { programs: [program], blocks: [], weeks: [], sessions: [], prescribedExercises: [], prescribedSets: [] };
  const blockMap = new Map();
  for (const b of tree.blocks) {
    const nb = { ...base(), id: idGen(), programId: program.id, name: b.name, order: b.order, startWeek: b.startWeek, endWeek: b.endWeek };
    blockMap.set(b.id, nb.id); out.blocks.push(nb);
  }
  for (const w of tree.weeks) {
    const nw = { ...base(), id: idGen(), programId: program.id, blockId: blockMap.get(w.blockId), number: w.number };
    out.weeks.push(nw);
    const c = cloneSessions(w.sessions, { programId: program.id, weekId: nw.id, userId, now, idGen });
    out.sessions.push(...c.sessions); out.prescribedExercises.push(...c.prescribedExercises); out.prescribedSets.push(...c.prescribedSets);
  }
  return out;
}

export const DEFAULT_SECONDARY_WEIGHT = 0.5;
const r2 = (n) => Math.round(n * 100) / 100;

/** Series planificadas por músculo y semana. Las series de músculos secundarios cuentan `secondaryWeight` (0, 0.5 o 1). */
export function plannedVolume(tree, { secondaryWeight = DEFAULT_SECONDARY_WEIGHT } = {}) {
  return tree.weeks.map((w) => {
    const byMuscle = {};
    let total = 0;
    for (const s of w.sessions) for (const e of s.exercises) {
      const n = e.sets.length; total += n;
      const m = e.exercise?.primaryMuscle;
      if (m) byMuscle[m] = r2((byMuscle[m] ?? 0) + n);
      if (secondaryWeight > 0) {
        for (const sm of e.exercise?.secondaryMuscles ?? []) if (sm !== m) byMuscle[sm] = r2((byMuscle[sm] ?? 0) + n * secondaryWeight);
      }
    }
    return { number: w.number, byMuscle, total };
  });
}

/** 'low' | 'ok' | 'high' según el objetivo del músculo. `targets`: {muscleId: [min, max]} (por defecto, los de MUSCLES). */
export function volumeStatus(n, muscleId, targets) {
  const t = targets?.[muscleId] ?? MUSCLES.find((m) => m.id === muscleId)?.target;
  if (!n || !t) return '';
  return n < t[0] ? 'low' : n > t[1] ? 'high' : 'ok';
}

/** Comprueba que los bloques cubran exactamente las semanas, sin huecos. Devuelve texto de error o null. */
export function blocksError(list, durationWeeks) {
  if (!list.length) return 'Debe haber al menos un bloque.';
  if (list.some((b) => !String(b.name ?? '').trim())) return 'Todos los bloques necesitan un nombre.';
  if (list.some((b) => !Number.isInteger(b.weeks) || b.weeks < 1)) return 'Cada bloque debe durar al menos 1 semana.';
  const sum = list.reduce((a, b) => a + b.weeks, 0);
  if (sum !== durationWeeks) return `Los bloques suman ${sum} semanas y el programa tiene ${durationWeeks}.`;
  return null;
}
