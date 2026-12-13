// Implementación en memoria: sirve para pruebas y como referencia del contrato.
import { Repository } from './repository.js';
import { STORE_NAMES } from './schema.js';

export class MemoryRepository extends Repository {
  stores = new Map([...STORE_NAMES, 'meta'].map((s) => [s, new Map()]));
  async _get(store, key) { const r = this.stores.get(store).get(key); return r ? structuredClone(r) : null; }
  async _getAll(store) { return [...this.stores.get(store).values()].map((r) => structuredClone(r)); }
  async _getByIndex(store, index, value) { return (await this._getAll(store)).filter((r) => r[index] === value); }
  async _putMany(items) {
    for (const { store, record } of items) this.stores.get(store).set(store === 'meta' ? record.key : record.id, structuredClone(record));
  }
  async _replaceAll(data) {
    for (const s of STORE_NAMES) {
      this.stores.get(s).clear();
      for (const r of data[s]) this.stores.get(s).set(r.id, structuredClone(r));
    }
  }
}
