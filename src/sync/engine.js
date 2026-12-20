// Motor de sincronización por registro («gana el cambio más reciente de cada registro»).
// Los datos siguen guardándose primero en el dispositivo; la nube es una copia compartida.
//  · Subir: registros con `updatedAt` posterior a la última subida correcta (el servidor solo acepta los más recientes).
//  · Bajar: registros que el servidor modificó desde la última vez; solo se aplican los más recientes que el local.
//  · Los borrados son lógicos (deletedAt), así que también se sincronizan.
import { STORE_NAMES, validateRecord } from '../data/schema.js';
import { AppError } from '../shared/errors.js';
import { nowIso } from '../shared/ids.js';

const fail = (code, msg, details) => { throw new AppError(code, msg, details); };
const BATCH = 200, PAGE = 500;

export class SyncEngine {
  constructor({ repo, remote }) { this.repo = repo; this.remote = remote; }

  get accountId() { return this.remote.userId(); }
  async state() { return this.repo.getMeta('syncState', null); }
  async _save(patch) { const s = (await this.state()) ?? {}; const next = { ...s, ...patch }; await this.repo.setMeta('syncState', next); return next; }
  async isLinked() { const s = await this.state(); return !!s && !!this.accountId && s.accountId === this.accountId; }
  async resetPush() { const s = await this.state(); if (s) await this.repo.setMeta('syncState', { ...s, lastPushAt: null, pushedAtBoundary: [] }); } // tras importar una copia: se vuelve a ofrecer todo al servidor

  async summary() {
    const data = await this.repo.exportAll();
    return { local: STORE_NAMES.reduce((a, s) => a + data[s].length, 0), cloud: await this.remote.count() };
  }

  // ---------- primera unión ----------
  /** Dispositivo principal: sube todos sus datos. Solo si la nube está vacía. */
  async uploadAll() {
    if (!this.accountId) fail('AUTH', 'No hay sesión iniciada.');
    if ((await this.remote.count()) > 0) fail('CLOUD_NOT_EMPTY', 'La nube ya contiene datos. Usa «Sustituir mis datos por los de la nube» para no mezclar dos conjuntos distintos.');
    await this._save({ accountId: this.accountId, pullCursor: null, lastPushAt: null, lastSyncAt: null, pushedAtBoundary: [] });
    const pushed = await this.push(); const pulled = await this.pull();
    await this._save({ lastSyncAt: nowIso() });
    return { pushed, ...pulled };
  }

  /** Otro dispositivo: sustituye sus datos por los de la nube (todo o nada; conserva una foto para deshacer). */
  async replaceFromCloud() {
    if (!this.accountId) fail('AUTH', 'No hay sesión iniciada.');
    const maps = Object.fromEntries(STORE_NAMES.map((s) => [s, new Map()])); let cursor = null, skipped = 0, rows = 0; // por id: las páginas se solapan en la última fila
    for (;;) {
      const page = await this.remote.pull({ cursor, limit: PAGE }); if (!page.length) break;
      for (const r of page) {
        rows++;
        if (!STORE_NAMES.includes(r.store) || r.data?.id !== r.id || validateRecord(r.store, r.data).length) { skipped++; continue; }
        maps[r.store].set(r.id, r.data);
      }
      const next = page.reduce((m, r) => (r.server_updated_at > m ? r.server_updated_at : m), cursor ?? '');
      if (page.length < PAGE || next === cursor) { cursor = next; break; }
      cursor = next;
    }
    const byStore = Object.fromEntries(STORE_NAMES.map((s) => [s, [...maps[s].values()]]));
    if (!rows) fail('CLOUD_EMPTY', 'La nube está vacía. Sube primero los datos desde tu dispositivo principal.');
    if (skipped) fail('CLOUD_INVALID', `${skipped} registro(s) de la nube no son válidos; no se ha cambiado nada en este dispositivo.`);
    const owner = byStore.users.find((u) => u.roles?.includes('coach')) ?? byStore.users[0];
    if (!owner) fail('CLOUD_INVALID', 'En la nube falta el perfil de usuario; no se ha cambiado nada.');
    await this.repo.setMeta('preImportSnapshot', { createdAt: nowIso(), stores: await this.repo.exportAll() });
    await this.repo.replaceAll(byStore, { silent: true }); // valida tipos y referencias antes de sustituir
    await this.repo.setMeta('localUserId', owner.id); this.repo.setOwner(owner.id);
    const everything = STORE_NAMES.flatMap((s) => byStore[s].map((r) => ({ s, r })));
    const maxAt = everything.reduce((m, { r }) => (r.updatedAt > m ? r.updatedAt : m), '');
    await this._save({ accountId: this.accountId, pullCursor: cursor, lastPushAt: maxAt || null, lastSyncAt: nowIso(), pushedAtBoundary: everything.filter(({ r }) => r.updatedAt === maxAt).map(({ s, r }) => `${s}:${r.id}`) });
    return { restored: everything.length, ownerId: owner.id };
  }

  // ---------- sincronización normal ----------
  async syncNow() {
    if (!(await this.isLinked())) fail('NOT_LINKED', 'Este dispositivo aún no está unido a la nube. Completa la primera unión en Ajustes.');
    const pushed = await this.push(); const pulled = await this.pull();
    await this._save({ lastSyncAt: nowIso() });
    return { pushed, ...pulled };
  }

  async push() {
    const st = await this.state(); const since = st?.lastPushAt ?? ''; const boundary = new Set(st?.pushedAtBoundary ?? []); const applied = st?.applied ?? {};
    const rows = [];
    for (const store of STORE_NAMES) for (const r of await this.repo._getAll(store)) {
      // Más reciente que la última subida, o del mismo instante pero aún no subido (evita perder un cambio del mismo milisegundo)
      if (applied[`${store}:${r.id}`] === r.updatedAt) continue; // versión que acabamos de bajar de la nube: no hay que devolverla
      if (r.updatedAt > since || (r.updatedAt === since && !boundary.has(`${store}:${r.id}`))) rows.push({ id: r.id, store, data: r, client_updated_at: r.updatedAt, deleted: !!r.deletedAt });
    }
    rows.sort((a, b) => (a.client_updated_at < b.client_updated_at ? -1 : 1));
    for (let i = 0; i < rows.length; i += BATCH) await this.remote.push(rows.slice(i, i + BATCH)); // si algo falla, no se avanza: se reintenta todo (es idempotente)
    if (rows.length) {
      const max = rows.at(-1).client_updated_at;
      const ids = rows.filter((r) => r.client_updated_at === max).map((r) => `${r.store}:${r.id}`);
      const keep = Object.fromEntries(Object.entries(applied).filter(([, t]) => t > max));
      await this._save({ lastPushAt: max, pushedAtBoundary: max === since ? [...boundary, ...ids] : ids, applied: keep });
    }
    return rows.length;
  }

  async pull() {
    const st0 = (await this.state()) ?? {}; let cursor = st0.pullCursor ?? null; const mem = { ...(st0.applied ?? {}) };
    let applied = 0, skipped = 0, seen = 0, incomplete = false;
    for (;;) {
      const page = await this.remote.pull({ cursor, limit: PAGE }); if (!page.length) break;
      const byStore = {}; let n = 0;
      for (const r of page) {
        seen++;
        if (!STORE_NAMES.includes(r.store) || r.data?.id !== r.id || validateRecord(r.store, r.data).length) { skipped++; continue; }
        const local = await this.repo.get(r.store, r.id, { includeDeleted: true });
        if (local && Date.parse(local.updatedAt) >= Date.parse(r.data.updatedAt)) continue; // el local es igual o más reciente
        (byStore[r.store] ??= []).push(r.data); n++;
        if (r.data.updatedAt > (st0.lastPushAt ?? '')) mem[`${r.store}:${r.id}`] = r.data.updatedAt;
      }
      if (n) await this.repo.insertRecords(byStore, { silent: true });
      applied += n;
      const next = page.reduce((m, r) => (r.server_updated_at > m ? r.server_updated_at : m), cursor ?? '');
      await this._save({ pullCursor: next, applied: mem });
      if (page.length < PAGE) break;
      if (next === cursor) { incomplete = true; break; }
      cursor = next;
    }
    return { applied, skipped, seen, incomplete };
  }
}
