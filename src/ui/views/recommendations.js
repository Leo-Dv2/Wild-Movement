import { h } from '../dom.js';
import { act } from '../actions.js';
import { RecommendationService } from '../../services/recommendation-service.js';
import { REC_LABEL, isApplicable } from '../../domain/progression.js';

const STATUS = { pending: 'Pendiente', accepted: 'Aceptada', rejected: 'Rechazada', expired: 'Caducada' };

/** Tarjeta de una recomendación, con sus acciones si está pendiente. Nada cambia en el programa hasta pulsar «Aplicar». */
export async function recCard(ctx, rec, programName) {
  const rs = new RecommendationService(ctx.repo, ctx.session.userId);
  const applicable = isApplicable(rec);
  const t = rec.status === 'pending' && applicable ? await rs.target(rec) : null;
  const to = rec.payload?.toLoadKg, nextWeek = (rec.payload?.weekNumber ?? 0) + 1;
  const kg = to != null ? `${String(to).replace('.', ',')} kg` : '';
  const same = t && !t.error && t.old === to;
  const done = rec.payload?.applied;
  const accept = (scope, msg) => () => act(ctx, () => rs.accept(rec.id, { scope }), msg);
  let actions = null;
  if (rec.status === 'pending') {
    const discard = h('button', { class: 'btn sm', type: 'button', onclick: () => act(ctx, () => rs.reject(rec.id), 'Recomendación descartada.') }, applicable && !same ? 'Rechazar' : 'Descartar');
    if (!applicable || same) actions = h('div', { class: 'actions' }, h('button', { class: 'btn sm primary', type: 'button', onclick: accept('next', 'Anotado.') }, 'Entendido'), discard);
    else if (t?.error) actions = h('div', { class: 'actions' }, h('button', { class: 'btn sm primary', type: 'button', disabled: true }, `Aplicar ${kg}`), discard);
    else actions = h('div', { class: 'actions' },
      h('button', { class: 'btn sm primary', type: 'button', onclick: accept('next', `${kg} aplicados a la semana ${nextWeek}.`) }, `Aplicar ${kg} a la semana ${nextWeek}`),
      t.followers.length ? h('button', { class: 'btn sm', type: 'button', onclick: accept('following', `${kg} aplicados a la semana ${nextWeek} y a ${t.followers.length === 1 ? '1 más' : `${t.followers.length} más`}.`) }, `…y a la${t.followers.length > 1 ? 's semanas' : ' semana'} ${t.followers.map((f) => f.week.number).join(', ')}`) : null, discard);
  }
  return h('section', { class: `card rec rec-${rec.type}` },
    h('div', { class: 'card-head' }, h('strong', {}, rec.payload.exerciseName ?? 'Ejercicio'),
      h('span', { class: `badge ${rec.status === 'pending' ? 'on' : ''}` }, rec.status === 'pending' ? REC_LABEL[rec.type] : `${REC_LABEL[rec.type]} · ${STATUS[rec.status]}`)),
    h('h3', {}, rec.title),
    h('p', { class: 'hint' }, rec.reason),
    h('p', { class: 'hint' }, [programName, `semana ${rec.payload.weekNumber}`, rec.payload.sessionName].filter(Boolean).join(' · ')),
    done ? h('p', { class: 'hint' }, done.unchanged ? 'La semana siguiente ya tenía esa carga: no se cambió nada.' : `Aplicada: ${kg} en la${done.weeks.length > 1 ? 's semanas' : ' semana'} ${done.weeks.join(', ')} (${done.sessionName}).`) : null,
    t?.error ? h('p', { class: 'msg' }, `No se puede aplicar: ${t.error}`) : null,
    same ? h('p', { class: 'hint' }, `La semana ${nextWeek} ya tiene esa carga.`) : null,
    actions);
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
