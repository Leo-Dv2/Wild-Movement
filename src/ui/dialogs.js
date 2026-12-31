import { h } from './dom.js';
import { MUSCLES, muscleLabel } from '../domain/muscles.js';
import { exerciseKey } from '../domain/exercise.js';
import { findSimilar } from '../domain/similarity.js';

function openDialog(title, build) {
  return new Promise((resolve) => {
    let result = null;
    const dlg = h('dialog', { 'aria-labelledby': 'dlg-t' }, h('h2', { id: 'dlg-t' }, title));
    build(dlg, (v) => { result = v; dlg.close(); });
    dlg.addEventListener('close', () => { resolve(result); dlg.remove(); });
    document.body.append(dlg);
    dlg.showModal();
  });
}

/** Formulario en diálogo. Tipos: text, number, date, select, textarea, checks. Devuelve los valores o null si se cancela.
 *  `validate(valores)` puede devolver un texto de error para mostrarlo sin cerrar el diálogo. */
export function formDialog({ title, intro, fields, submitLabel = 'Guardar', validate }) {
  return openDialog(title, (dlg, close) => {
    const getters = {}; const wraps = {};
    const form = h('form', { class: 'stack', novalidate: true });
    if (intro) form.append(h('p', { class: 'hint' }, intro));
    for (const f of fields) {
      const id = `f-${f.name}`; let ctl;
      if (f.type === 'checks') {
        const boxes = f.options.map(([v, t]) => {
          const cb = h('input', { type: 'checkbox', value: String(v), checked: (f.value ?? []).includes(v) ? true : null });
          return { cb, node: h('label', { class: 'check' }, cb, h('span', {}, t)) };
        });
        ctl = h('div', { class: 'checks', id, role: 'group', 'aria-label': f.label }, boxes.map((b) => b.node));
        getters[f.name] = () => boxes.filter((b) => b.cb.checked).map((b) => b.cb.value);
      } else {
        ctl = f.type === 'select'
          ? h('select', { id }, f.options.map(([v, t]) => h('option', { value: v, selected: String(v) === String(f.value) }, t)))
          : f.type === 'textarea' ? h('textarea', { id, rows: 3 }, f.value ?? '')
            : h('input', { id, type: f.type ?? 'text', value: f.value ?? '', min: f.min, max: f.max, inputmode: f.inputmode, autocomplete: 'off' });
        getters[f.name] = () => ctl.value;
      }
      wraps[f.name] = h('div', { class: 'field' }, h('label', { for: id }, f.label), ctl, f.hint ? h('p', { class: 'hint' }, f.hint) : null);
      form.append(wraps[f.name]);
    }
    const values = () => Object.fromEntries(fields.map((f) => [f.name, getters[f.name]()]));
    const refresh = () => { const v = values(); for (const f of fields) if (f.when) wraps[f.name].hidden = !f.when(v); };
    form.addEventListener('input', refresh); form.addEventListener('change', refresh); refresh();
    const err = h('div', { class: 'msg err', role: 'alert', hidden: true });
    form.append(err, h('div', { class: 'row', style: 'justify-content:flex-end' },
      h('button', { class: 'btn', type: 'button', onclick: () => dlg.close() }, 'Cancelar'),
      h('button', { class: 'btn primary', type: 'submit' }, submitLabel)));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const v = values();
      const msg = fields.reduce((m, f) => m || (f.required && !String(v[f.name]).trim() && (!f.when || f.when(v)) ? `Falta: ${f.label}.` : ''), '') || validate?.(v) || '';
      if (msg) { err.textContent = msg; err.hidden = false; return; }
      close(v);
    });
    dlg.append(form);
    setTimeout(() => form.querySelector('input:not([type=checkbox]),select,textarea')?.focus(), 0);
  });
}

/** Elegir semanas de destino. `logs`: Map(semana → nº de entrenos registrados) para avisar. Devuelve number[] o null. */
export function pickWeeks({ title, intro, total, current, logs = new Map(), notes = new Map(), confirmLabel = 'Aplicar' }) {
  return openDialog(title, (dlg, close) => {
    const boxes = [];
    const grid = h('div', { class: 'checks' });
    for (let n = 1; n <= total; n++) {
      if (n === current) continue;
      const cb = h('input', { type: 'checkbox', value: String(n) }); boxes.push(cb);
      grid.append(h('label', { class: 'check' }, cb, h('span', {}, `Semana ${n}`, logs.get(n) ? ` · ${logs.get(n)} registro(s)` : '', notes.get(n) ? ` · ${notes.get(n)}` : '')));
      cb.addEventListener('change', () => { const adj = boxes.filter((b) => b.checked && notes.has(Number(b.value))).map((b) => `S${b.value}`); caution.textContent = adj.length ? `Vas a sustituir semanas con cargas ajustadas por recomendaciones: ${adj.join(', ')}. Se perderán esos ajustes.` : ''; caution.hidden = !adj.length; });
    }
    const warn = h('p', { class: 'hint' }, 'Los entrenos ya registrados no se modifican: conservan lo que se prescribió ese día.');
    const err = h('div', { class: 'msg err', role: 'alert', hidden: true });
    const caution = h('div', { class: 'msg', role: 'status', hidden: true });
    dlg.append(h('div', { class: 'stack' }, intro ? h('p', {}, intro) : null,
      h('div', { class: 'row' }, h('button', { class: 'btn sm', type: 'button', onclick: () => boxes.forEach((b) => { b.checked = true; }) }, 'Todas'),
        h('button', { class: 'btn sm', type: 'button', onclick: () => boxes.forEach((b) => { b.checked = false; }) }, 'Ninguna')),
      grid, caution, warn, err,
      h('div', { class: 'row', style: 'justify-content:flex-end' },
        h('button', { class: 'btn', type: 'button', onclick: () => dlg.close() }, 'Cancelar'),
        h('button', { class: 'btn primary', type: 'button', onclick: () => {
          const sel = boxes.filter((b) => b.checked).map((b) => Number(b.value));
          if (!sel.length) { err.textContent = 'Elige al menos una semana.'; err.hidden = false; return; }
          close(sel);
        } }, confirmLabel))));
  });
}

/** Elegir un ejercicio existente o crear uno nuevo. `exercises`: lista de la biblioteca (no archivados).
 *  Devuelve {exerciseId} | {name, muscle} | null. Avisa si el nombre escrito se parece a uno existente. */
export function pickExercise(exercises) {
  return openDialog('Añadir ejercicio', (dlg, close) => {
    const q = h('input', { type: 'text', id: 'ex-q', placeholder: 'Buscar o escribir el nombre', autocomplete: 'off' });
    const muscle = h('select', { id: 'ex-m' }, h('option', { value: '' }, 'Todos los músculos'), MUSCLES.map((m) => h('option', { value: m.id }, m.label)));
    const list = h('div', { class: 'exlist' }); const hints = h('div', { class: 'stack' }); const create = h('button', { class: 'btn primary', type: 'button' });
    const draw = () => {
      const t = q.value.trim(), tl = t.toLowerCase(), key = exerciseKey(t), m = muscle.value;
      const rows = exercises.filter((e) => (!tl || e.name.toLowerCase().includes(tl) || (key && e.nameKey.includes(key))) && (!m || e.primaryMuscle === m || (e.secondaryMuscles ?? []).includes(m))).slice(0, 40);
      list.replaceChildren(...(rows.length ? rows.map((e) => h('button', { type: 'button', onclick: () => close({ exerciseId: e.id }) },
        h('strong', {}, e.name), e.primaryMuscle ? h('span', { class: 'muted', style: 'display:block;font-size:.78rem' }, muscleLabel(e.primaryMuscle)) : null))
        : [h('p', { class: 'hint' }, exercises.length ? 'Ningún ejercicio coincide.' : 'Tu biblioteca está vacía. Crea el primero abajo.')]));
      const exact = t && exercises.some((e) => e.nameKey === key);
      const similar = t && !exact ? findSimilar(t, exercises) : [];
      hints.replaceChildren(...(similar.length ? [h('div', { class: 'msg' }, '¿Quisiste decir ',
        similar.map((e, i) => [i ? ' o ' : '', h('button', { class: 'btn sm', type: 'button', onclick: () => close({ exerciseId: e.id }) }, e.name)]), '?')] : []));
      create.hidden = !t || exact; create.textContent = t ? `Crear «${t}» y añadir` : '';
    };
    create.onclick = () => { if (q.value.trim()) close({ name: q.value.trim(), muscle: muscle.value }); };
    q.addEventListener('input', draw); muscle.addEventListener('change', draw); draw();
    dlg.append(h('div', { class: 'stack' },
      h('div', { class: 'field' }, h('label', { for: 'ex-q' }, 'Ejercicio'), q),
      h('div', { class: 'field' }, h('label', { for: 'ex-m' }, 'Músculo'), muscle, h('p', { class: 'hint' }, 'Filtra la lista y se asigna al ejercicio si lo creas nuevo.')),
      list, hints,
      h('div', { class: 'row', style: 'justify-content:space-between' },
        h('a', { href: '#/biblioteca', onclick: () => close(null) }, 'Gestionar biblioteca'),
        h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', onclick: () => dlg.close() }, 'Cancelar'), create))));
    setTimeout(() => q.focus(), 0);
  });
}
