import { h, toast, confirmDialog, downloadText } from '../dom.js';
import { act } from '../actions.js';
import { createBackup, backupFileName } from '../../services/backup-service.js';

const when = (iso) => (iso ? new Date(iso).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : 'nunca');
const input = (id, label, props = {}) => h('div', { class: 'field' }, h('label', { for: id }, label), h('input', { id, type: 'text', autocomplete: 'off', ...props }));

/** Tarjeta «Sincronización» de Ajustes: configurar, iniciar sesión, primera unión y estado. */
export async function syncCard(ctx) {
  const sync = ctx.sync;
  if (!sync) return null;
  const st = await sync.status();
  const card = h('section', { class: 'card', id: 'sync-card' }, h('h2', {}, 'Sincronización entre dispositivos'));
  const fail = (e) => toast(e.message || 'No se pudo completar la acción.', 'err');
  const go = (fn, ok) => async () => { try { await fn(); if (ok) toast(ok); await ctx.rerender(); } catch (e) { fail(e); await ctx.rerender(); } };

  if (st.state === 'off') {
    const cfg = sync.getConfig();
    card.append(h('p', { class: 'hint' }, 'Mantiene tus datos iguales en el móvil y en el ordenador usando un proyecto gratuito de Supabase. Sigue la guía GUIA-SINCRONIZACION.md y copia aquí los dos datos de tu proyecto. Se guardan solo en este dispositivo.'),
      h('div', { class: 'stack', style: 'margin-top:12px' }, input('sy-url', 'URL del proyecto', { value: cfg.url, placeholder: 'https://xxxx.supabase.co', inputmode: 'url' }),
        input('sy-key', 'Clave pública (anon / publishable)', { value: cfg.anonKey, placeholder: 'Cópiala entera' }),
        h('div', { class: 'actions' }, h('button', { class: 'btn primary', type: 'button', onclick: go(() => sync.setConfig({ url: document.getElementById('sy-url').value, anonKey: document.getElementById('sy-key').value }), 'Configuración guardada.') }, 'Guardar configuración'))));
    return card;
  }

  if (st.state === 'login') {
    card.append(h('p', { class: 'hint' }, 'Inicia sesión con tu cuenta (o crea una la primera vez). Usa el mismo correo y contraseña en todos tus dispositivos.'),
      h('div', { class: 'stack', style: 'margin-top:12px' },
        input('sy-mail', 'Correo', { type: 'email', autocomplete: 'email', inputmode: 'email' }), input('sy-pass', 'Contraseña (mínimo 6 caracteres)', { type: 'password', autocomplete: 'current-password' }),
        h('div', { class: 'actions' },
          h('button', { class: 'btn primary', type: 'button', onclick: go(() => sync.signIn(document.getElementById('sy-mail').value, document.getElementById('sy-pass').value), 'Sesión iniciada.') }, 'Iniciar sesión'),
          h('button', { class: 'btn', type: 'button', onclick: async () => {
            try { const r = await sync.signUp(document.getElementById('sy-mail').value, document.getElementById('sy-pass').value); toast(r.confirmed ? 'Cuenta creada.' : 'Cuenta creada. Revisa tu correo para confirmarla y luego inicia sesión.'); await ctx.rerender(); } catch (e) { fail(e); }
          } }, 'Crear cuenta'),
          h('button', { class: 'btn sm ghost', type: 'button', onclick: async () => { await sync.clearConfig(); await ctx.rerender(); } }, 'Cambiar proyecto'))));
    return card;
  }

  const diagBox = h('div', { class: 'stack', style: 'margin-top:12px', 'aria-live': 'polite' });
  const diagBtn = h('button', { class: 'btn sm', type: 'button', onclick: async () => {
    diagBox.replaceChildren(h('p', { class: 'hint' }, 'Comprobando…'));
    const res = await sync.diagnose();
    diagBox.replaceChildren(...res.map((d) => h('div', { class: `msg ${d.ok ? '' : 'err'}` }, h('strong', {}, `${d.ok ? '✓' : '✗'} ${d.name}`), h('div', {}, d.detail))));
  } }, 'Diagnóstico');
  const logout = h('button', { class: 'btn sm', type: 'button', onclick: go(() => sync.signOut(), 'Sesión cerrada.') }, 'Cerrar sesión');

  if (st.state === 'link') {
    let sum = null, err = null;
    try { sum = await sync.summary(); } catch (e) { err = e; }
    const backup = async () => downloadText(backupFileName(), JSON.stringify(await createBackup(ctx.repo), null, 1));
    card.append(h('p', {}, `Sesión iniciada como ${st.email}.`),
      h('p', { class: 'hint' }, 'Falta la primera unión de este dispositivo con tu cuenta. Elige con cuidado: no se pueden mezclar los datos de dos dispositivos.'),
      err ? h('div', { class: 'msg err', role: 'alert' }, err.message) : h('dl', { class: 'facts', style: 'margin:12px 0' }, h('dt', {}, 'Registros en este dispositivo'), h('dd', {}, String(sum.local)), h('dt', {}, 'Registros en la nube'), h('dd', {}, String(sum.cloud))),
      !err && sum.cloud === 0 ? h('div', { class: 'stack' }, h('p', { class: 'hint' }, 'La nube está vacía: usa este dispositivo si es el que tiene tus datos buenos (tu dispositivo principal).'),
        h('div', { class: 'actions' }, h('button', { class: 'btn primary', type: 'button', onclick: async () => {
          const ok = await confirmDialog({ title: 'Subir mis datos', confirmLabel: 'Subir', body: h('p', {}, `Se subirán ${sum.local} registros a tu cuenta y se descargará una copia de seguridad antes.`) });
          if (ok) go(async () => { await backup(); const r = await sync.uploadAll(); toast(`${r.pushed} registros subidos.`); })();
        } }, 'Subir mis datos (dispositivo principal)')))
        : !err ? h('div', { class: 'stack' }, h('p', { class: 'hint' }, 'La nube ya tiene datos de otro dispositivo. Este dispositivo los descargará y sustituirá los suyos.'),
          h('div', { class: 'actions' }, h('button', { class: 'btn danger', type: 'button', onclick: async () => {
            const ok = await confirmDialog({ title: 'Sustituir mis datos por los de la nube', confirmLabel: 'Sustituir', danger: true,
              body: h('div', { class: 'stack' }, h('p', {}, `Se descargará primero una copia de los ${sum.local} registros de este dispositivo y después se sustituirán por los ${sum.cloud} de la nube.`), h('p', { class: 'hint' }, 'Si te equivocas, puedes volver atrás con «Deshacer última importación». La app se recargará al terminar.')) });
            if (!ok) return;
            try { await backup(); await sync.replaceFromCloud(); toast('Datos descargados. Recargando…'); setTimeout(() => location.reload(), 900); } catch (e) { fail(e); }
          } }, 'Sustituir mis datos por los de la nube'))) : null,
      h('div', { class: 'actions', style: 'margin-top:12px' }, diagBtn, logout), diagBox);
    return card;
  }

  // unido: estado y acciones
  const label = st.state === 'syncing' ? 'Sincronizando…' : st.state === 'error' ? `Error: ${st.error}` : `Sincronizada · última vez ${when(st.lastSyncAt)}`;
  const statusEl = h('p', { class: `status ${st.state === 'error' ? 'err' : st.state === 'idle' ? 'ok' : ''}`, 'aria-live': 'polite' }, label);
  const off = sync.subscribe(async () => { if (!document.body.contains(statusEl)) { off(); return; } const s = await sync.status(); statusEl.textContent = s.state === 'syncing' ? 'Sincronizando…' : s.state === 'error' ? `Error: ${s.error}` : `Sincronizada · última vez ${when(s.lastSyncAt)}`; statusEl.className = `status ${s.state === 'error' ? 'err' : s.state === 'idle' ? 'ok' : ''}`; });
  card.append(h('p', {}, `Cuenta: ${st.email}`), statusEl,
    h('p', { class: 'hint' }, 'Se sincroniza al abrir la app, al volver a ella, tras cada cambio y cada 5 minutos. Sin conexión sigues trabajando y se envía al recuperarla.'),
    h('div', { class: 'actions' },
      h('button', { class: 'btn primary', type: 'button', onclick: async () => { try { const r = await sync.syncNow(); toast(`Sincronizado: ${r?.pushed ?? 0} enviados, ${r?.applied ?? 0} recibidos.`); await ctx.rerender(); } catch (e) { fail(e); await ctx.rerender(); } } }, 'Sincronizar ahora'),
      diagBtn, logout,
      h('button', { class: 'btn sm danger', type: 'button', onclick: async () => {
        const ok = await confirmDialog({ title: 'Desvincular este dispositivo', confirmLabel: 'Desvincular', danger: true, body: h('p', {}, 'Se cierra la sesión y este dispositivo deja de sincronizarse. Tus datos locales y los de la nube no se borran.') });
        if (ok) go(() => sync.unlink(), 'Dispositivo desvinculado.')();
      } }, 'Desvincular')),
    diagBox);
  return card;
}
