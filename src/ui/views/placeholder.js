import { h } from '../dom.js';
export const placeholderView = (title, intro, phase, detail) => () =>
  h('div', {}, h('header', { class: 'page-head' }, h('h1', {}, title), h('p', {}, intro)),
    h('section', { class: 'empty' }, h('h2', {}, `Disponible en la ${phase}`), h('p', {}, detail)));
