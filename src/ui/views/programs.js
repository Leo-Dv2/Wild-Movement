import { h } from '../dom.js';
import { summarizePrograms } from '../../services/program-service.js';

const STATUS = { active: 'Activo', draft: 'Borrador', archived: 'Archivado' };

export async function programsView({ repo }) {
  const rows = await summarizePrograms(repo);
  const head = h('header', { class: 'page-head' }, h('h1', {}, 'Programas'),
    h('p', {}, 'Aquí verás tus planificaciones. Crear y editar programas, bloques y semanas llega en la Fase 3.'));
  if (!rows.length) return h('div', {}, head, h('section', { class: 'empty' }, h('h2', {}, 'Sin programas'),
    h('p', {}, 'Importa tus datos de la app antigua desde Ajustes para verlos aquí.'),
    h('a', { class: 'btn primary', href: '#/ajustes' }, 'Ir a Ajustes')));
  return h('div', {}, head, h('div', { class: 'stack' }, rows.map((p) =>
    h('section', { class: `card ${p.status === 'active' ? 'active' : ''}` },
      h('div', { class: 'row', style: 'justify-content:space-between' }, h('h2', {}, p.name),
        h('span', { class: `badge ${p.status === 'active' ? 'on' : ''}` }, STATUS[p.status])),
      h('dl', { class: 'facts', style: 'margin-top:12px' },
        h('dt', {}, 'Duración'), h('dd', {}, `${p.durationWeeks} semanas`),
        h('dt', {}, 'Sesiones por semana'), h('dd', {}, String(p.sessionsPerWeek)),
        h('dt', {}, 'Entrenamientos registrados'), h('dd', {}, String(p.logs)))))));
}
