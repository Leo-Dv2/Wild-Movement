// Acceso a Supabase por su API REST (sin librerías): inicio de sesión (GoTrue) y datos (PostgREST).
// Solo se usa la clave PÚBLICA del proyecto; la protección real son las reglas de acceso (RLS) de la base de datos.
import { AppError } from '../shared/errors.js';
import { readJson } from './storage.js';

const SESSION_KEY = 'wm-sync-session';

function explain(status, body, path) {
  const code = body?.error_code ?? body?.code ?? body?.error ?? '';
  const msg = body?.msg ?? body?.message ?? body?.error_description ?? '';
  if (status === 400 && /invalid_(credentials|grant)/.test(code + msg)) return 'Correo o contraseña incorrectos.';
  if (/email_not_confirmed/.test(code) || /not confirmed/i.test(msg)) return 'Confirma tu correo (te hemos enviado un enlace) antes de iniciar sesión.';
  if (/user_already_exists|already registered/i.test(code + msg)) return 'Ya existe una cuenta con ese correo. Inicia sesión.';
  if (/weak_password/.test(code)) return `La contraseña es demasiado débil. ${msg}`.trim();
  if (status === 422) return msg || 'Datos no válidos.';
  if (status === 429) return 'Demasiados intentos. Espera un momento y vuelve a probar.';
  if (status === 404 && path.startsWith('/rest/v1')) return 'Falta la tabla o la función en Supabase. Ejecuta el archivo supabase/schema.sql en su editor SQL.';
  if (status === 401 || status === 403) return msg || 'No autorizado.';
  if (status >= 500) return `El servidor de sincronización no responde (código ${status}). Si el proyecto lleva más de una semana sin actividad, puede estar pausado: reactívalo desde su panel de Supabase.`;
  return msg || `Error del servidor (${status}).`;
}

export class AuthClient {
  constructor({ url, anonKey, storage, fetchImpl = (...a) => globalThis.fetch(...a), now = () => Date.now() }) {
    this.base = String(url ?? '').replace(/\/+$/, ''); this.anonKey = anonKey; this.storage = storage; this.fetchImpl = fetchImpl; this.now = now;
  }
  _headers(token) { const h = { 'Content-Type': 'application/json', apikey: this.anonKey }; if (token) h.Authorization = `Bearer ${token}`; return h; }

  async _req(path, { method = 'GET', body, token, headers = {}, withHeaders = false } = {}) {
    let res;
    try { res = await this.fetchImpl(this.base + path, { method, headers: { ...this._headers(token), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) }); }
    catch { throw new AppError('OFFLINE', 'No hay conexión con el servidor de sincronización.'); }
    const text = await res.text(); let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { /* respuesta no JSON */ }
    if (!res.ok) throw new AppError(`HTTP_${res.status}`, explain(res.status, json, path), [json?.code ?? json?.error_code ?? '', json?.message ?? json?.msg ?? ''].filter(Boolean));
    return withHeaders ? { json, headers: res.headers } : json;
  }

  session() { return readJson(this.storage, SESSION_KEY); }
  _store(r) {
    const s = { access_token: r.access_token, refresh_token: r.refresh_token, expires_at: r.expires_at ?? Math.floor(this.now() / 1000) + (r.expires_in ?? 3600), user: { id: r.user?.id, email: r.user?.email } };
    this.storage.setItem(SESSION_KEY, JSON.stringify(s)); return s;
  }
  clear() { this.storage.removeItem(SESSION_KEY); }

  async signUp(email, password) {
    const r = await this._req('/auth/v1/signup', { method: 'POST', body: { email, password } });
    if (r?.access_token) { this._store(r); return { confirmed: true }; }
    return { confirmed: false };
  }
  async signIn(email, password) {
    const r = await this._req('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } });
    return this._store(r);
  }
  async signOut() { this.clear(); }

  async refresh() {
    const s = this.session(); if (!s?.refresh_token) throw new AppError('AUTH', 'No hay sesión iniciada.');
    try { return this._store(await this._req('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: s.refresh_token } })); }
    catch (e) { if (e.code === 'OFFLINE') throw e; this.clear(); throw new AppError('AUTH', 'La sesión ha caducado. Inicia sesión de nuevo.'); }
  }
  async accessToken() {
    let s = this.session(); if (!s) throw new AppError('AUTH', 'No hay sesión iniciada.');
    if (s.expires_at * 1000 - this.now() < 60000) s = await this.refresh();
    return s.access_token;
  }
  /** Petición con la sesión del usuario; si el servidor responde 401 renueva el token una vez y reintenta. */
  async authed(path, opts = {}) {
    try { return await this._req(path, { ...opts, token: await this.accessToken() }); }
    catch (e) {
      if (e.code !== 'HTTP_401') throw e;
      const s = await this.refresh();
      return this._req(path, { ...opts, token: s.access_token });
    }
  }
}

/** Origen remoto que usa el motor de sincronización. */
export class SupabaseRemote {
  constructor(auth) { this.auth = auth; }
  userId() { return this.auth.session()?.user?.id ?? null; }
  async push(rows) { return Number(await this.auth.authed('/rest/v1/rpc/sync_push', { method: 'POST', body: { rows } })); }
  async pull({ cursor, limit = 500 }) {
    const q = new URLSearchParams({ select: 'id,store,data,client_updated_at,server_updated_at,deleted', order: 'server_updated_at.asc', limit: String(limit) });
    if (cursor) q.set('server_updated_at', `gte.${cursor}`);
    return (await this.auth.authed(`/rest/v1/records?${q}`)) ?? [];
  }
  async count() {
    const { headers } = await this.auth.authed('/rest/v1/records?select=id', { headers: { Prefer: 'count=exact', Range: '0-0' }, withHeaders: true });
    const m = /\/(\d+)$/.exec(headers.get('content-range') ?? ''); return m ? Number(m[1]) : 0;
  }
}
