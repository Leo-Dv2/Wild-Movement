// Contrato de acceso a datos. La interfaz pública (get/list/create/update/softDelete/insertRecords/
// exportAll/replaceAll/getMeta/setMeta) es lo único que usan los servicios. Para pasar a Supabase solo
// habrá que escribir otra clase que implemente las funciones primitivas `_*`.
import { STORES, STORE_NAMES, validateRecord, checkReferences } from './schema.js';
import { newId, nowIso } from '../shared/ids.js';
import { AppError } from '../shared/errors.js';

export const indexesOf = (store) => [...new Set(['ownerId', ...(STORES[store]?.indexes ?? [])])];

export class Repository {
  defaultOwnerId = null;
  setOwner(userId) { this.defaultOwnerId = userId; }

  // Aviso de cambios en los datos de entrenamiento (no en `meta`): lo usa la sincronización.
  _listeners = new Set();
  onChange(fn) { this._listeners.add(fn); return () => this._listeners.delete(fn); }
  _emit(type) { for (const f of this._listeners) { try { f(type); } catch { /* un oyente nunca debe romper un guardado */ } } }

  // ---- Primitivas a implementar por cada backend (todas atómicas cuando afecten a varios registros) ----
  async init() {}
  async close() {}
  async _get(_store, _key) { throw new Error('No implementado'); }
  async _getAll(_store) { throw new Error('No implementado'); }
  async _getByIndex(_store, _index, _value) { throw new Error('No implementado'); }
  async _putMany(_items) { throw new Error('No implementado'); } // [{store, record}]
  async _replaceAll(_data) { throw new Error('No implementado'); } // reemplaza todas las entidades (no `meta`)

  // ---- API pública ----
  _assert(store, rec) {
    const errors = validateRecord(store, rec);
    if (errors.length) throw new AppError('INVALID_RECORD', `Datos no válidos en ${store}`, errors);
  }

  async get(store, id, { includeDeleted = false } = {}) {
    const rec = await this._get(store, id);
    return rec && (includeDeleted || !rec.deletedAt) ? rec : null;
  }

  async list(store, { where = {}, includeDeleted = false } = {}) {
    const entries = Object.entries(where);
    const indexed = entries.find(([f]) => indexesOf(store).includes(f));
    let rows = indexed ? await this._getByIndex(store, indexed[0], indexed[1]) : await this._getAll(store);
    for (const [f, v] of entries) if (f !== indexed?.[0]) rows = rows.filter((r) => r[f] === v);
    return includeDeleted ? rows : rows.filter((r) => !r.deletedAt);
  }

  async count(store) { return (await this.list(store)).length; }

  async create(store, data) {
    const t = nowIso();
    const id = data.id ?? newId();
    const rec = {
      ...data, id,
      ownerId: data.ownerId ?? (store === 'users' ? id : this.defaultOwnerId),
      createdAt: t, updatedAt: t, deletedAt: null,
    };
    this._assert(store, rec);
    await this._putMany([{ store, record: rec }]);
    this._emit('write');
    return rec;
  }

  async update(store, id, patch) {
    const old = await this.get(store, id);
    if (!old) throw new AppError('NOT_FOUND', 'El elemento ya no existe');
    const rec = { ...old, ...patch, id: old.id, ownerId: old.ownerId, createdAt: old.createdAt, updatedAt: nowIso() };
    this._assert(store, rec);
    await this._putMany([{ store, record: rec }]);
    this._emit('write');
    return rec;
  }

  /** Borrado lógico: el dato se conserva (necesario para historial y futura sincronización). */
  softDelete(store, id) { return this.update(store, id, { deletedAt: nowIso() }); }
  restore(store, id) { return this.update(store, id, { deletedAt: null }); }

  /** Inserta registros ya completos (con id y metadatos) de varios almacenes en una única operación atómica. */
  async insertRecords(byStore, { silent = false } = {}) {
    const items = [];
    for (const [store, records] of Object.entries(byStore)) {
      for (const record of records) { this._assert(store, record); items.push({ store, record }); }
    }
    await this._putMany(items);
    if (!silent) this._emit('write');
    return items.length;
  }

  async exportAll() {
    const out = {};
    for (const s of STORE_NAMES) out[s] = await this._getAll(s);
    return out;
  }

  /** Reemplaza todo el contenido tras validar tipos, ids únicos y referencias. Atómico. */
  async replaceAll(data, { silent = false } = {}) {
    const errors = [];
    for (const s of STORE_NAMES) {
      const seen = new Set();
      for (const rec of data[s] ?? []) {
        errors.push(...validateRecord(s, rec));
        if (seen.has(rec?.id)) errors.push(`${s}: id duplicado`);
        seen.add(rec?.id);
      }
    }
    if (!errors.length) errors.push(...checkReferences(data));
    if (errors.length) throw new AppError('INVALID_DATASET', 'El conjunto de datos no es válido', errors);
    const full = Object.fromEntries(STORE_NAMES.map((s) => [s, data[s] ?? []]));
    await this._replaceAll(full);
    if (!silent) this._emit('replace');
  }

  async getMeta(key, fallback = null) { return (await this._get('meta', key))?.value ?? fallback; }
  async setMeta(key, value) { await this._putMany([{ store: 'meta', record: { key, value, updatedAt: nowIso() } }]); }
}
