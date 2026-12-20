// Servidor simulado de Supabase (subconjunto de GoTrue + PostgREST) para probar la sincronización sin red.
// Reproduce las reglas del script supabase/schema.sql: cada usuario solo ve sus filas y sync_push solo acepta cambios más recientes.
import http from 'node:http';
import { randomUUID } from 'node:crypto';

export async function startMock({ port = 0, autoConfirm = true } = {}) {
  const st = { users: new Map(), access: new Map(), refresh: new Map(), rows: new Map(), counter: 0, autoConfirm, fail: null, requests: [], accessTtl: 3600 };
  const ts = () => { st.counter++; const d = new Date(Date.now()); return d.toISOString().replace(/\.(\d{3})Z$/, (_, ms) => `.${ms}${String(st.counter % 1000).padStart(3, '0')}+00:00`); };
  const issue = (u) => {
    const at = 'at-' + randomUUID(), rt = 'rt-' + randomUUID(), exp = Math.floor(Date.now() / 1000) + st.accessTtl;
    st.access.set(at, { userId: u.id, exp }); st.refresh.set(rt, u.id);
    return { access_token: at, token_type: 'bearer', expires_in: st.accessTtl, expires_at: exp, refresh_token: rt, user: { id: u.id, email: u.email } };
  };
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'apikey, authorization, content-type, prefer, range, x-client-info', 'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE,OPTIONS', 'Access-Control-Expose-Headers': 'content-range' };
  const send = (res, code, body, extra = {}) => { res.writeHead(code, { 'Content-Type': 'application/json', ...cors, ...extra }); res.end(body === undefined ? '' : JSON.stringify(body)); };
  const auth = (req) => { const t = (req.headers.authorization ?? '').replace(/^Bearer /, ''); const a = st.access.get(t); return a && a.exp * 1000 > Date.now() ? a.userId : null; };

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x'); const path = url.pathname;
    let raw = ''; for await (const c of req) raw += c; const body = raw ? JSON.parse(raw) : {};
    st.requests.push(`${req.method} ${path}`);
    if (req.method === 'OPTIONS') return send(res, 204);
    if (st.fail) { const f = st.fail; if (f.times-- > 0) { if (f.times <= 0) st.fail = null; return send(res, f.status, { message: 'fallo simulado' }); } st.fail = null; }
    if (!req.headers.apikey) return send(res, 401, { message: 'No API key found in request' });

    if (path === '/auth/v1/health') return send(res, 200, { name: 'GoTrue' });
    if (path === '/auth/v1/signup' && req.method === 'POST') {
      if (st.users.has(body.email)) return send(res, 422, { error_code: 'user_already_exists', msg: 'User already registered' });
      if (String(body.password ?? '').length < 6) return send(res, 422, { error_code: 'weak_password', msg: 'Password should be at least 6 characters.' });
      const u = { id: randomUUID(), email: body.email, password: body.password, confirmed: st.autoConfirm }; st.users.set(u.email, u);
      return send(res, 200, st.autoConfirm ? issue(u) : { id: u.id, email: u.email, confirmation_sent_at: new Date().toISOString() });
    }
    if (path === '/auth/v1/token' && req.method === 'POST') {
      if (url.searchParams.get('grant_type') === 'password') {
        const u = st.users.get(body.email);
        if (!u || u.password !== body.password) return send(res, 400, { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
        if (!u.confirmed) return send(res, 400, { code: 400, error_code: 'email_not_confirmed', msg: 'Email not confirmed' });
        return send(res, 200, issue(u));
      }
      const uid = st.refresh.get(body.refresh_token); const u = [...st.users.values()].find((x) => x.id === uid);
      if (!u) return send(res, 400, { code: 400, error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' });
      st.refresh.delete(body.refresh_token); return send(res, 200, issue(u));
    }
    if (path === '/auth/v1/user') { const uid = auth(req); return uid ? send(res, 200, { id: uid }) : send(res, 401, { msg: 'invalid JWT' }); }

    if (path.startsWith('/rest/v1/')) {
      const uid = auth(req); if (!uid) return send(res, 401, { code: 'PGRST301', message: 'JWT expired' });
      if (path === '/rest/v1/rpc/sync_push' && req.method === 'POST') {
        let n = 0;
        for (const r of body.rows ?? []) {
          const key = `${uid}|${r.store}|${r.id}`; const cur = st.rows.get(key);
          if (!cur || Date.parse(cur.client_updated_at) < Date.parse(r.client_updated_at)) {
            st.rows.set(key, { id: r.id, store: r.store, owner_id: uid, data: r.data, client_updated_at: r.client_updated_at, deleted: !!r.deleted, server_updated_at: ts() }); n++;
          }
        }
        return send(res, 200, n);
      }
      if (path === '/rest/v1/records' && req.method === 'GET') {
        let rows = [...st.rows.values()].filter((r) => r.owner_id === uid);
        const f = url.searchParams.get('server_updated_at'); if (f?.startsWith('gte.')) rows = rows.filter((r) => r.server_updated_at >= f.slice(4));
        rows.sort((a, b) => (a.server_updated_at < b.server_updated_at ? -1 : 1));
        const total = rows.length; const limit = Number(url.searchParams.get('limit') ?? 1000);
        if (req.headers.prefer?.includes('count=exact')) return send(res, 206, rows.slice(0, 1).map(({ id }) => ({ id })), { 'Content-Range': total ? `0-0/${total}` : '*/0' });
        return send(res, 200, rows.slice(0, limit).map(({ owner_id, ...r }) => r));
      }
      return send(res, 404, { code: 'PGRST202', message: 'no encontrado' });
    }
    return send(res, 404, { message: 'ruta desconocida' });
  });
  await new Promise((r) => server.listen(port, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}`;
  return { url, state: st, close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }) };
}

if (process.argv[1]?.endsWith('mock-supabase.mjs')) {
  const m = await startMock({ port: Number(process.argv[2] ?? 54321) });
  console.log('Supabase simulado en', m.url);
}
