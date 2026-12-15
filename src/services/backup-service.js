// Copias de seguridad: exportar, validar, importar y deshacer la última importación.
import { SCHEMA_VERSION, STORE_NAMES, validateRecord, checkReferences } from '../data/schema.js';
import { nowIso } from '../shared/ids.js';
import { normalizeExercise } from '../domain/exercise-normalize.js';
import { AppError } from '../shared/errors.js';

const APP_TAG = 'wild-movement-training';
const FORMAT = 1;

export async function createBackup(repo) {
  const stores = await repo.exportAll();
  return {
    app: APP_TAG, format: FORMAT, schemaVersion: SCHEMA_VERSION, exportedAt: nowIso(),
    counts: Object.fromEntries(STORE_NAMES.map((s) => [s, stores[s].length])), stores,
  };
}

export const backupFileName = (d = new Date()) => `wild-movement-copia-${d.toISOString().slice(0, 10)}.json`;

/** Lee y valida el texto de una copia. No modifica nada. Lanza AppError con motivos legibles. */
export function parseBackup(text) {
  let b;
  try { b = JSON.parse(text); } catch { throw new AppError('BACKUP_JSON', 'El archivo no es una copia válida (JSON ilegible).'); }
  if (!b || b.app !== APP_TAG) throw new AppError('BACKUP_APP', 'Este archivo no es una copia de Wild Movement Training.');
  if (b.format !== FORMAT) throw new AppError('BACKUP_FORMAT', 'Formato de copia no reconocido.');
  if (!Number.isInteger(b.schemaVersion) || b.schemaVersion > SCHEMA_VERSION) {
    throw new AppError('BACKUP_NEWER', 'La copia es de una versión más nueva de la app. Actualiza la app antes de importarla.');
  }
  if (!b.stores || typeof b.stores !== 'object') throw new AppError('BACKUP_EMPTY', 'La copia no contiene datos.');
  const unknown = Object.keys(b.stores).filter((s) => !STORE_NAMES.includes(s));
  if (unknown.length) throw new AppError('BACKUP_STORES', 'La copia contiene secciones desconocidas.', unknown);

  // Copias antiguas: se adaptan los patrones y equipamientos a las categorías actuales antes de validar.
  if (Array.isArray(b.stores.exercises)) b.stores.exercises = b.stores.exercises.map((e) => (e && typeof e === 'object' ? normalizeExercise(e) ?? e : e));
  const errors = [];
  for (const s of STORE_NAMES) {
    const seen = new Set();
    const rows = b.stores[s] ?? [];
    if (!Array.isArray(rows)) { errors.push(`${s}: formato incorrecto`); continue; }
    for (const rec of rows) {
      errors.push(...validateRecord(s, rec));
      if (seen.has(rec?.id)) errors.push(`${s}: id duplicado`);
      seen.add(rec?.id);
    }
  }
  if (!errors.length) errors.push(...checkReferences(b.stores));
  if (errors.length) throw new AppError('BACKUP_INVALID', `La copia tiene ${errors.length} ${errors.length === 1 ? 'error' : 'errores'} y no se ha importado.`, errors.slice(0, 20));
  const counts = Object.fromEntries(STORE_NAMES.map((s) => [s, (b.stores[s] ?? []).length]));
  return { backup: b, counts, exportedAt: b.exportedAt };
}

/** Sustituye todos los datos. Antes guarda una foto interna para poder deshacer. */
export async function restoreBackup(repo, backup) {
  await repo.setMeta('preImportSnapshot', { createdAt: nowIso(), stores: await repo.exportAll() });
  await repo.replaceAll(backup.stores);
}

export async function hasUndoSnapshot(repo) { return (await repo.getMeta('preImportSnapshot')) != null; }

export async function undoLastRestore(repo) {
  const snap = await repo.getMeta('preImportSnapshot');
  if (!snap) throw new AppError('NO_SNAPSHOT', 'No hay ninguna importación que deshacer.');
  await repo.replaceAll(snap.stores);
  await repo.setMeta('preImportSnapshot', null);
}
