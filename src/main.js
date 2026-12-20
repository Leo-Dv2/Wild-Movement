import { openRepository } from './data/index.js';
import { createLocalSession } from './auth/session.js';
import { normalizeLibrary } from './services/normalize-service.js';
import { applyTheme } from './ui/theme.js';
import { startApp } from './ui/app.js';
import { SyncManager } from './sync/manager.js';
import { h, toast } from './ui/dom.js';

applyTheme();

async function boot() {
  const repo = await openRepository();
  const session = await createLocalSession(repo);
  try {
    const n = await normalizeLibrary(repo);
    if (n) toast(`Biblioteca actualizada a las nuevas categorías (${n} ejercicio${n > 1 ? 's' : ''}).`);
  } catch (e) { console.warn('No se pudo actualizar la biblioteca', e); }
  navigator.storage?.persist?.().catch(() => {}); // pide que el navegador no borre los datos locales
  const sync = new SyncManager({ repo });
  startApp({ repo, session, sync });
  sync.start();
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

window.addEventListener('unhandledrejection', (e) => toast(e.reason?.message || 'Algo ha fallado.', 'err'));

boot().catch((e) => {
  document.getElementById('app').replaceChildren(h('main', { style: 'padding:24px;max-width:560px;margin:auto' },
    h('h1', {}, 'No se pudo iniciar la app'),
    h('p', { style: 'margin:12px 0' }, e.message || 'Error desconocido al abrir los datos locales.'),
    h('p', { class: 'hint' }, 'Tus datos no se han modificado. Prueba a recargar; si usas navegación privada, el almacenamiento local puede estar desactivado.'),
    h('button', { class: 'btn primary', style: 'margin-top:16px', onclick: () => location.reload() }, 'Recargar')));
});
