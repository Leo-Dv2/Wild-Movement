import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AuthClient, SupabaseRemote } from '../src/sync/supabase.js';
import { SyncEngine } from '../src/sync/engine.js';
import { SyncManager } from '../src/sync/manager.js';
import { MemoryRepository } from '../src/data/memory-repository.js';
import { ensureLocalProfile } from '../src/services/profile-service.js';
import { memoryStorage } from '../src/sync/storage.js';
import { startMock } from './mock-supabase.mjs';

const client = (mock, opts = {}) => new AuthClient({ url: mock.url, anonKey: 'clave-publica-de-prueba', storage: memoryStorage(), ...opts });

test('cuenta: crear, iniciar sesión y mensajes de error claros', async () => {
  const mock = await startMock(); try {
    const a = client(mock);
    assert.deepEqual(await a.signUp('yo@correo.es', 'secreto1'), { confirmed: true }); assert.equal(a.session().user.email, 'yo@correo.es');
    await assert.rejects(() => client(mock).signUp('yo@correo.es', 'secreto1'), /Ya existe una cuenta/);
    await assert.rejects(() => client(mock).signUp('otro@correo.es', '123'), /demasiado débil/);
    await assert.rejects(() => client(mock).signIn('yo@correo.es', 'mala'), { message: 'Correo o contraseña incorrectos.' });
    const b = client(mock); await b.signIn('yo@correo.es', 'secreto1'); assert.ok(b.session().access_token);
    await b.signOut(); assert.equal(b.session(), null);
  } finally { await mock.close(); }
});

test('cuenta con confirmación de correo pendiente', async () => {
  const mock = await startMock({ autoConfirm: false }); try {
    const a = client(mock); assert.deepEqual(await a.signUp('yo@correo.es', 'secreto1'), { confirmed: false }); assert.equal(a.session(), null);
    await assert.rejects(() => a.signIn('yo@correo.es', 'secreto1'), /Confirma tu correo/);
  } finally { await mock.close(); }
});

test('el token se renueva solo antes de caducar y tras un 401', async () => {
  const mock = await startMock(); try {
    const a = client(mock); await a.signIn === undefined; await a.signUp('yo@correo.es', 'secreto1');
    const remote = new SupabaseRemote(a);
    mock.state.accessTtl = 30; await a.signIn('yo@correo.es', 'secreto1');                                       // caduca en 30 s: se renueva antes de cada llamada
    mock.state.requests.length = 0; assert.equal(await remote.count(), 0);
    assert.ok(mock.state.requests.some((r) => r.includes('grant_type') || r.includes('/auth/v1/token')));
    mock.state.accessTtl = 3600; await a.signIn('yo@correo.es', 'secreto1');
    mock.state.access.clear();                                                                                     // el servidor «olvida» el token: responde 401
    assert.equal(await remote.count(), 0);                                                                         // renueva y reintenta sin error
    mock.state.refresh.clear(); mock.state.access.clear();                                                         // y si tampoco vale el de renovación:
    await assert.rejects(() => remote.count(), { code: 'AUTH', message: 'La sesión ha caducado. Inicia sesión de nuevo.' });
    assert.equal(a.session(), null);
  } finally { await mock.close(); }
});

test('errores del servidor, tabla ausente y sin conexión', async () => {
  const mock = await startMock(); const a = client(mock); await a.signUp('yo@correo.es', 'secreto1'); const remote = new SupabaseRemote(a);
  mock.state.fail = { status: 404, times: 1 }; await assert.rejects(() => remote.pull({ cursor: null }), /supabase\/schema\.sql/);
  mock.state.fail = { status: 503, times: 1 }; await assert.rejects(() => remote.count(), /pausado/);
  await mock.close(); await assert.rejects(() => remote.count(), { code: 'OFFLINE' });
});

test('paginación: más de una página de registros baja completa y con el cursor correcto', async () => {
  const mock = await startMock(); try {
    const repoA = new MemoryRepository(); const uA = await ensureLocalProfile(repoA); const a = client(mock); await a.signUp('yo@correo.es', 'secreto1');
    const t = new Date().toISOString();
    await repoA.insertRecords({ exercises: Array.from({ length: 1300 }, (_, i) => ({ id: `ex-${i}`, ownerId: uA.id, createdAt: t, updatedAt: t, deletedAt: null, name: `E${i}`, nameKey: `e${i}`, secondaryMuscles: [], isCustom: true })) });
    const A = new SyncEngine({ repo: repoA, remote: new SupabaseRemote(a) }); await A.uploadAll();
    const repoB = new MemoryRepository(); await ensureLocalProfile(repoB); const b = client(mock); await b.signIn('yo@correo.es', 'secreto1');
    const B = new SyncEngine({ repo: repoB, remote: new SupabaseRemote(b) });
    assert.deepEqual(await B.summary(), { local: 4, cloud: 1304 });
    const r = await B.replaceFromCloud(); assert.equal(r.restored, 1304); assert.equal((await repoB.list('exercises')).length, 1300);
    const again = await B.syncNow(); assert.equal(again.applied, 0); assert.equal(again.incomplete, false);
  } finally { await mock.close(); }
});

test('cada cuenta ve solo lo suyo', async () => {
  const mock = await startMock(); try {
    const r1 = new MemoryRepository(); await ensureLocalProfile(r1); const a1 = client(mock); await a1.signUp('uno@correo.es', 'secreto1');
    await new SyncEngine({ repo: r1, remote: new SupabaseRemote(a1) }).uploadAll();
    const a2 = client(mock); await a2.signUp('dos@correo.es', 'secreto1');
    assert.equal(await new SupabaseRemote(a2).count(), 0); assert.ok((await new SupabaseRemote(a1).count()) > 0);
  } finally { await mock.close(); }
});

test('gestor: configuración, sesión, estados, diagnóstico y sincronización automática', async () => {
  const mock = await startMock(); try {
    const repo = new MemoryRepository(); await ensureLocalProfile(repo); const storage = memoryStorage();
    const m = new SyncManager({ repo, storage });
    assert.deepEqual(await m.status(), { state: 'off' });
    assert.throws(() => m.setConfig({ url: 'http://raro.com', anonKey: 'x'.repeat(30) }), /https/);
    assert.throws(() => m.setConfig({ url: mock.url, anonKey: 'corta' }), /incompleta/);
    m.setConfig({ url: mock.url, anonKey: 'k'.repeat(40) });
    assert.equal((await m.status()).state, 'login'); assert.equal((await m.diagnose()).find((d) => d.name === 'Sesión').ok, false);
    await assert.rejects(() => m.signIn('yo@correo.es', 'x'), /incorrectos/);
    await m.signUp('yo@correo.es', 'secreto1'); assert.equal((await m.status()).state, 'link');
    const sum = await m.summary(); assert.equal(sum.cloud, 0); await m.uploadAll();
    assert.equal((await m.status()).state, 'idle'); assert.ok((await m.status()).lastSyncAt);
    assert.ok((await m.diagnose()).every((d) => d.ok));
    // sincroniza solo tras un cambio local (con la espera ya reducida)
    m.start(); await new Promise((r) => setTimeout(r, 1200));
    const before = mock.state.rows.size; await repo.create('exercises', { name: 'Nuevo', nameKey: 'nuevo', isCustom: true });
    m._schedule(50); await new Promise((r) => setTimeout(r, 400)); assert.equal(mock.state.rows.size, before + 1);
    clearInterval(m.interval);
    await m.unlink(); assert.equal((await m.status()).state, 'login'); assert.equal(await repo.getMeta('syncState'), null);
    assert.ok((await repo.list('exercises')).length >= 1);                                                         // los datos locales no se tocan
  } finally { await mock.close(); }
});

test('una copia importada de otro dispositivo no crea un usuario nuevo', async () => {
  const repo = new MemoryRepository(); const u = await ensureLocalProfile(repo);
  await repo.setMeta('localUserId', 'id-que-ya-no-existe');                                                       // p. ej. tras importar la copia de otro dispositivo
  const again = await ensureLocalProfile(repo);
  assert.equal(again.id, u.id); assert.equal((await repo.list('users')).length, 1); assert.equal(await repo.getMeta('localUserId'), u.id);
});
