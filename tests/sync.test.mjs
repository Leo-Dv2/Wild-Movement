import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryRepository } from '../src/data/memory-repository.js';
import { ensureLocalProfile } from '../src/services/profile-service.js';
import { ProgramEditor } from '../src/services/program-editor-service.js';
import { ExerciseLibrary } from '../src/services/exercise-library-service.js';
import { WorkoutService } from '../src/services/workout-service.js';
import { SyncEngine } from '../src/sync/engine.js';
import { AuthClient, SupabaseRemote } from '../src/sync/supabase.js';
import { memoryStorage } from '../src/sync/storage.js';
import { checkReferences, STORE_NAMES } from '../src/data/schema.js';
import { startMock } from './mock-supabase.mjs';

// Dos «dispositivos» (cada uno con su repositorio) contra el mismo servidor simulado y la misma cuenta.
async function device(mock, creds) {
  const repo = new MemoryRepository(); const user = await ensureLocalProfile(repo);
  const auth = new AuthClient({ url: mock.url, anonKey: 'clave-publica', storage: memoryStorage() });
  if (creds === 'new') await auth.signUp('yo@correo.es', 'secreto1'); else await auth.signIn('yo@correo.es', 'secreto1');
  const engine = new SyncEngine({ repo, remote: new SupabaseRemote(auth) });
  return { repo, user, auth, engine, ed: new ProgramEditor(repo, user.id), lib: new ExerciseLibrary(repo, user.id), ws: new WorkoutService(repo, user.id) };
}
const count = async (repo, s) => (await repo.list(s)).length;
const all = async (repo) => { const d = await repo.exportAll(); return Object.fromEntries(STORE_NAMES.map((s) => [s, d[s].map((r) => r.id).sort()])); };

async function twoDevices(mock) {
  const A = await device(mock, 'new');
  const id = await A.ed.createProgram({ name: 'Torso', durationWeeks: 2, structure: 'torsopierna', startDate: '2026-01-05' });
  const s = (await A.ed.loadTree(id)).weeks[0].sessions[0];
  await A.ed.addExercise(s.id, { name: 'Press banca', muscle: 'pectoral' });
  await A.engine.uploadAll();
  const B = await device(mock, 'login'); await B.engine.replaceFromCloud();
  const uid = await B.repo.getMeta('localUserId'); // la app se recarga tras sustituir: los servicios se recrean con la nueva identidad
  Object.assign(B, { user: { id: uid }, ed: new ProgramEditor(B.repo, uid), lib: new ExerciseLibrary(B.repo, uid), ws: new WorkoutService(B.repo, uid) });
  return { A, B, id };
}

test('primera unión: el principal sube y el otro dispositivo adopta los datos y el mismo usuario', async () => {
  const mock = await startMock(); try {
    const { A, B } = await twoDevices(mock);
    assert.deepEqual(await all(B.repo), await all(A.repo));
    assert.equal(await B.repo.getMeta('localUserId'), A.user.id); assert.equal(B.repo.defaultOwnerId, A.user.id);   // misma identidad
    assert.deepEqual(checkReferences(await B.repo.exportAll()), []);
    assert.ok(await B.repo.getMeta('preImportSnapshot'));                                                            // se puede deshacer
    assert.equal(await A.engine.isLinked(), true); assert.equal(await B.engine.isLinked(), true);
    assert.deepEqual(await B.engine.syncNow(), { pushed: 0, applied: 0, skipped: 0, seen: (await B.engine.syncNow()).seen, incomplete: false });
  } finally { await mock.close(); }
});

test('no se puede subir a una nube que ya tiene datos, ni sustituir desde una nube vacía', async () => {
  const mock = await startMock(); try {
    const { A } = await twoDevices(mock);
    const C = await device(mock, 'login');
    await assert.rejects(() => C.engine.uploadAll(), { code: 'CLOUD_NOT_EMPTY' });
    assert.equal(await C.engine.isLinked(), false); await assert.rejects(() => C.engine.syncNow(), { code: 'NOT_LINKED' });
    const m2 = await startMock(); try { const D = await device(m2, 'new'); await assert.rejects(() => D.engine.replaceFromCloud(), { code: 'CLOUD_EMPTY' }); } finally { await m2.close(); }
    void A;
  } finally { await mock.close(); }
});

test('un cambio en un dispositivo llega al otro; el borrado también', async () => {
  const mock = await startMock(); try {
    const { A, B } = await twoDevices(mock);
    const ex = (await B.repo.list('exercises'))[0];
    await B.lib.update(ex.id, { name: 'Press de banca plano' }); const r = await B.engine.syncNow(); assert.ok(r.pushed >= 1);
    const ra = await A.engine.syncNow(); assert.ok(ra.applied >= 1);
    assert.equal((await A.repo.get('exercises', ex.id)).name, 'Press de banca plano');
    const prog = (await A.repo.list('programs'))[0]; await A.ed.deleteProgram(prog.id); await A.engine.syncNow(); await B.engine.syncNow();
    assert.equal(await B.repo.get('programs', prog.id), null); assert.ok(await B.repo.get('programs', prog.id, { includeDeleted: true }));
  } finally { await mock.close(); }
});

test('gana el cambio más reciente de cada registro, sin importar quién sincroniza antes', async () => {
  const mock = await startMock(); try {
    const { A, B } = await twoDevices(mock);
    const ex = (await A.repo.list('exercises'))[0];
    await B.lib.update(ex.id, { name: 'Versión de B' });
    await new Promise((r) => setTimeout(r, 15));
    await A.lib.update(ex.id, { name: 'Versión de A (más reciente)' });
    await A.engine.syncNow(); await B.engine.syncNow(); await A.engine.syncNow();
    assert.equal((await A.repo.get('exercises', ex.id)).name, 'Versión de A (más reciente)');
    assert.equal((await B.repo.get('exercises', ex.id)).name, 'Versión de A (más reciente)');
  } finally { await mock.close(); }
});

test('trabajo en paralelo en registros distintos: ambos dispositivos convergen y las referencias siguen íntegras', async () => {
  const mock = await startMock(); try {
    const { A, B } = await twoDevices(mock);
    const pa = await A.ed.createProgram({ name: 'Creado en A', durationWeeks: 1, structure: 'fullbody' });
    const pb = await B.ed.createProgram({ name: 'Creado en B', durationWeeks: 1, structure: 'ppl' });
    await A.engine.syncNow(); await B.engine.syncNow(); await A.engine.syncNow();
    assert.deepEqual(await all(A.repo), await all(B.repo));
    assert.ok(await A.repo.get('programs', pb)); assert.ok(await B.repo.get('programs', pa));
    assert.deepEqual(checkReferences(await A.repo.exportAll()), []);
  } finally { await mock.close(); }
});

test('entrenos registrados en un dispositivo aparecen en el otro; sin bucles: la siguiente sincronización no hace nada', async () => {
  const mock = await startMock(); try {
    const { A, B, id } = await twoDevices(mock);
    const w = (await A.ed.loadTree(id)).weeks[0]; const pe = w.sessions[0].exercises[0];
    const { id: logId } = await A.ws.start({ programId: id, weekNumber: 1, sessionId: w.sessions[0].id, date: '2026-01-05' });
    await A.ws.saveSet(logId, pe.id, 1, { reps: 9, loadKg: 80, intensity: 2 }); await A.ws.finish(logId, 'completed');
    await A.engine.syncNow(); await B.engine.syncNow();
    assert.equal((await B.repo.get('workoutLogs', logId)).status, 'completed'); assert.equal(await count(B.repo, 'setLogs'), 1);
    assert.equal((await B.ws.history()).length, 1); assert.equal((await B.repo.list('recommendations')).length, (await A.repo.list('recommendations')).length);
    const again = await B.engine.syncNow(); assert.deepEqual([again.pushed, again.applied], [0, 0]);
    const againA = await A.engine.syncNow(); assert.deepEqual([againA.pushed, againA.applied], [0, 0]);
  } finally { await mock.close(); }
});

test('si falla la subida no se pierde nada y se reintenta; los datos locales no se tocan', async () => {
  const mock = await startMock(); try {
    const { A, B } = await twoDevices(mock);
    await A.ed.createProgram({ name: 'Pendiente', durationWeeks: 1, structure: 'fullbody' });
    mock.state.fail = { status: 500, times: 1 };
    await assert.rejects(() => A.engine.syncNow(), { code: 'HTTP_500' });
    assert.equal((await A.repo.list('programs')).length, 2);
    await A.engine.syncNow(); await B.engine.syncNow();                                                           // el reintento funciona
    assert.equal((await B.repo.list('programs')).length, 2);
    await B.engine.syncNow(); await A.ed.createProgram({ name: 'Otra', durationWeeks: 1, structure: 'fullbody' }); await A.engine.syncNow();
    mock.state.fail = { status: 500, times: 1 };                                                                  // B no tiene nada que subir: el fallo cae en la bajada
    await assert.rejects(() => B.engine.syncNow(), { code: 'HTTP_500' });
    assert.equal((await B.repo.list('programs')).length, 2);                                                       // el cursor no avanzó: no se pierde nada
    await B.engine.syncNow(); assert.deepEqual(await all(A.repo), await all(B.repo));
  } finally { await mock.close(); }
});

test('sin conexión: error claro y sin tocar los datos', async () => {
  const mock = await startMock(); const { A } = await twoDevices(mock); await mock.close();
  await A.ed.createProgram({ name: 'Offline', durationWeeks: 1, structure: 'fullbody' });
  await assert.rejects(() => A.engine.syncNow(), { code: 'OFFLINE' });
  assert.equal((await A.repo.list('programs')).length, 2);
});

test('registros inválidos de la nube se omiten y se informa; el resto se aplica', async () => {
  const mock = await startMock(); try {
    const { A, B } = await twoDevices(mock);
    const p = await A.ed.createProgram({ name: 'Buena', durationWeeks: 1, structure: 'fullbody' });
    await A.engine.syncNow();
    const uid = A.auth.session().user.id; const now = new Date().toISOString();
    mock.state.rows.set(`${uid}|programs|rota`, { id: 'rota', store: 'programs', owner_id: uid, data: { id: 'rota', name: 5 }, client_updated_at: now, deleted: false, server_updated_at: '2999-01-01T00:00:00.000000+00:00' });
    mock.state.rows.set(`${uid}|desconocida|x`, { id: 'x', store: 'desconocida', owner_id: uid, data: { id: 'x' }, client_updated_at: now, deleted: false, server_updated_at: '2999-01-01T00:00:00.000001+00:00' });
    const r = await B.engine.syncNow();
    assert.equal(r.skipped, 2); assert.ok(await B.repo.get('programs', p)); assert.equal(await B.repo.get('programs', 'rota'), null);
  } finally { await mock.close(); }
});

test('una copia importada vuelve a ofrecerse al servidor, que solo acepta lo más reciente', async () => {
  const mock = await startMock(); try {
    const { A } = await twoDevices(mock);
    await A.engine.resetPush(); const r = await A.engine.syncNow();
    assert.ok(r.pushed > 0);                                                                                      // vuelve a enviar todo...
    assert.equal(mock.state.rows.size, (await A.engine.summary()).cloud);                                          // ...pero sin duplicar filas
  } finally { await mock.close(); }
});

test('el repositorio avisa de los cambios locales y no de los aplicados desde la nube', async () => {
  const mock = await startMock(); try {
    const { A, B } = await twoDevices(mock);
    let local = 0, remote = 0; A.repo.onChange(() => local++); B.repo.onChange(() => remote++);
    await A.ed.createProgram({ name: 'Aviso', durationWeeks: 1, structure: 'fullbody' }); assert.ok(local > 0);
    await A.engine.syncNow(); await B.engine.syncNow(); assert.equal(remote, 0);
  } finally { await mock.close(); }
});
