import { h } from '../dom.js';
import { act } from '../actions.js';
import { RecommendationService } from '../../services/recommendation-service.js';
import { REC_LABEL, ACTIONABLE } from '../../domain/progression.js';

const STATUS = { pending: 'Pendiente', accepted: 'Aceptada', rejected: 'Rechazada', expired: 'Caducada' };

/** Tarjeta de una recomendación, con sus acciones si está pendiente. Nada cambia en el programa hasta pulsar «Aplicar». */
export async function recCard(ctx, rec, programName) {
  const rs = new RecommendationService(ctx.repo, ctx.session.userId);
  const actionable = ACTIONABLE.includes(rec.type);
  const t = rec.status === 'pending' && actionable ? await rs.target(rec) : null;
  const done = rec.payload?.applied;
  return h('section', { class: `card rec rec-${rec.type}` },
    h('div', { class: 'card-head' }, h('strong', {}, rec.payload.exerciseName ?? 'Ejercicio'),
      h('span', { class: `badge ${rec.status === 'pending' ? 'on' : ''}` }, rec.status === 'pending' ? REC_LABEL[rec.type] : `${REC_LABEL[rec.type]} · ${STATUS[rec.status]}`)),
    h('h3', {}, rec.title),
    h('p', { class: 'hint' }, rec.reason),
    h('p', { class: 'hint' }, [programName, `semana ${rec.payload.weekNumber}`, rec.payload.sessionName].filter(Boolean).join(' · ')),
    done ? h('p', { class: 'hint' }, `Aplicada: ${done.toLoadKg} kg en la semana ${done.weekNumber} (${done.sessionName}).`) : null,
    t?.error ? h('p', { class: 'msg' }, `No se puede aplicar: ${t.error}`) : null,
    rec.status === 'pending' ? h('div', { class: 'actions' },
      h('button', { class: 'btn sm primary', type: 'button', disabled: !!t?.error,
        onclick: () => act(ctx, () => rs.accept(rec.id), actionable ? `Carga de ${rec.payload.toLoadKg} kg aplicada a la semana ${rec.payload.weekNumber + 1}.` : 'Anotado.') },
      actionable ? `Aplicar a la semana ${rec.payload.weekNumber + 1}` : 'Entendido'),
      h('button', { class: 'btn sm', type: 'button', onclick: () => act(ctx, () => rs.reject(rec.id), 'Recomendación descartada.') }, actionable ? 'Rechazar' : 'Descartar')) : null);
}

export async function recommendationsView(ctx) {
  const rs = new RecommendationService(ctx.repo, ctx.session.userId);
  const names = new Map((await ctx.repo.list('programs', { includeDeleted: true })).map((p) => [p.id, p.name]));
  const pending = await rs.listPending(), resolved = await rs.listResolved();
  const pCards = await Promise.all(pending.map((r) => recCard(ctx, r, names.get(r.programId))));
  const rCards = await Promise.all(resolved.map((r) => recCard(ctx, r, names.get(r.programId))));
  return h('div', {},
    h('header', { class: 'page-head' }, h('a', { class: 'crumb', href: '#/entrenar' }, '← Entrenar'), h('h1', {}, 'Recomendaciones'),
      h('p', {}, 'Se generan al terminar un entreno con las reglas de cada programa. Nada cambia hasta que tú lo aceptes.')),
    pCards.length ? h('div', { class: 'stack' }, pCards) : h('section', { class: 'empty' }, h('h2', {}, 'No hay recomendaciones pendientes'), h('p', {}, 'Aparecerán aquí al terminar tus próximos entrenos.')),
    rCards.length ? h('details', { class: 'card', style: 'margin-top:20px' }, h('summary', {}, h('strong', {}, `Anteriores (${rCards.length})`)), h('div', { class: 'stack', style: 'margin-top:12px' }, rCards)) : null);
}
