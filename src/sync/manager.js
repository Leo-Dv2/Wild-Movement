// Gestor de sincronización: configuración del proyecto, sesión y cuándo sincronizar (al abrir, al volver a la app,
// al recuperar conexión, tras cada cambio y cada 5 minutos). La app sigue funcionando igual sin conexión.
import { AuthClient, SupabaseRemote } from './supabase.js';
import { SyncEngine } from './engine.js';
import { browserStorage, readJson } from './storage.js';
import { AppError } from '../shared/errors.js';

const CONFIG_KEY = 'wm-sync-config';
const DEBOUNCE_MS = 3000, TIMER_MS = 5 * 60 * 1000;

export class SyncManager {
  constructor({ repo, storage = browserStorage(), fetchImpl } = {}) {
    this.repo = repo; this.storage = storage; this.fetchImpl = fetchImpl;
    this.listeners = new Set(); this.runtime = { state: 'idle', error: null }; this.running = null; this.rerun = false; this.needsReset = false; this.started = false; this.timer = null;
  }

  // ---------- configuración y sesión ----------
  getConfig() { const c = readJson(this.storage, CONFIG_KEY) ?? {}; return { url: c.url ?? '', anonKey: c.anonKey ?? '' }; }
  isConfigured() { const c = this.getConfig(); return !!(c.url && c.anonKey); }
  setConfig({ url, anonKey }) {
    url = String(url ?? '').trim().replace(/\/+$/, ''); anonKey = String(anonKey ?? '').trim();
    if (!/^https:\/\/\S+$/i.test(url) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(url)) throw new AppError('VALIDATION', 'La URL debe empezar por https:// (la del proyecto de Supabase).');
    if (anonKey.length < 20 || /\s/.test(anonKey)) throw new AppError('VALIDATION', 'La clave pública parece incompleta. Cópiala entera desde el panel de Supabase.');
    this.storage.setItem(CONFIG_KEY, JSON.stringify({ url, anonKey })); this._emit({ type: 'status' });
  }
  async clearConfig() { await this.unlink(); this.storage.removeItem(CONFIG_KEY); this._emit({ type: 'status' }); }

  _auth() { const c = this.getConfig(); return c.url && c.anonKey ? new AuthClient({ ...c, storage: this.storage, fetchImpl: this.fetchImpl }) : null; }
  _engine() { const a = this._auth(); return a ? new SyncEngine({ repo: this.repo, remote: new SupabaseRemote(a) }) : null; }
  _need() { const e = this._engine(); if (!e) throw new AppError('CONFIG', 'Falta configurar el proyecto de Supabase.'); return e; }
  session() { return this._auth()?.session() ?? null; }

  async signIn(email, password) { const a = this._auth(); if (!a) throw new AppError('CONFIG', 'Falta configurar el proyecto de Supabase.'); const s = await a.signIn(String(email).trim(), password); this._emit({ type: 'status' }); return s; }
  async signUp(email, password) { const a = this._auth(); if (!a) throw new AppError('CONFIG', 'Falta configurar el proyecto de Supabase.'); const r = await a.signUp(String(email).trim(), password); this._emit({ type: 'status' }); return r; }
  async signOut() { this._auth()?.clear(); this._emit({ type: 'status' }); }
  /** Cierra la sesión y olvida la unión de este dispositivo (los datos locales no se tocan). */
  async unlink() { await this.signOut(); await this.repo.setMeta('syncState', null); this._emit({ type: 'status' }); }

  // ---------- estado ----------
  async status() {
    if (!this.isConfigured()) return { state: 'off' };
    const s = this.session(); if (!s) return { state: 'login' };
    const engine = this._engine(); const st = await engine.state();
    const base = { email: s.user?.email, lastSyncAt: st?.lastSyncAt ?? null };
    if (!(await engine.isLinked())) return { ...base, state: 'link' };
    return { ...base, state: this.runtime.state, error: this.runtime.error };
  }
  subscribe(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  _emit(ev) { for (const f of this.listeners) { try { f(ev); } catch { /* ignora errores de oyentes */ } } }
  _set(state, error = null) { this.runtime = { state, error }; this._emit({ type: 'status' }); }

  // ---------- acciones ----------
  summary() { return this._need().summary(); }
  async uploadAll() { const r = await this._need().uploadAll(); this._set('idle'); return r; }
  async replaceFromCloud() { const r = await this._need().replaceFromCloud(); this._set('idle'); return r; }

  /** Una sincronización a la vez; si llegan cambios mientras tanto, se repite al terminar. */
  async syncNow({ auto = false } = {}) {
    if (this.running) { this.rerun = true; return this.running; }
    this.running = (async () => {
      try {
        const engine = this._engine();
        if (!engine || !this.session() || !(await engine.isLinked())) return null;
        this._set('syncing');
        if (this.needsReset) { await engine.resetPush(); this.needsReset = false; }
        const r = await engine.syncNow(); this._set('idle');
        if (r.applied > 0) this._emit({ type: 'applied', applied: r.applied });
        return r;
      } catch (e) {
        this._set('error', e.message);
        if (!auto) throw e;
        return null;
      } finally {
        this.running = null;
        if (this.rerun) { this.rerun = false; this._schedule(500); }
      }
    })();
    return this.running;
  }

  _schedule(ms = DEBOUNCE_MS) { clearTimeout(this.timer); this.timer = setTimeout(() => this.syncNow({ auto: true }), ms); }

  /** Activa la sincronización automática. Seguro llamarlo aunque no haya configuración: no hace nada hasta que exista. */
  start() {
    if (this.started) return; this.started = true;
    this.repo.onChange((type) => { if (type === 'replace') this.needsReset = true; this._schedule(); });
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') this._schedule(300); });
    if (typeof window !== 'undefined') window.addEventListener('online', () => this._schedule(500));
    this.interval = setInterval(() => { if (typeof document === 'undefined' || document.visibilityState === 'visible') this.syncNow({ auto: true }); }, TIMER_MS);
    this._schedule(800);
  }

  // ---------- diagnóstico ----------
  async diagnose() {
    const out = []; const add = (name, ok, detail) => out.push({ name, ok, detail });
    const c = this.getConfig();
    add('Configuración', !!(c.url && c.anonKey), c.url ? `Proyecto: ${c.url}` : 'Falta la URL o la clave pública.');
    if (!(c.url && c.anonKey)) return out;
    const auth = this._auth(), remote = new SupabaseRemote(auth);
    try { await auth._req('/auth/v1/health'); add('Servidor de Supabase', true, 'Responde correctamente.'); } catch (e) { add('Servidor de Supabase', false, e.message); return out; }
    const s = auth.session();
    if (!s) { add('Sesión', false, 'No has iniciado sesión.'); return out; }
    try { await auth.authed('/auth/v1/user'); add('Sesión', true, `Iniciada como ${s.user?.email}.`); } catch (e) { add('Sesión', false, e.message); return out; }
    try { const n = await remote.count(); add('Tabla «records»', true, `Accesible (${n} registros en la nube).`); } catch (e) { add('Tabla «records»', false, e.message); return out; }
    try { await remote.push([]); add('Función «sync_push»', true, 'Disponible.'); } catch (e) { add('Función «sync_push»', false, e.message); return out; }
    add('Unión de este dispositivo', await this._engine().isLinked(), (await this._engine().isLinked()) ? 'Unido a esta cuenta.' : 'Falta la primera unión (subir o sustituir).');
    return out;
  }
}
