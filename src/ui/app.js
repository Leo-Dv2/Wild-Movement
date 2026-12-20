import { h } from './dom.js';
import { icon } from './icons.js';
import { logo } from './logo.js';
import { homeView } from './views/home.js';
import { programsView } from './views/programs.js';
import { settingsView } from './views/settings.js';
import { libraryView } from './views/library.js';
import { trainView } from './views/train.js';
import { placeholderView } from './views/placeholder.js';

const ROUTES = [
  { id: 'inicio', label: 'Inicio', view: homeView },
  { id: 'programas', label: 'Programas', view: programsView },
  { id: 'entrenar', label: 'Entrenar', view: trainView },
  { id: 'estadisticas', label: 'Estadísticas', view: placeholderView('Estadísticas', 'Tu evolución de un vistazo.', 'Fase 6',
    'Volumen por músculo, cargas, 1RM estimado, cumplimiento y marcas personales, con gráficos y filtros.') },
  { id: 'ajustes', label: 'Ajustes', view: settingsView },
  { id: 'biblioteca', label: 'Biblioteca', view: libraryView, hidden: true, parent: 'programas' }, // sin pestaña propia
];

export function startApp(base) {
  const app = document.getElementById('app');
  const view = h('main', { id: 'view', tabindex: '-1' });
  const links = () => ROUTES.filter((r) => !r.hidden).map((r) => h('a', { class: 'nav-link', href: `#/${r.id}`, 'data-route': r.id }, icon(r.id), h('span', {}, r.label)));
  const sidebar = h('aside', { class: 'sidebar' }, logo({ full: true }), h('nav', { 'aria-label': 'Principal' }, links()));
  const tabbar = h('nav', { class: 'tabbar', 'aria-label': 'Principal' }, links());
  app.replaceChildren(h('header', { class: 'topbar' }, logo()), sidebar, view, tabbar);

  let token = 0;
  async function render(moveFocus = true) {
    const [id, ...params] = (location.hash.replace(/^#\//, '') || 'inicio').split('/');
    const route = ROUTES.find((r) => r.id === id) ?? ROUTES[0];
    const mine = ++token;
    document.querySelectorAll('[data-route]').forEach((a) => (a.dataset.route === (route.parent ?? route.id) ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
    document.title = `${route.label} · Wild Movement Training`;
    try {
      const node = await route.view({ ...base, params, rerender: () => render(false) });
      if (mine !== token) return; // llegó otra navegación mientras cargaba
      view.replaceChildren(node);
    } catch (e) {
      view.replaceChildren(h('div', { class: 'msg err', role: 'alert' }, `No se pudo mostrar esta pantalla: ${e.message}`));
    }
    if (moveFocus) { view.focus({ preventScroll: true }); window.scrollTo(0, 0); }
  }
  // Cambios recibidos de otro dispositivo: se repinta la pantalla, pero nunca mientras se escribe o hay un diálogo abierto
  let pendingRefresh = false;
  const tryRefresh = () => {
    if (!pendingRefresh) return;
    const a = document.activeElement;
    if ((a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) || document.querySelector('dialog[open]')) return;
    pendingRefresh = false; render(false);
  };
  base.sync?.subscribe((ev) => { if (ev.type === 'applied') { pendingRefresh = true; tryRefresh(); } });
  document.addEventListener('focusout', () => setTimeout(tryRefresh, 400));
  window.addEventListener('hashchange', () => render());
  render();
}
