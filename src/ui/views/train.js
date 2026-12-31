import { h, toast } from '../dom.js';
import { formDialog } from '../dialogs.js';
import { WorkoutService, todayStr } from '../../services/workout-service.js';
import { currentWeek } from '../../domain/schedule.js';
import { workoutView } from './workout.js';
import { recommendationsView } from './recommendations.js';
import { RecommendationService } from '../../services/recommendation-service.js';

export const STATE_LABEL = { pending: 'Pendiente', in_progress: 'En curso', completed: 'Completado', partial: 'Parcial', skipped: 'Omitido' };
export const fmtDate = (d) => d.split('-').reverse().join('/');
const sel = { programId: null, week: null }; // selección que se conserva al repintar

export function trainView(ctx) {
  if (ctx.params[0] === 'recomendaciones') return recommendationsView(ctx);
  return ctx.params[0] ? workoutView(ctx, ctx.params[0]) : trainListView(ctx);
}

async function trainListView(ctx) {
  const ws = new WorkoutService(ctx.repo, ctx.session.userId);
  const programs = (await ctx.repo.list('programs')).filter((p) => p.status === 'active' && !p.isTemplate).sort((a, b) => a.name.localeCompare(b.name, 'es'));
  const head = h('header', { class: 'page-head' }, h('h1', {}, 'Entrenar'), h('p', {}, 'Registra tus series y compáralas con lo planificado.'));
  const history = await ws.history();
  const pendingRecs = (await new RecommendationService(ctx.repo, ctx.session.userId).listPending()).length;
  const recBanner = pendingRecs ? h('a', { class: 'card hist rec-banner', href: '#/entrenar/recomendaciones' }, h('strong', {}, `${pendingRecs} recomendación${pendingRecs > 1 ? 'es' : ''} pendiente${pendingRecs > 1 ? 's' : ''}`), h('p', { class: 'hint' }, 'Revísalas y decide si las aplicas.')) : null;
  const historyCards = history.slice(0, 30).map(({ log, comparison }) => h('a', { class: 'card hist', href: `#/entrenar/${log.id}` },
    h('div', { class: 'card-head' }, h('strong', {}, log.plannedSnapshot.sessionName), h('span', { class: `badge ${log.status === 'completed' ? 'on' : ''}` }, STATE_LABEL[log.status])),
    h('p', { class: 'hint' }, `${fmtDate(log.date)}${log.dateEstimated ? ' (fecha estimada)' : ''} · ${log.plannedSnapshot.programName} · semana ${log.plannedSnapshot.weekNumber}`),
    h('p', { class: 'hint' }, comparison.plannedSets ? `${comparison.doneSets}/${comparison.plannedSets} series · cumplimiento ${comparison.compliance}%${comparison.extraSets ? ` · ${comparison.extraSets} extra` : ''}${log.sessionEffort != null ? ` · esfuerzo ${log.sessionEffort}/10` : ''}` : 'Sin series planificadas')));
  const historyBox = h('div', { class: 'stack', style: 'margin-top:28px' }, h('h2', {}, 'Historial'),
    historyCards.length ? historyCards : h('p', { class: 'hint' }, 'Todavía no hay entrenos registrados.'));

  if (!programs.length) {
    return h('div', {}, head, recBanner, h('section', { class: 'empty' }, h('h2', {}, 'No hay ningún programa activo'),
      h('p', {}, 'Crea un programa (o reactiva uno archivado) para poder registrar entrenos.'), h('a', { class: 'btn primary', href: '#/programas' }, 'Ir a Programas')), historyBox);
  }
  const program = programs.find((p) => p.id === sel.programId) ?? programs[0];
  if (sel.programId !== program.id) { sel.programId = program.id; sel.week = null; }
  const week = Math.min(program.durationWeeks, Math.max(1, sel.week ?? currentWeek(program.startDate, program.durationWeeks)));
  const { sessions } = await ws.sessionsForWeek(program.id, week);
  const go = (w) => { sel.week = w; ctx.rerender(); };

  const start = async (s) => {
    const v = await formDialog({ title: `Empezar «${s.session.name}»`, submitLabel: 'Empezar', fields: [
      { name: 'date', label: 'Fecha del entreno', type: 'date', value: todayStr(), max: todayStr(), hint: 'Puedes registrar un entreno de otro día.' }] });
    if (!v) return;
    try { const r = await ws.start({ programId: program.id, weekNumber: week, sessionId: s.session.id, date: v.date }); location.hash = `#/entrenar/${r.id}`; }
    catch (e) { toast(e.message, 'err'); }
  };
  const card = (s) => h('section', { class: `card ${s.state === 'in_progress' ? 'active' : ''}` },
    h('div', { class: 'card-head' }, h('h2', {}, s.session.name), h('span', { class: `badge ${s.state === 'in_progress' || s.state === 'completed' ? 'on' : ''}` }, STATE_LABEL[s.state])),
    h('p', { class: 'hint' }, `${s.exercises} ejercicio(s)`),
    h('div', { class: 'actions' },
      s.log && s.state !== 'skipped' ? h('a', { class: `btn sm ${s.state === 'in_progress' ? 'primary' : ''}`, href: `#/entrenar/${s.log.id}` }, s.state === 'in_progress' ? 'Continuar' : 'Ver y corregir')
        : h('button', { class: 'btn sm primary', type: 'button', disabled: !s.exercises, onclick: () => start(s) }, s.exercises ? 'Empezar' : 'Sin ejercicios')));

  return h('div', {}, head, recBanner,
    programs.length > 1 ? h('div', { class: 'field', style: 'margin-bottom:12px' }, h('label', { for: 'tr-prog' }, 'Programa'),
      h('select', { id: 'tr-prog', onchange: (e) => { sel.programId = e.target.value; sel.week = null; ctx.rerender(); } }, programs.map((p) => h('option', { value: p.id, selected: p.id === program.id }, p.name)))) : h('p', { class: 'hint', style: 'margin-bottom:8px' }, program.name),
    h('div', { class: 'wk-nav' },
      h('button', { class: 'btn sm', type: 'button', disabled: week <= 1, onclick: () => go(week - 1) }, '‹ Anterior'),
      h('select', { 'aria-label': 'Semana', onchange: (e) => go(Number(e.target.value)) }, Array.from({ length: program.durationWeeks }, (_, i) => h('option', { value: String(i + 1), selected: i + 1 === week }, `Semana ${i + 1}`))),
      h('button', { class: 'btn sm', type: 'button', disabled: week >= program.durationWeeks, onclick: () => go(week + 1) }, 'Siguiente ›')),
    sessions.length ? h('div', { class: 'stack' }, sessions.map(card)) : h('section', { class: 'empty' }, h('h2', {}, 'Esta semana no tiene sesiones'), h('p', {}, 'Añádelas desde Programas.')),
    historyBox);
}
