import { Repository } from './repository.js';
import { STORE_NAMES, SCHEMA_VERSION } from './schema.js';
import { runUpgrade } from './migrations.js';
import { AppError } from '../shared/errors.js';

const wrap = (req) => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });

export class IndexedDbRepository extends Repository {
  constructor({ name = 'wild-movement', factory = globalThis.indexedDB } = {}) {
    super();
    this.name = name; this.factory = factory; this.db = null;
  }

  async init() {
    if (!this.factory) throw new AppError('NO_IDB', 'Este navegador no permite guardar datos locales (IndexedDB).');
    this.db = await new Promise((res, rej) => {
      const req = this.factory.open(this.name, SCHEMA_VERSION);
      req.onupgradeneeded = (e) => runUpgrade(req.result, req.transaction, e.oldVersion);
      req.onsuccess = () => res(req.result);
      req.onerror = () => rej(new AppError('IDB_OPEN', 'No se pudo abrir la base de datos local.', [String(req.error)]));
      req.onblocked = () => rej(new AppError('IDB_BLOCKED', 'Cierra otras pestañas de la app y recarga.'));
    });
    this.db.onversionchange = () => this.db.close();
  }

  close() { this.db?.close(); this.db = null; }

  /** Ejecuta `fn(stores)` en una transacción y resuelve cuando se confirma (o falla si se aborta). */
  _tx(names, mode, fn) {
    return new Promise((res, rej) => {
      const tx = this.db.transaction(names, mode);
      let out;
      tx.oncomplete = () => res(out);
      tx.onabort = tx.onerror = () => rej(tx.error ?? new AppError('IDB_TX', 'Error al guardar los datos.'));
      Promise.resolve(fn(Object.fromEntries(names.map((n) => [n, tx.objectStore(n)])))).then((v) => { out = v; }, rej);
    });
  }

  _get(store, key) { return this._tx([store], 'readonly', (s) => wrap(s[store].get(key))).then((r) => r ?? null); }
  _getAll(store) { return this._tx([store], 'readonly', (s) => wrap(s[store].getAll())); }
  _getByIndex(store, index, value) { return this._tx([store], 'readonly', (s) => wrap(s[store].index(index).getAll(value))); }

  _putMany(items) {
    const names = [...new Set(items.map((i) => i.store))];
    if (!names.length) return Promise.resolve();
    return this._tx(names, 'readwrite', (s) => { for (const { store, record } of items) s[store].put(record); });
  }

  _replaceAll(data) {
    return this._tx(STORE_NAMES, 'readwrite', (s) => {
      for (const n of STORE_NAMES) { s[n].clear(); for (const r of data[n]) s[n].put(r); }
    });
  }
}
