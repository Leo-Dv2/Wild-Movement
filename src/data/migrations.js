// Migraciones de la base IndexedDB. Regla: nunca editar una migración publicada; añadir una nueva.
// `ensureStructure` es idempotente: crea los almacenes e índices que falten (cubre la versión 1).
import { STORES, STORE_NAMES, SCHEMA_VERSION } from './schema.js';
import { indexesOf } from './repository.js';

export function ensureStructure(db, tx) {
  if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
  for (const name of STORE_NAMES) {
    const os = db.objectStoreNames.contains(name) ? tx.objectStore(name) : db.createObjectStore(name, { keyPath: 'id' });
    for (const idx of indexesOf(name)) if (!os.indexNames.contains(idx)) os.createIndex(idx, idx);
  }
}

/** Migraciones de datos posteriores a la v1: { version, up(db, tx) }. */
export const DATA_MIGRATIONS = [];

export function runUpgrade(db, tx, oldVersion) {
  ensureStructure(db, tx);
  for (const m of DATA_MIGRATIONS) if (m.version > oldVersion && m.version <= SCHEMA_VERSION) m.up(db, tx);
}
export { STORES };
