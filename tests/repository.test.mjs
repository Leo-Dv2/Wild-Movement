import 'fake-indexeddb/auto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { IndexedDbRepository } from '../src/data/indexeddb-repository.js';
import { MemoryRepository } from '../src/data/memory-repository.js';
import { ensureLocalProfile } from '../src/services/profile-service.js';

const backends = {
  memoria: async () => new MemoryRepository(),
  indexeddb: async () => { const r = new IndexedDbRepository({ name: 'test-' + Math.random() }); await r.init(); return r; },
};

for (const [name, make] of Object.entries(backends)) {
  test(`[${name}] crear, leer, actualizar y borrado lógico`, async () => {
    const repo = await make();
    const user = await ensureLocalProfile(repo);
    const ex = await repo.create('exercises', { name: 'Press banca', nameKey: 'press banca', isCustom: true });
    assert.equal(ex.ownerId, user.id);
    const up = await repo.update('exercises', ex.id, { name: 'Press banca plano' });
    assert.equal(up.name, 'Press banca plano');
    assert.equal(up.createdAt, ex.createdAt);
    assert.equal((await repo.list('exercises', { where: { nameKey: 'press banca' } })).length, 1);
    await repo.softDelete('exercises', ex.id);
    assert.equal(await repo.get('exercises', ex.id), null);
    assert.ok(await repo.get('exercises', ex.id, { includeDeleted: true }));
    assert.equal((await repo.list('exercises')).length, 0);
    assert.equal((await repo.list('exercises', { includeDeleted: true })).length, 1);
  });

  test(`[${name}] rechaza datos no válidos y no guarda nada`, async () => {
    const repo = await make();
    await ensureLocalProfile(repo);
    await assert.rejects(() => repo.create('exercises', { name: 5 }), { code: 'INVALID_RECORD' });
    await assert.rejects(() => repo.create('programs', { name: 'X', status: 'raro', isTemplate: false, durationWeeks: 4, intensityScale: 'RPE', coachId: 'a' }), { code: 'INVALID_RECORD' });
    assert.equal((await repo.list('exercises')).length, 0);
  });

  test(`[${name}] el perfil local se crea una sola vez`, async () => {
    const repo = await make();
    const a = await ensureLocalProfile(repo);
    const b = await ensureLocalProfile(repo);
    assert.equal(a.id, b.id);
    assert.equal((await repo.list('users')).length, 1);
    assert.equal((await repo.list('coachAthleteLinks')).length, 1);
  });
}
