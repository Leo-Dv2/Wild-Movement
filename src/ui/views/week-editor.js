import { h, confirmDialog, toast } from '../dom.js';
import { act } from '../actions.js';
import { pickWeeks, pickExercise } from '../dialogs.js';
import { editorFor } from '../program-actions.js';
import { ExerciseLibrary } from '../../services/exercise-library-service.js';
import { RecommendationService } from '../../services/recommendation-service.js';
import { muscleLabel } from '../../domain/muscles.js';
import { weekStartDate } from '../../domain/schedule.js';
import { convertIntensityText } from '../../domain/intensity.js';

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
  const notes = new Map([...(await new RecommendationService(ctx.repo, ctx.session.userId).appliedWeeks(programId)).keys()].map((w) => [w, 'ajustada por recomendación']));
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
      const sel = await pickWeeks({ title: `Copiar la semana ${weekNumber}`, total, current: weekNumber, logs, notes, confirmLabel: 'Copiar',
        intro: 'El contenido de las semanas elegidas se sustituirá por el de esta.' });
      if (sel) run(() => ed.copyWeekTo(programId, weekNumber, sel), 'Semana copiada.');
    } }, 'Copiar semana a…'));

  const changeScale = async (s, scale) => {
    const oldEff = s.intensityScale ?? p.intensityScale, newEff = scale ?? p.intensityScale;
    const inheriting = s.exercises.filter((e) => !e.intensityScale); // los de escala propia no cambian
    const hasTargets = inheriting.some((e) => e.targetRpe || e.sets.some((x) => x.targetRpe));
    if (oldEff !== newEff && hasTargets) {
      const sample = inheriting.find((e) => e.targetRpe && convertIntensityText(e.targetRpe));
      const ok = await confirmDialog({ title: `Cambiar «${s.name}» a ${newEff}`, confirmLabel: 'Convertir objetivos',
        body: h('div', { class: 'stack' },
          h('p', {}, `RPE y RIR se relacionan (RPE = 10 − RIR). Los objetivos de esta sesión se convertirán${sample ? `; por ejemplo, ${sample.targetRpe} ${oldEff} pasa a ${convertIntensityText(sample.targetRpe)} ${newEff}` : ''}.`),
          h('p', { class: 'hint' }, 'Los que no sean un número o un rango (por ejemplo «fallo») se dejan tal cual para que los revises.')) });
      if (!ok) { await ctx.rerender(); return; } // restaura el selector
    }
    run(async () => {
      const r = await ed.setSessionScale(s.id, scale);
      toast(`«${s.name}» usa ${r.scale}.${r.converted ? ` ${r.converted} objetivo(s) convertido(s).` : ''}${r.skipped ? ` ${r.skipped} sin convertir: revísalos.` : ''}`);
    });
  };

  const changeExerciseScale = async (e, scale, sessionScale, name) => {
    const oldEff = e.intensityScale ?? sessionScale, newEff = scale ?? sessionScale;
    if (oldEff !== newEff && (e.targetRpe || e.sets.some((x) => x.targetRpe))) {
      const conv = e.targetRpe ? convertIntensityText(e.targetRpe) : null;
      const ok = await confirmDialog({ title: `Cambiar «${name}» a ${newEff}`, confirmLabel: 'Convertir objetivo',
        body: h('div', { class: 'stack' },
          h('p', {}, `RPE y RIR se relacionan (RPE = 10 − RIR). El objetivo de este ejercicio se convertirá${conv ? `: ${e.targetRpe} ${oldEff} pasa a ${conv} ${newEff}` : ''}.`),
          h('p', { class: 'hint' }, 'Si no es un número o un rango (por ejemplo «fallo») se deja tal cual para que lo revises.')) });
      if (!ok) { await ctx.rerender(); return; } // restaura el selector
    }
    run(async () => {
      const r = await ed.setExerciseScale(e.id, scale);
      toast(`«${name}» usa ${r.scale}.${r.converted ? ' Objetivo convertido.' : ''}${r.skipped ? ' Objetivo sin convertir: revísalo.' : ''}`);
    });
  };

  const field = (label, value, onChange, opts = {}) => h('label', {}, label,
    h('input', { type: 'text', inputmode: opts.mode ?? 'numeric', value: value ?? '', placeholder: opts.ph ?? '', 'aria-label': opts.aria ?? label, onchange: (e) => onChange(e.target.value) }));

  const exerciseCard = (e, i, n, sessionScale) => {
    const name = e.exercise?.name ?? 'Ejercicio';
    const scale = e.intensityScale ?? sessionScale; // escala propia > sesión > programa
    const loads = h('details', { class: 'loads', open: openLoads.has(e.id) ? true : null, ontoggle: (ev) => { ev.target.open ? openLoads.add(e.id) : openLoads.delete(e.id); } },
      h('summary', {}, 'Cargas objetivo por serie (kg)'),
      h('p', { class: 'hint' }, 'Al cambiar una serie, se copia a las siguientes que tenían el mismo valor. Cambia solo una para marcar una excepción.'),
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
        field(`${scale} obj.`, e.targetRpe, (v) => run(() => ed.updateExercise(e.id, { targetRpe: v })), { mode: 'text', ph: scale === 'RIR' ? '2-3' : '7-8', aria: `${scale} objetivo de ${name}` }), // teclado de texto: permite escribir el guion de un rango
        field('Carga (kg)', e.sets[0]?.targetLoadKg, (v) => e.sets[0] && run(() => ed.updateSet(e.sets[0].id, { targetLoadKg: v })), { mode: 'decimal', ph: '—', aria: `Carga objetivo de ${name}` }),
        h('label', {}, 'Escala', h('select', { 'aria-label': `Escala de esfuerzo de ${name}`, onchange: (ev) => changeExerciseScale(e, ev.target.value || null, sessionScale, name) },
          h('option', { value: '', selected: !e.intensityScale }, `Heredar (${sessionScale})`),
          ['RPE', 'RIR'].map((v) => h('option', { value: v, selected: e.intensityScale === v }, v)))),
        h('div', {}, h('span', { class: 'muted', style: 'font-size:.74rem;display:block;margin-bottom:3px' }, 'Series'),
          h('div', { class: 'stepper' },
            h('button', { class: 'btn sm', type: 'button', disabled: e.sets.length <= 1, 'aria-label': `Menos series de ${name}`, onclick: () => run(() => ed.setSetCount(e.id, e.sets.length - 1)) }, '−'),
            h('output', { 'aria-label': `Series de ${name}` }, String(e.sets.length)),
            h('button', { class: 'btn sm', type: 'button', disabled: e.sets.length >= 12, 'aria-label': `Más series de ${name}`, onclick: () => run(() => ed.setSetCount(e.id, e.sets.length + 1)) }, '+')))),
      loads,
      h('div', { class: 'notes-in' }, h('input', { type: 'text', value: e.notes ?? '', placeholder: 'Notas del ejercicio', 'aria-label': `Notas de ${name}`, onchange: (ev) => run(() => ed.updateExercise(e.id, { notes: ev.target.value })) })));
  };

  const sessionCard = (s, i, n) => {
    const scale = s.intensityScale ?? p.intensityScale;
    const scaleSel = h('select', { 'aria-label': `Escala de intensidad de ${s.name}`, onchange: (ev) => changeScale(s, ev.target.value || null) },
      h('option', { value: '', selected: !s.intensityScale }, `Heredar del programa (${p.intensityScale})`),
      ['RPE', 'RIR'].map((v) => h('option', { value: v, selected: s.intensityScale === v }, v)));
    return h('section', { class: 'card sess' },
    h('div', { class: 'sess-top' },
      h('input', { class: 'sess-name', type: 'text', value: s.name, 'aria-label': 'Nombre de la sesión', onchange: (ev) => run(() => ed.renameSession(s.id, ev.target.value)) }),
      h('button', { class: 'btn sm icon', type: 'button', disabled: i === 0, 'aria-label': `Subir ${s.name}`, onclick: () => run(() => ed.moveSession(s.id, -1)) }, '↑'),
      h('button', { class: 'btn sm icon', type: 'button', disabled: i === n - 1, 'aria-label': `Bajar ${s.name}`, onclick: () => run(() => ed.moveSession(s.id, 1)) }, '↓')),
    h('label', { class: 'scale-sel' }, 'Escala de intensidad', scaleSel),
    s.exercises.map((e, j) => exerciseCard(e, j, s.exercises.length, scale)),
    h('div', { class: 'actions' },
      h('button', { class: 'btn sm primary', type: 'button', onclick: async () => {
        const r = await pickExercise(await new ExerciseLibrary(ctx.repo, ctx.session.userId).pickerList()); if (r) run(() => ed.addExercise(s.id, r), 'Ejercicio añadido.');
      } }, '+ Ejercicio'),
      h('button', { class: 'btn sm', type: 'button', onclick: async () => {
        const sel = await pickWeeks({ title: `Aplicar «${s.name}» a otras semanas`, total, current: weekNumber, logs, notes, confirmLabel: 'Aplicar',
          intro: 'En cada semana elegida se sustituirá la sesión que ocupe esta misma posición.' });
        if (sel) run(() => ed.applySessionToWeeks(s.id, sel), 'Sesión aplicada.');
      } }, 'Aplicar a otras semanas…'),
      h('button', { class: 'btn sm danger', type: 'button', onclick: async () => {
        const ok = await confirmDialog({ title: `Eliminar «${s.name}»`, confirmLabel: 'Eliminar', danger: true,
          body: h('p', {}, `Se eliminará la sesión de la semana ${weekNumber} con sus ejercicios. Los entrenos ya registrados se conservan.`) });
        if (ok) run(() => ed.deleteSession(s.id), 'Sesión eliminada.');
      } }, 'Eliminar sesión')));
  };

  const sessions = week.sessions.length
    ? h('div', { class: 'stack' }, week.sessions.map((s, i) => sessionCard(s, i, week.sessions.length)))
    : h('section', { class: 'empty' }, h('h2', {}, 'Esta semana no tiene sesiones'), h('p', {}, 'Añade una sesión o copia otra semana.'));

  return h('div', {}, header, nav, sessions,
    h('div', { class: 'actions', style: 'margin-top:14px' },
      h('button', { class: 'btn', type: 'button', onclick: () => run(() => ed.addSession(programId, weekNumber, ''), 'Sesión añadida.') }, '+ Sesión')));
}
