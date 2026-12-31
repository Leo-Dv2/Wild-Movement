// Modelo de datos v1. Fuente única de verdad: estructura, índices, relaciones y validación.
//
// Tipos de campo: string · number · boolean · array · object · any · id (string no vacío) ·
// iso (fecha/hora ISO) · enum:a,b,c.  Sufijo "?" = opcional (puede faltar o ser null).
// Todas las entidades (salvo `meta`) llevan: id, ownerId, createdAt, updatedAt, deletedAt (null = viva).
// `ownerId` es quien posee el dato; hoy siempre es el usuario local, mañana lo aplicará el backend (RLS).

export const SCHEMA_VERSION = 2; // v2: almacén `recommendations` (migración aditiva: solo crea el almacén)

const SCALES = 'enum:RPE,RIR';

export const STORES = {
  users: { fields: { displayName: 'string', roles: 'array' }, refs: {}, indexes: [] },
  coachProfiles: { fields: { userId: 'id', displayName: 'string?', volumeTargets: 'object?', secondaryWeight: 'number?' }, refs: { userId: 'users' }, indexes: ['userId'] },
  athleteProfiles: { fields: { userId: 'id', displayName: 'string?' }, refs: { userId: 'users' }, indexes: ['userId'] },
  coachAthleteLinks: {
    fields: { coachId: 'id', athleteId: 'id', status: 'enum:pending,active,revoked', self: 'boolean?' },
    refs: { coachId: 'users', athleteId: 'users' }, indexes: ['coachId', 'athleteId'],
  },
  exercises: {
    fields: {
      name: 'string', nameKey: 'string', primaryMuscle: 'string?', secondaryMuscles: 'array?',
      movementPattern: 'string?', equipment: 'string?', type: 'string?', notes: 'string?', videoUrl: 'string?', isCustom: 'boolean',
      archivedAt: 'iso?', mergedIntoId: 'id?', loadIncrementKg: 'number?',
    },
    refs: { mergedIntoId: 'exercises' }, indexes: ['nameKey'],
  },
  programs: {
    fields: {
      name: 'string', status: 'enum:draft,active,archived', isTemplate: 'boolean', startDate: 'string?',
      durationWeeks: 'number', intensityScale: SCALES, coachId: 'id', notes: 'string?', importSource: 'object?', progressionRules: 'object?',
    },
    refs: { coachId: 'users' }, indexes: ['coachId'],
  },
  blocks: {
    fields: { programId: 'id', name: 'string', order: 'number', startWeek: 'number', endWeek: 'number' },
    refs: { programId: 'programs' }, indexes: ['programId'],
  },
  weeks: {
    fields: { programId: 'id', blockId: 'id', number: 'number' },
    refs: { programId: 'programs', blockId: 'blocks' }, indexes: ['programId'],
  },
  sessions: {
    fields: { programId: 'id', weekId: 'id', name: 'string', order: 'number', intensityScale: SCALES + '?' },
    refs: { programId: 'programs', weekId: 'weeks' }, indexes: ['programId', 'weekId'],
  },
  prescribedExercises: {
    fields: {
      programId: 'id', sessionId: 'id', exerciseId: 'id', order: 'number',
      repMin: 'number?', repMax: 'number?', targetRpe: 'string?', notes: 'string?', intensityScale: SCALES + '?',
    },
    refs: { programId: 'programs', sessionId: 'sessions', exerciseId: 'exercises' }, indexes: ['programId', 'sessionId'],
  },
  prescribedSets: {
    fields: {
      programId: 'id', prescribedExerciseId: 'id', order: 'number',
      repMin: 'number?', repMax: 'number?', targetRpe: 'string?', targetLoadKg: 'number?',
    },
    refs: { programId: 'programs', prescribedExerciseId: 'prescribedExercises' }, indexes: ['prescribedExerciseId'],
  },
  assignments: {
    fields: { programId: 'id', athleteId: 'id', coachId: 'id', status: 'enum:active,paused,completed', startDate: 'string?' },
    refs: { programId: 'programs', athleteId: 'users', coachId: 'users' }, indexes: ['athleteId', 'programId'],
  },
  programRevisions: {
    fields: { programId: 'id', revision: 'number', summary: 'string', changes: 'array', authorId: 'id' },
    refs: { programId: 'programs', authorId: 'users' }, indexes: ['programId'],
  },
  workoutLogs: {
    fields: {
      assignmentId: 'id', programId: 'id', weekId: 'id', sessionId: 'id', athleteId: 'id',
      date: 'string', dateEstimated: 'boolean', revision: 'number', plannedSnapshot: 'object',
      status: 'enum:completed,partial,skipped,in_progress', notes: 'string?', exerciseNotes: 'object?',
      incidents: 'object?', finishedAt: 'iso?', sessionEffort: 'number?',
    },
    refs: { assignmentId: 'assignments', programId: 'programs', weekId: 'weeks', sessionId: 'sessions', athleteId: 'users' },
    indexes: ['athleteId', 'programId', 'sessionId'],
  },
  recommendations: {
    fields: {
      programId: 'id', exerciseId: 'id', prescribedExerciseId: 'id', basedOnLogId: 'id',
      type: 'enum:increase_load,keep_load,add_reps,stall,incomplete_sets', status: 'enum:pending,accepted,rejected,expired',
      title: 'string', reason: 'string', payload: 'object', resolvedAt: 'iso?',
    },
    refs: { programId: 'programs', exerciseId: 'exercises', basedOnLogId: 'workoutLogs' }, indexes: ['programId', 'basedOnLogId', 'exerciseId'],
  },
  setLogs: {
    fields: {
      workoutLogId: 'id', exerciseId: 'id', prescribedExerciseId: 'id', setIndex: 'number',
      reps: 'number?', intensity: 'number?', intensityScale: SCALES, loadKg: 'number?',
      plannedSnapshot: 'object?', notes: 'string?', failed: 'boolean?',
    },
    refs: { workoutLogId: 'workoutLogs', exerciseId: 'exercises' }, indexes: ['workoutLogId', 'exerciseId'],
  },
};

export const STORE_NAMES = Object.keys(STORES);
export const BASE_FIELDS = { id: 'id', ownerId: 'id', createdAt: 'iso', updatedAt: 'iso', deletedAt: 'iso?' };

function checkType(spec, value) {
  const [raw, ...rest] = spec.split(':');
  switch (raw) {
    case 'string': return typeof value === 'string';
    case 'number': return typeof value === 'number' && Number.isFinite(value);
    case 'boolean': return typeof value === 'boolean';
    case 'array': return Array.isArray(value);
    case 'object': return value !== null && typeof value === 'object' && !Array.isArray(value);
    case 'id': return typeof value === 'string' && value.length > 0;
    case 'iso': return typeof value === 'string' && !Number.isNaN(Date.parse(value));
    case 'enum': return rest.join(':').split(',').includes(value);
    default: return true;
  }
}

/** Devuelve la lista de errores de un registro (vacía si es válido). */
export function validateRecord(store, rec) {
  if (!STORES[store]) return [`Almacén desconocido: ${store}`];
  if (rec === null || typeof rec !== 'object') return ['El registro no es un objeto'];
  const errors = [];
  const all = { ...BASE_FIELDS, ...STORES[store].fields };
  for (const [field, spec] of Object.entries(all)) {
    const optional = spec.endsWith('?');
    const type = optional ? spec.slice(0, -1) : spec;
    const v = rec[field];
    if (v == null) { if (!optional) errors.push(`${store}.${field}: falta`); continue; }
    if (!checkType(type, v)) errors.push(`${store}.${field}: valor no válido`);
  }
  return errors;
}

/** Comprueba que las referencias entre entidades apunten a registros existentes. */
export function checkReferences(data) {
  const ids = Object.fromEntries(STORE_NAMES.map((s) => [s, new Set((data[s] ?? []).map((r) => r.id))]));
  const errors = [];
  for (const s of STORE_NAMES) {
    for (const rec of data[s] ?? []) {
      for (const [field, target] of Object.entries(STORES[s].refs)) {
        if (rec[field] != null && !ids[target].has(rec[field])) errors.push(`${s}.${field}: referencia rota hacia ${target}`);
      }
    }
  }
  return errors;
}
