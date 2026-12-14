import { h } from '../dom.js';
import { summarizePrograms } from '../../services/program-service.js';
import * as A from '../program-actions.js';
import { programDetailView } from './program-detail.js';
import { weekEditorView } from './week-editor.js';

const STATUS = { active: 'Activo', draft: 'Borrador', archived: 'Archivado' };
const go = (id) => { if (id) location.hash = `#/programas/${id}`; };

/** Enruta #/programas, #/programas/<id> y #/programas/<id>/semana/<n>. */
export function programsView(ctx) {
  const [id, , n] = ctx.params;
  if (id && n) return weekEditorView(ctx, id, Number(n));
  if (id) return programDetailView(ctx, id);
  return programListView(ctx);
}

const btn = (label, onclick, cls = '') => h('button', { class: `btn sm ${cls}`, type: 'button', onclick }, label);

async function programListView(ctx) {
  const rows = await summarizePrograms(ctx.repo);
  const programs = rows.filter((r) => !r.isTemplate), templates = rows.filter((r) => r.isTemplate);
  const head = h('header', { class: 'page-head' }, h('h1', {}, 'Programas'),
    h('p', {}, 'Diseña tus planificaciones por bloques, semanas y sesiones.'),
    h('div', { class: 'actions', style: 'margin-top:8px' }, h('button', { class: 'btn primary', type: 'button', onclick: async () => go(await A.newProgram(ctx)) }, 'Nuevo programa'),
      h('a', { class: 'btn', href: '#/biblioteca' }, 'Biblioteca de ejercicios')));

  const programCard = (p) => h('section', { class: `card ${p.status === 'active' ? 'active' : ''}` },
    h('div', { class: 'card-head' }, h('h2', {}, p.name), h('span', { class: `badge ${p.status === 'active' ? 'on' : ''}` }, STATUS[p.status])),
    h('dl', { class: 'facts', style: 'margin-top:12px' },
      h('dt', {}, 'Duración'), h('dd', {}, `${p.durationWeeks} semanas`),
      h('dt', {}, 'Sesiones por semana'), h('dd', {}, String(p.sessionsPerWeek)),
      h('dt', {}, 'Entrenamientos registrados'), h('dd', {}, String(p.logs))),
    h('div', { class: 'actions' },
      h('a', { class: 'btn sm primary', href: `#/programas/${p.id}` }, 'Abrir'),
      btn('Duplicar', () => A.duplicate(ctx, p)),
      btn('Plantilla', () => A.makeTemplate(ctx, p)),
      btn(p.status === 'archived' ? 'Reactivar' : 'Archivar', () => A.toggleArchive(ctx, p)),
      btn('Eliminar', () => A.remove(ctx, p), 'danger')));

  const templateCard = (p) => h('section', { class: 'card' },
    h('div', { class: 'card-head' }, h('h2', {}, p.name), h('span', { class: 'badge' }, 'Plantilla')),
    h('p', { class: 'hint', style: 'margin-top:8px' }, `${p.durationWeeks} semanas · ${p.sessionsPerWeek} sesiones por semana`),
    h('div', { class: 'actions' },
      btn('Usar plantilla', async () => go(await A.useTemplate(ctx, p)), 'primary'),
      h('a', { class: 'btn sm', href: `#/programas/${p.id}` }, 'Editar'),
      btn('Duplicar', () => A.duplicate(ctx, p)),
      btn('Eliminar', () => A.remove(ctx, p), 'danger')));

  return h('div', {}, head,
    programs.length ? h('div', { class: 'stack' }, programs.map(programCard))
      : h('section', { class: 'empty' }, h('h2', {}, 'Sin programas'),
        h('p', {}, 'Crea uno nuevo o importa tus datos de la app antigua desde Ajustes.'),
        h('a', { class: 'btn', href: '#/ajustes' }, 'Ir a Ajustes')),
    templates.length ? h('div', { class: 'stack', style: 'margin-top:28px' }, h('h2', {}, 'Plantillas'), templates.map(templateCard)) : null);
}
