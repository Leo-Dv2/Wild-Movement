import 'fake-indexeddb/auto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { IndexedDbRepository } from '../src/data/indexeddb-repository.js';
import { MemoryRepository } from '../src/data/memory-repository.js';
import { indexesOf } from '../src/data/repository.js';
import { STORE_NAMES, SCHEMA_VERSION } from '../src/data/schema.js';
import { ensureLocalProfile } from '../src/services/profile-service.js';
import { createBackup, parseBackup, restoreBackup } from '../src/services/backup-service.js';

const now = '2026-01-01T00:00:00.000Z';

test('esquema v2: la base de la versión anterior se actualiza conservando todos los datos', async () => {
  assert.equal(SCHEMA_VERSION, 2);
  const name = 'mig-' + Math.random();
  // Crea una base EXACTAMENTE como la v1: sin el almacén `recommendations`
  await new Promise((res, rej) => {
    const r = indexedDB.open(name, 1);
    r.onupgradeneeded = () => {
      const db = r.result; db.createObjectStore('meta', { keyPath: 'key' });
      for (const s of STORE_NAMES.filter((x) => x !== 'recommendations')) { const os = db.createObjectStore(s, { keyPath: 'id' }); for (const i of indexesOf(s)) os.createIndex(i, i); }
    };
    r.onsuccess = () => {
      const db = r.result; assert.equal(db.version, 1); assert.ok(!db.objectStoreNames.contains('recommendations'));
      const tx = db.transaction(['users', 'exercises', 'meta'], 'readwrite');
      const base = { ownerId: 'u1', createdAt: now, updatedAt: now, deletedAt: null };
      tx.objectStore('users').put({ ...base, id: 'u1', displayName: 'Yo', roles: ['coach', 'athlete'] });
      tx.objectStore('exercises').put({ ...base, id: 'e1', name: 'Press banca', nameKey: 'press banca', secondaryMuscles: [], isCustom: true });
      tx.objectStore('meta').put({ key: 'localUserId', value: 'u1', updatedAt: now });
      tx.oncomplete = () => { db.close(); res(); }; tx.onerror = () => rej(tx.error);
    };
    r.onerror = () => rej(r.error);
  });
  const repo = new IndexedDbRepository({ name }); await repo.init();
  assert.equal(repo.db.version, 2); assert.ok(repo.db.objectStoreNames.contains('recommendations'));
  assert.deepEqual((await repo.list('users')).map((u) => u.id), ['u1']);
  assert.equal((await repo.list('exercises'))[0].name, 'Press banca');
  assert.equal(await repo.getMeta('localUserId'), 'u1');
  assert.deepEqual(await repo.list('recommendations'), []);
  const rec = await repo.create('recommendations', { programId: 'p', exerciseId: 'e1', prescribedExerciseId: 'pe', basedOnLogId: 'l', type: 'keep_load', status: 'pending', title: 'T', reason: 'R', payload: {}, ownerId: 'u1' });
  assert.equal((await repo.list('recommendations', { where: { basedOnLogId: 'l' } }))[0].id, rec.id);
  repo.close();
  const again = new IndexedDbRepository({ name }); await again.init();                               // reabrir no repite nada ni pierde datos
  assert.equal((await again.list('recommendations')).length, 1); assert.equal((await again.list('users')).length, 1); again.close();
});

test('copias de seguridad: las de la versión anterior se importan; las de una versión futura se rechazan', async () => {
  const src = new MemoryRepository(); await ensureLocalProfile(src);
  await src.insertRecords({ exercises: [{ ownerId: 'u', createdAt: now, updatedAt: now, deletedAt: null, id: 'e1', name: 'Remo', nameKey: 'remo', secondaryMuscles: [], isCustom: true }] });
  const backup = await createBackup(src);
  assert.equal(backup.schemaVersion, 2); assert.ok('recommendations' in backup.stores);
  const old = structuredClone(backup); old.schemaVersion = 1; delete old.stores.recommendations; delete old.counts.recommendations; // copia hecha con la v0.5.0
  const parsed = parseBackup(JSON.stringify(old));
  const dst = new MemoryRepository(); await ensureLocalProfile(dst); await restoreBackup(dst, parsed.backup);
  assert.equal((await dst.list('exercises')).length, 1); assert.deepEqual(await dst.list('recommendations'), []);
  assert.throws(() => parseBackup(JSON.stringify({ ...backup, schemaVersion: 3 })), { code: 'BACKUP_NEWER' });
});
