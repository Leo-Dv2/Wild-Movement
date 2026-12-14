import { h, confirmDialog } from '../dom.js';
import { act } from '../actions.js';
import { pickWeeks, pickExercise } from '../dialogs.js';
import { editorFor } from '../program-actions.js';
import { muscleLabel } from '../../domain/muscles.js';
import { weekStartDate } from '../../domain/schedule.js';

const openLoads = new Set(); // detalles de cargas abiertos, para que no se cierren al repintar

export async function weekEditorView(ctx, programId, weekNumber) {
  const ed = editorFor(ctx);
  let tree;
  try { tree = await ed.loadTree(programId); } catch {
    return h('div', {}, h('a', { class: 'crumb', href: '#/programas' }, '← Programas'), h('div', { class: 'msg err' }, 'Este programa ya no existe.'));
  }
  const p = tree.program, total = p.durationWeeks;
  const week = tree.weeks.find((w) => w.number === weekNumber);
  const back = h('a', { class: 'crumb', href: `#/programas/${programId}` }, `← ${p.name}`);
  if (!week) return h('div', {}, back, h('div', { class: 'msg err' }, `La semana ${weekNumber} no existe en este programa.`));
  const block = tree.blocks.find((b) => b.id === week.blockId);
  const logs = await ed.logsPerWeek(programId);
  const go = (n) => { location.hash = `#/programas/${programId}/semana/${n}`; };
  const date = p.startDate && !p.isTemplate ? weekStartDate(p.startDate, weekNumber).split('-').reverse().slice(0, 2).join('/') : null;
  const run = (fn, ok) => act(ctx, fn, ok);

  const header = h('header', { class: 'page-head' }, back,
    h('h1', {}, `Semana ${weekNumber}`),
    h('p', {}, [block ? block.name : '', date ? ` · desde el ${date}` : '', logs.get(weekNumber) ? ` · ${logs.get(weekNumber)} entreno(s) registrado(s)` : ''].join('').replace(/^ · /, '')),
    h('p', { class: 'hint' }, 'Los cambios se aplican solo a esta semana. Usa «Copiar» para llevarlos a otras.'));

  const nav = h('div', { class: 'wk-nav' },
    h('button', { class: 'btn sm', type: 'button', disabled: weekNumber <= 1, onclick: () => go(weekNumber - 1) }, '‹ Anterior'),
    h('select', { 'aria-label': 'Ir a la semana', onchange: (e) => go(Number(e.target.value)) },
      Array.from({ length: total }, (_, i) => h('option', { value: String(i + 1), selected: i + 1 === weekNumber }, `Semana ${i + 1}`))),
    h('button', { class: 'btn sm', type: 'button', disabled: weekNumber >= total, onclick: () => go(weekNumber + 1) }, 'Siguiente ›'),
    h('button', { class: 'btn sm', type: 'button', onclick: async () => {
      const sel = await pickWeeks({ title: `Copiar la semana ${weekNumber}`, total, current: weekNumber, logs, confirmLabel: 'Copiar',
        intro: 'El contenido de las semanas elegidas se sustituirá por el de esta.' });
      if (sel) run(() => ed.copyWeekTo(programId, weekNumber, sel), 'Semana copiada.');
    } }, 'Copiar semana a…'));

  const field = (label, value, onChange, opts = {}) => h('label', {}, label,
    h('input', { type: 'text', inputmode: opts.mode ?? 'numeric', value: value ?? '', placeholder: opts.ph ?? '', 'aria-label': opts.aria ?? label, onchange: (e) => onChange(e.target.value) }));

  const exerciseCard = (e, i, n) => {
    const name = e.exercise?.name ?? 'Ejercicio';
    const loads = h('details', { class: 'loads', open: openLoads.has(e.id) ? true : null, ontoggle: (ev) => { ev.target.open ? openLoads.add(e.id) : openLoads.delete(e.id); } },
      h('summary', {}, 'Cargas objetivo por serie (kg)'),
      h('div', { class: 'loadgrid' }, e.sets.map((s) => field(`Serie ${s.order}`, s.targetLoadKg ?? '', (v) => run(() => ed.updateSet(s.id, { targetLoadKg: v })), { mode: 'decimal', aria: `Carga objetivo serie ${s.order} de ${name}` }))));
    return h('div', { class: 'exo' },
      h('div', { class: 'exo-head' }, h('div', {}, h('strong', {}, name), h('span', { class: 'muted' }, muscleLabel(e.exercise?.primaryMuscle) || 'Sin músculo asignado')),
        h('div', { class: 'row', style: 'gap:4px;flex-wrap:nowrap' },
          h('button', { class: 'btn sm icon', type: 'button', disabled: i === 0, 'aria-label': `Subir ${name}`, onclick: () => run(() => ed.moveExercise(e.id, -1)) }, '↑'),
          h('button', { class: 'btn sm icon', type: 'button', disabled: i === n - 1, 'aria-label': `Bajar ${name}`, onclick: () => run(() => ed.moveExercise(e.id, 1)) }, '↓'),
          h('button', { class: 'btn sm icon danger', type: 'button', 'aria-label': `Eliminar ${name}`, onclick: async () => {
            const ok = await confirmDialog({ title: `Eliminar «${name}»`, confirmLabel: 'Eliminar', danger: true,
              body: h('p', {}, 'Se quitará de esta sesión y semana. Si ya lo registraste, el histórico se conserva.') });
            if (ok) run(() => ed.removeExercise(e.id), 'Ejercicio eliminado.');
          } }, '✕'))),
      h('div', { class: 'fgrid' },
        field('Reps mín.', e.repMin, (v) => run(() => ed.updateExercise(e.id, { repMin: v })), { aria: `Repeticiones mínimas de ${name}` }),
        field('Reps máx.', e.repMax, (v) => run(() => ed.updateExercise(e.id, { repMax: v })), { aria: `Repeticiones máximas de ${name}` }),
        field(`${p.intensityScale} obj.`, e.targetRpe, (v) => run(() => ed.updateExercise(e.id, { targetRpe: v })), { mode: 'decimal', ph: '7-8', aria: `${p.intensityScale} objetivo de ${name}` }),
        h('div', {}, h('span', { class: 'muted', style: 'font-size:.74rem;display:block;margin-bottom:3px' }, 'Series'),
          h('div', { class: 'stepper' },
            h('button', { class: 'btn sm', type: 'button', disabled: e.sets.length <= 1, 'aria-label': `Menos series de ${name}`, onclick: () => run(() => ed.setSetCount(e.id, e.sets.length - 1)) }, '−'),
            h('output', { 'aria-label': `Series de ${name}` }, String(e.sets.length)),
            h('button', { class: 'btn sm', type: 'button', disabled: e.sets.length >= 12, 'aria-label': `Más series de ${name}`, onclick: () => run(() => ed.setSetCount(e.id, e.sets.length + 1)) }, '+')))),
      loads,
      h('div', { class: 'notes-in' }, h('input', { type: 'text', value: e.notes ?? '', placeholder: 'Notas del ejercicio', 'aria-label': `Notas de ${name}`, onchange: (ev) => run(() => ed.updateExercise(e.id, { notes: ev.target.value })) })));
  };

  const sessionCard = (s, i, n) => h('section', { class: 'card sess' },
    h('div', { class: 'sess-top' },
      h('input', { class: 'sess-name', type: 'text', value: s.name, 'aria-label': 'Nombre de la sesión', onchange: (ev) => run(() => ed.renameSession(s.id, ev.target.value)) }),
      h('button', { class: 'btn sm icon', type: 'button', disabled: i === 0, 'aria-label': `Subir ${s.name}`, onclick: () => run(() => ed.moveSession(s.id, -1)) }, '↑'),
      h('button', { class: 'btn sm icon', type: 'button', disabled: i === n - 1, 'aria-label': `Bajar ${s.name}`, onclick: () => run(() => ed.moveSession(s.id, 1)) }, '↓')),
    s.exercises.map((e, j) => exerciseCard(e, j, s.exercises.length)),
    h('div', { class: 'actions' },
      h('button', { class: 'btn sm primary', type: 'button', onclick: async () => {
        const r = await pickExercise(ctx.repo); if (r) run(() => ed.addExercise(s.id, r), 'Ejercicio añadido.');
      } }, '+ Ejercicio'),
      h('button', { class: 'btn sm', type: 'button', onclick: async () => {
        const sel = await pickWeeks({ title: `Aplicar «${s.name}» a otras semanas`, total, current: weekNumber, logs, confirmLabel: 'Aplicar',
          intro: 'En cada semana elegida se sustituirá la sesión que ocupe esta misma posición.' });
        if (sel) run(() => ed.applySessionToWeeks(s.id, sel), 'Sesión aplicada.');
      } }, 'Aplicar a otras semanas…'),
      h('button', { class: 'btn sm danger', type: 'button', onclick: async () => {
        const ok = await confirmDialog({ title: `Eliminar «${s.name}»`, confirmLabel: 'Eliminar', danger: true,
          body: h('p', {}, `Se eliminará la sesión de la semana ${weekNumber} con sus ejercicios. Los entrenos ya registrados se conservan.`) });
        if (ok) run(() => ed.deleteSession(s.id), 'Sesión eliminada.');
      } }, 'Eliminar sesión')));

  const sessions = week.sessions.length
    ? h('div', { class: 'stack' }, week.sessions.map((s, i) => sessionCard(s, i, week.sessions.length)))
    : h('section', { class: 'empty' }, h('h2', {}, 'Esta semana no tiene sesiones'), h('p', {}, 'Añade una sesión o copia otra semana.'));

  return h('div', {}, header, nav, sessions,
    h('div', { class: 'actions', style: 'margin-top:14px' },
      h('button', { class: 'btn', type: 'button', onclick: () => run(() => ed.addSession(programId, weekNumber, ''), 'Sesión añadida.') }, '+ Sesión')));
}
