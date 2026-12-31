import { h } from '../dom.js';
import { chevronMeter } from '../chevrons.js';
import { summarizePrograms } from '../../services/program-service.js';
import { WorkoutService } from '../../services/workout-service.js';
import { toast } from '../dom.js';
import { RecommendationService } from '../../services/recommendation-service.js';

export async function homeView(ctx) {
  const { repo } = ctx;
  const programs = (await summarizePrograms(repo)).filter((p) => p.status === 'active');
  const head = h('header', { class: 'page-head' }, h('h1', {}, 'Inicio'),
    h('p', {}, programs.length ? 'Tu programación en curso.' : 'Tu panel de entrenamiento.'));
  if (!programs.length) {
    return h('div', {}, head, h('section', { class: 'empty' },
      h('h2', {}, 'Todavía no hay programas'),
      h('p', {}, 'Trae tu programación y tus registros desde la app antigua. Los programas nuevos se crearán en la Fase 3.'),
      h('a', { class: 'btn primary', href: '#/ajustes' }, 'Importar mis datos')));
  }
  const nx = await new WorkoutService(repo, ctx.session.userId).next();
  const nextCard = nx ? h('section', { class: 'card active' }, h('h2', {}, 'Siguiente entreno'),
    h('p', {}, `${nx.session.name} · ${nx.program.name} · semana ${nx.weekNumber}`),
    h('div', { class: 'actions' }, nx.log ? h('a', { class: 'btn primary', href: `#/entrenar/${nx.log.id}` }, 'Continuar')
      : h('button', { class: 'btn primary', type: 'button', onclick: async () => {
        try { const r = await new WorkoutService(repo, ctx.session.userId).start({ programId: nx.program.id, weekNumber: nx.weekNumber, sessionId: nx.session.id }); location.hash = `#/entrenar/${r.id}`; }
        catch (e) { toast(e.message, 'err'); }
      } }, 'Empezar'), h('a', { class: 'btn', href: '#/entrenar' }, 'Ver semana'))) : null;
  const nRecs = (await new RecommendationService(repo, ctx.session.userId).listPending()).length;
  const recCard = nRecs ? h('a', { class: 'card hist rec-banner', href: '#/entrenar/recomendaciones', style: 'margin-bottom:14px' }, h('strong', {}, `${nRecs} recomendación${nRecs > 1 ? 'es' : ''} pendiente${nRecs > 1 ? 's' : ''}`), h('p', { class: 'hint' }, 'Revisa lo que te sugiere la app tras tus últimos entrenos.')) : null;
  return h('div', {}, head, nextCard ? h('div', { style: 'margin-bottom:14px' }, nextCard) : null, recCard, h('div', { class: 'stack' }, programs.map((p) =>
    h('a', { class: 'card active hist', href: `#/programas/${p.id}`, 'aria-label': `Abrir el programa ${p.name}` },
      h('h2', {}, p.name),
      h('p', { class: 'muted' }, `Semana ${p.currentWeek} de ${p.durationWeeks}`),
      h('div', { style: 'margin-top:12px' }, chevronMeter(p.currentWeek, p.durationWeeks)),
      h('p', { class: 'hint', style: 'margin-top:12px' }, `${p.sessionsPerWeek} sesiones por semana · ${p.logs} entrenamientos registrados`)))));
}
