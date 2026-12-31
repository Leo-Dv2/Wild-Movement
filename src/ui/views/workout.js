import { h, toast, confirmDialog } from '../dom.js';
import { formDialog } from '../dialogs.js';
import { WorkoutService, todayStr } from '../../services/workout-service.js';
import { compareExercise, compareSession, snapshotScale } from '../../domain/workout.js';
import { STATE_LABEL, fmtDate } from './train.js';
import { recCard } from './recommendations.js';
import { RecommendationService } from '../../services/recommendation-service.js';

const num = (n) => (n == null ? '' : String(n).replace('.', ','));
const MAX_ROWS = 12;

function targetLine(ex, scale) {
  const reps = ex.repMin != null ? `${ex.repMin}${ex.repMax !== ex.repMin ? `–${ex.repMax}` : ''} reps` : null;
  const effort = ex.targetRpe ? `${scale} ${ex.targetRpe}` : null;
  const loads = [...new Set(ex.sets.map((s) => s.targetLoadKg).filter((x) => x != null))];
  const load = loads.length === 1 ? `${num(loads[0])} kg` : loads.length > 1 ? `${loads.map(num).join(' / ')} kg` : null;
  return [`${ex.sets.length} series`, reps, effort, load].filter(Boolean).join(' · ');
}
function lastLine(last) {
  if (!last) return null;
  const sets = last.sets.slice(0, 5).map((s) => `${s.loadKg != null ? `${num(s.loadKg)}×` : ''}${s.reps}${s.intensity != null ? ` @ ${s.scale} ${num(s.intensity)}` : ''}`).join(' · ');
  return `Última vez (${fmtDate(last.date)}${last.estimated ? ', estimada' : ''}): ${sets}`;
}
function exerciseSummary(c) {
  const bits = [`${c.doneSets}/${c.plannedSets} series`];
  if (c.extraSets) bits.push(`${c.extraSets} extra`);
  if (c.inRange + c.aboveRange) bits.push(`${c.inRange + c.aboveRange} en o sobre el rango`);
  if (c.belowRange) bits.push(`${c.belowRange} por debajo del rango`);
  if (c.failedSets) bits.push(`${c.failedSets} al fallo`);
  if (c.harder - c.failedSets > 0) bits.push(`${c.harder - c.failedSets} más duras de lo previsto`);
  if (c.easier) bits.push(`${c.easier} más fáciles`);
  if (c.tonnage) bits.push(`${Math.round(c.tonnage).toLocaleString('es-ES')} kg de volumen`);
  return bits.join(' · ');
}
const REP_MARK = { in: ['✓', 'en rango'], above: ['▲', 'por encima del rango'], below: ['▼', 'por debajo del rango'] };
const EFFORT_MARK = { harder: 'más duro', easier: 'más fácil', on: 'esfuerzo previsto', mismatch: 'otra escala' };

export async function workoutView(ctx, logId) {
  const ws = new WorkoutService(ctx.repo, ctx.session.userId);
  let d;
  try { d = await ws.detail(logId); } catch {
    return h('div', {}, h('a', { class: 'crumb', href: '#/entrenar' }, '← Entrenar'), h('div', { class: 'msg err' }, 'Este entreno ya no existe.'));
  }
  const log = d.log, snap = log.plannedSnapshot;
  const last = await ws.lastTime(logId);
  const state = new Map(d.setLogs.map((s) => [`${s.prescribedExerciseId}:${s.setIndex}`, s])); // series guardadas, en memoria
  const all = () => [...state.values()];
  const rerender = () => ctx.rerender();

  // ---- resumen general (se actualiza al guardar cada serie) ----
  const sumBox = h('section', { class: 'card sumbar', 'aria-live': 'polite' });
  const drawSummary = () => {
    const c = compareSession(snap, all());
    sumBox.replaceChildren(...[h('strong', {}, c.plannedSets ? `${c.doneSets} de ${c.plannedSets} series · cumplimiento ${c.compliance}%` : 'Sin series planificadas'),
      c.extraSets ? h('span', { class: 'hint' }, ` · ${c.extraSets} extra`) : null].filter(Boolean));
    return c;
  };

  // ---- tarjeta de ejercicio ----
  const exerciseCard = (ex) => {
    const scale = snapshotScale(snap, ex);
    const peId = ex.prescribedExerciseId;
    const sumLine = h('p', { class: 'hint ex-sum', 'aria-live': 'polite' });
    const rowsBox = h('div', { class: 'setgrid' });
    const maxPlanned = Math.max(0, ...ex.sets.map((s) => s.index));
    let shown = Math.max(ex.sets.length, ...all().filter((s) => s.prescribedExerciseId === peId).map((s) => s.setIndex), 0);
    const mine = () => all().filter((s) => s.prescribedExerciseId === peId);
    const refresh = () => { sumLine.textContent = exerciseSummary(compareExercise(ex, snap, mine())); drawSummary(); };

    const makeRow = (idx) => {
      const planned = ex.sets.find((s) => s.index === idx) ?? null;
      const key = `${peId}:${idx}`; const saved = () => state.get(key);
      const mk = (field, ph, mode) => h('input', { type: 'text', inputmode: mode, autocomplete: 'off', 'data-f': field, placeholder: ph, 'aria-label': `${ex.exerciseName}, serie ${idx}: ${field === 'loadKg' ? 'kg' : field === 'reps' ? 'repeticiones' : scale}`,
        value: saved()?.[field] != null ? String(saved()[field]).replace('.', ',') : '' });
      const kg = mk('loadKg', planned?.targetLoadKg != null ? num(planned.targetLoadKg) : 'kg', 'decimal');
      const reps = mk('reps', ex.repMin != null ? `${ex.repMin}${ex.repMax !== ex.repMin ? `–${ex.repMax}` : ''}` : 'reps', 'numeric');
      const eff = mk('intensity', planned?.targetRpe ?? ex.targetRpe ?? scale, 'decimal');
      const mark = h('span', { class: 'mark' });
      const drawMark = () => {
        const c = compareExercise(ex, snap, mine()).rows.find((r) => r.index === idx);
        const rs = c?.repStatus; mark.className = `mark ${rs ? `m-${rs}` : ''}`;
        mark.textContent = rs ? REP_MARK[rs][0] : ''; mark.title = [rs && `Repeticiones ${REP_MARK[rs][1]}`, c?.effortStatus && EFFORT_MARK[c.effortStatus]].filter(Boolean).join(' · ');
        mark.setAttribute('aria-label', mark.title);
      };
      const failBtn = h('button', { type: 'button', class: 'failbtn', 'aria-pressed': saved()?.failed ? 'true' : 'false', 'aria-label': `Fallo en la serie ${idx} de ${ex.exerciseName}`, title: 'Marcar la serie al fallo' }, 'F');
      const isFail = (b) => b.getAttribute('aria-pressed') === 'true';
      const save = async (inputs, i) => {
        try {
          const r = await ws.saveSet(logId, peId, i, { reps: inputs.reps.value, loadKg: inputs.kg.value, intensity: inputs.eff.value, failed: isFail(inputs.fail) });
          if (r) state.set(`${peId}:${i}`, r); else state.delete(`${peId}:${i}`);
          return true;
        } catch (e) {
          toast(e.message, 'err'); const s0 = state.get(`${peId}:${i}`);
          inputs.kg.value = num(s0?.loadKg); inputs.reps.value = s0?.reps ?? ''; inputs.eff.value = num(s0?.intensity); inputs.fail.setAttribute('aria-pressed', s0?.failed ? 'true' : 'false'); return false;
        }
      };
      const inputs = { kg, reps, eff, fail: failBtn };
      const onChange = async (ev) => {
        const wasKg = ev.target === kg;
        if (!(await save(inputs, idx))) { drawMark(); refresh(); return; }
        if (wasKg && kg.value.trim()) { // el peso se copia a las series siguientes que sigan vacías
          for (let j = idx + 1; j <= shown; j++) {
            const nx = rowsBox.querySelector(`[data-row="${j}"]`); const nk = nx?.querySelector('[data-f=loadKg]');
            if (nk && !nk.value.trim() && !state.get(`${peId}:${j}`)?.loadKg) { nk.value = kg.value; await save({ kg: nk, reps: nx.querySelector('[data-f=reps]'), eff: nx.querySelector('[data-f=intensity]'), fail: nx.querySelector('.failbtn') }, j); }
          }
        }
        rowsBox.querySelectorAll('[data-row]').forEach((r) => r.__draw?.());
        refresh();
      };
      [kg, reps, eff].forEach((i) => i.addEventListener('change', onChange));
      failBtn.addEventListener('click', () => { failBtn.setAttribute('aria-pressed', isFail(failBtn) ? 'false' : 'true'); onChange({ target: failBtn }); });
      const isExtra = idx > maxPlanned;
      const sn = isExtra ? h('button', { class: 'sn rm', type: 'button', 'aria-label': `Quitar serie ${idx}`, title: 'Quitar serie extra', onclick: async () => {
        try { await ws.removeSet(logId, peId, idx); state.delete(key); row.remove(); if (idx === shown) shown -= 1; refresh(); } catch (e) { toast(e.message, 'err'); }
      } }, '✕') : h('span', { class: 'sn' }, String(idx));
      const row = h('div', { class: `setrow ${isExtra ? 'extra' : ''}`, 'data-row': String(idx) }, sn, kg, reps, eff, failBtn, mark);
      row.__draw = drawMark; drawMark();
      row.__fillPlanned = async () => { if (!kg.value.trim() && planned?.targetLoadKg != null) { kg.value = num(planned.targetLoadKg); await save(inputs, idx); return true; } return false; };
      return row;
    };
    for (let i = 1; i <= shown; i++) rowsBox.append(makeRow(i));
    refresh();
    const note = h('input', { type: 'text', value: log.exerciseNotes?.[peId] ?? '', placeholder: 'Notas del ejercicio', 'aria-label': `Notas de ${ex.exerciseName}`, onchange: (e) => ws.setExerciseNote(logId, peId, e.target.value).catch((er) => toast(er.message, 'err')) });
    const incident = h('input', { type: 'text', value: log.incidents?.[peId] ?? '', placeholder: 'Incidencia (molestia, fallo de máquina…)', 'aria-label': `Incidencia de ${ex.exerciseName}`, onchange: (e) => ws.setIncident(logId, peId, e.target.value).catch((er) => toast(er.message, 'err')) });
    return h('section', { class: 'card exlog' },
      h('h2', {}, ex.exerciseName), h('p', { class: 'hint' }, targetLine(ex, scale)), last[peId] ? h('p', { class: 'hint last' }, lastLine(last[peId])) : null,
      h('div', { class: 'setgrid-head', 'aria-hidden': 'true' }, h('span', {}), h('span', {}, 'Kg'), h('span', {}, 'Reps'), h('span', {}, scale), h('span', {}, 'F'), h('span', {})),
      rowsBox,
      h('div', { class: 'actions' }, h('button', { class: 'btn sm', type: 'button', onclick: () => {
        if (shown >= MAX_ROWS) { toast(`Máximo ${MAX_ROWS} series por ejercicio.`, 'err'); return; }
        shown += 1; rowsBox.append(makeRow(shown)); rowsBox.lastElementChild.querySelector('input')?.focus();
      } }, '+ Serie'),
        ex.sets.some((x) => x.targetLoadKg != null) ? h('button', { class: 'btn sm', type: 'button', onclick: async () => {
          let n = 0; for (const r of rowsBox.querySelectorAll('[data-row]')) if (await r.__fillPlanned?.()) n++;
          rowsBox.querySelectorAll('[data-row]').forEach((r) => r.__draw?.()); refresh(); toast(n ? `${n} serie(s) con los kg planificados.` : 'No hay series vacías que rellenar.');
        } }, 'Usar kg planificados') : null),
      sumLine,
      h('details', { class: 'loads', open: log.exerciseNotes?.[peId] || log.incidents?.[peId] ? true : null }, h('summary', {}, 'Notas e incidencias'), h('div', { class: 'stack', style: 'margin-top:8px' }, note, incident)));
  };

  // ---- cabecera y acciones ----
  const finish = async () => {
    const c = compareSession(snap, all());
    const v = await formDialog({ title: 'Terminar entreno', submitLabel: 'Terminar',
      intro: c.plannedSets ? `Has completado ${c.doneSets} de ${c.plannedSets} series (${c.compliance}%).` : undefined,
      fields: [{ name: 'status', label: 'Estado', type: 'select', value: c.plannedSets && c.doneSets >= c.plannedSets ? 'completed' : 'partial',
        options: [['completed', 'Completado'], ['partial', 'Parcial'], ['skipped', 'Omitido']] },
        { name: 'sessionEffort', label: '¿Cuánto te ha costado el entreno? (1 = muy fácil, 10 = máximo)', type: 'select', value: log.sessionEffort != null ? String(log.sessionEffort) : '',
          options: [['', 'Prefiero no indicarlo'], ...Array.from({ length: 10 }, (_, i) => [String(i + 1), String(i + 1)])] }] });
    if (!v) return;
    try { const r = await ws.finish(logId, v.status, v.sessionEffort === '' ? {} : { sessionEffort: v.sessionEffort }); const n = r.recommendations.length; toast(`Entreno guardado.${n ? ` ${n} recomendación${n > 1 ? 'es' : ''} nueva${n > 1 ? 's' : ''}.` : ''}`); window.scrollTo(0, 0); await rerender(); } catch (e) { toast(e.message, 'err'); }
  };
  const act = (fn, msg) => async () => { try { await fn(); if (msg) toast(msg); await rerender(); } catch (e) { toast(e.message, 'err'); } };
  const header = h('header', { class: 'page-head' }, h('a', { class: 'crumb', href: '#/entrenar' }, '← Entrenar'),
    h('div', { class: 'card-head' }, h('h1', {}, snap.sessionName), h('span', { class: `badge ${log.status === 'in_progress' || log.status === 'completed' ? 'on' : ''}` }, STATE_LABEL[log.status])),
    h('p', {}, `${snap.programName} · semana ${snap.weekNumber} · ${fmtDate(log.date)}${log.dateEstimated ? ' (fecha estimada)' : ''}`),
    log.sessionEffort != null ? h('p', { class: 'hint' }, `Esfuerzo de la sesión: ${log.sessionEffort}/10`) : null,
    log.status !== 'in_progress' ? h('p', { class: 'hint' }, 'Puedes corregir cualquier serie: se guarda al salir del campo.') : h('p', { class: 'hint' }, 'Se guarda cada serie al salir del campo. Puedes cerrar la app y continuar después.'));
  const actions = h('div', { class: 'actions' },
    log.status === 'in_progress' ? h('button', { class: 'btn primary', type: 'button', onclick: finish }, 'Terminar entreno') : h('button', { class: 'btn', type: 'button', onclick: act(() => ws.reopen(logId), 'Entreno reabierto.') }, 'Reabrir'),
    h('button', { class: 'btn sm', type: 'button', onclick: async () => {
      const v = await formDialog({ title: 'Fecha del entreno', fields: [{ name: 'date', label: 'Fecha', type: 'date', value: log.date, max: todayStr(), required: true }] });
      if (v) act(() => ws.setDate(logId, v.date), 'Fecha actualizada.')();
    } }, 'Cambiar fecha'),
    h('button', { class: 'btn sm danger', type: 'button', onclick: async () => {
      const ok = await confirmDialog({ title: 'Eliminar entreno', confirmLabel: 'Eliminar', danger: true, body: h('p', {}, 'Se quitará de tu historial junto con sus series.') });
      if (ok) { try { await ws.remove(logId); toast('Entreno eliminado.'); location.hash = '#/entrenar'; } catch (e) { toast(e.message, 'err'); } }
    } }, 'Eliminar'));
  const notes = h('div', { class: 'field' }, h('label', { for: 'wk-notes' }, 'Notas de la sesión'),
    h('textarea', { id: 'wk-notes', onchange: (e) => ws.setNotes(logId, e.target.value).catch((er) => toast(er.message, 'err')) }, log.notes ?? ''));

  const effortField = h('div', { class: 'field' }, h('label', { for: 'wk-effort' }, 'Esfuerzo de la sesión (1 = muy fácil, 10 = máximo)'),
    h('select', { id: 'wk-effort', onchange: (e) => ws.setSessionEffort(logId, e.target.value === '' ? null : e.target.value).then(rerender).catch((er) => toast(er.message, 'err')) },
      h('option', { value: '', selected: log.sessionEffort == null }, 'Sin indicar'), Array.from({ length: 10 }, (_, i) => h('option', { value: String(i + 1), selected: log.sessionEffort === i + 1 }, String(i + 1)))));
  const logRecs = await new RecommendationService(ctx.repo, ctx.session.userId).listForLog(logId);
  const recCards = await Promise.all(logRecs.map((r) => recCard(ctx, r, snap.programName)));
  const cards = snap.exercises?.length ? snap.exercises.map(exerciseCard) : [h('div', { class: 'empty' }, h('h2', {}, 'Esta sesión no tenía ejercicios'))];
  drawSummary();
  return h('div', {}, header, sumBox, recCards.length ? h('div', { class: 'stack', style: 'margin-bottom:14px' }, h('h2', {}, 'Recomendaciones para la próxima vez'), recCards) : null, h('div', { class: 'stack' }, cards,
    h('p', { class: 'hint legend' }, '✓ en el rango de repeticiones · ▲ por encima · ▼ por debajo · F = serie al fallo. El esfuerzo solo se compara con objetivos de su misma escala.'),
    effortField, notes), h('div', { style: 'margin-top:16px' }, actions));
}
