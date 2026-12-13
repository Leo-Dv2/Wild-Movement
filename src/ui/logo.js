import { h } from './dom.js';
export const logo = ({ full = false } = {}) =>
  h('a', { class: 'logo', href: '#/inicio', 'aria-label': 'Wild Movement Training — Inicio' },
    h('span', { class: 'paw', 'aria-hidden': 'true' }),
    h('span', { class: 'word', 'aria-hidden': 'true' },
      h('span', { class: 'wild' }, 'Wild'), h('span', { class: 'movement' }, 'Movement'), full ? h('small', {}, 'Training.') : null));
