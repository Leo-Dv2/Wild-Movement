import { h } from '../dom.js';
import { chevronMeter } from '../chevrons.js';
import { summarizePrograms } from '../../services/program-service.js';

export async function homeView({ repo }) {
  const programs = (await summarizePrograms(repo)).filter((p) => p.status === 'active');
  const head = h('header', { class: 'page-head' }, h('h1', {}, 'Inicio'),
    h('p', {}, programs.length ? 'Tu programación en curso.' : 'Tu panel de entrenamiento.'));
  if (!programs.length) {
    return h('div', {}, head, h('section', { class: 'empty' },
      h('h2', {}, 'Todavía no hay programas'),
      h('p', {}, 'Trae tu programación y tus registros desde la app antigua. Los programas nuevos se crearán en la Fase 3.'),
      h('a', { class: 'btn primary', href: '#/ajustes' }, 'Importar mis datos')));
  }
  return h('div', {}, head, h('div', { class: 'stack' }, programs.map((p) =>
    h('section', { class: 'card active' },
      h('h2', {}, p.name),
      h('p', { class: 'muted' }, `Semana ${p.currentWeek} de ${p.durationWeeks}`),
      h('div', { style: 'margin-top:12px' }, chevronMeter(p.currentWeek, p.durationWeeks)),
      h('p', { class: 'hint', style: 'margin-top:12px' }, `${p.sessionsPerWeek} sesiones por semana · ${p.logs} entrenamientos registrados`)))));
}
