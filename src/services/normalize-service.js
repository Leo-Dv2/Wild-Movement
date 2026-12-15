// Corrección automática de la biblioteca al arrancar: pasa los valores antiguos de patrón y equipamiento a los actuales.
// Es idempotente y atómica (una sola operación: todo o nada). No toca programas ni registros.
import { nowIso } from '../shared/ids.js';
import { normalizeExercise } from '../domain/exercise-normalize.js';

export async function normalizeLibrary(repo) {
  const t = nowIso(); const patched = [];
  for (const ex of await repo.list('exercises', { includeDeleted: true })) {
    const fixed = normalizeExercise(ex);
    if (fixed) patched.push({ ...fixed, updatedAt: t });
  }
  if (patched.length) await repo.insertRecords({ exercises: patched });
  return patched.length;
}
