import { h } from './dom.js';
import { MUSCLES } from '../domain/muscles.js';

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

/** Formulario en diálogo. Devuelve los valores (texto) o null si se cancela. */
export function formDialog({ title, intro, fields, submitLabel = 'Guardar' }) {
  return openDialog(title, (dlg, close) => {
    const controls = {}; const wraps = {};
    const form = h('form', { class: 'stack', novalidate: true });
    if (intro) form.append(h('p', { class: 'hint' }, intro));
    for (const f of fields) {
      const id = `f-${f.name}`;
      const ctl = f.type === 'select'
        ? h('select', { id }, f.options.map(([v, t]) => h('option', { value: v, selected: String(v) === String(f.value) }, t)))
        : f.type === 'textarea' ? h('textarea', { id, rows: 3 }, f.value ?? '')
          : h('input', { id, type: f.type ?? 'text', value: f.value ?? '', min: f.min, max: f.max, inputmode: f.inputmode, autocomplete: 'off' });
      controls[f.name] = ctl;
      wraps[f.name] = h('div', { class: 'field' }, h('label', { for: id }, f.label), ctl, f.hint ? h('p', { class: 'hint' }, f.hint) : null);
      form.append(wraps[f.name]);
    }
    const values = () => Object.fromEntries(fields.map((f) => [f.name, controls[f.name].value]));
    const refresh = () => { const v = values(); for (const f of fields) if (f.when) wraps[f.name].hidden = !f.when(v); };
    form.addEventListener('input', refresh); form.addEventListener('change', refresh); refresh();
    const err = h('div', { class: 'msg err', role: 'alert', hidden: true });
    form.append(err, h('div', { class: 'row', style: 'justify-content:flex-end' },
      h('button', { class: 'btn', type: 'button', onclick: () => dlg.close() }, 'Cancelar'),
      h('button', { class: 'btn primary', type: 'submit' }, submitLabel)));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const v = values();
      const msg = fields.reduce((m, f) => m || (f.required && !String(v[f.name]).trim() && (!f.when || f.when(v)) ? `Falta: ${f.label}.` : ''), '');
      if (msg) { err.textContent = msg; err.hidden = false; return; }
      close(v);
    });
    dlg.append(form);
    setTimeout(() => form.querySelector('input,select,textarea')?.focus(), 0);
  });
}

/** Elegir semanas de destino. `logs`: Map(semana → nº de entrenos registrados) para avisar. Devuelve number[] o null. */
export function pickWeeks({ title, intro, total, current, logs = new Map(), confirmLabel = 'Aplicar' }) {
  return openDialog(title, (dlg, close) => {
    const boxes = [];
    const grid = h('div', { class: 'checks' });
    for (let n = 1; n <= total; n++) {
      if (n === current) continue;
      const cb = h('input', { type: 'checkbox', value: String(n) }); boxes.push(cb);
      grid.append(h('label', { class: 'check' }, cb, h('span', {}, `Semana ${n}`, logs.get(n) ? ` · ${logs.get(n)} registro(s)` : '')));
    }
    const warn = h('p', { class: 'hint' }, 'Los entrenos ya registrados no se modifican: conservan lo que se prescribió ese día.');
    const err = h('div', { class: 'msg err', role: 'alert', hidden: true });
    dlg.append(h('div', { class: 'stack' }, intro ? h('p', {}, intro) : null,
      h('div', { class: 'row' }, h('button', { class: 'btn sm', type: 'button', onclick: () => boxes.forEach((b) => { b.checked = true; }) }, 'Todas'),
        h('button', { class: 'btn sm', type: 'button', onclick: () => boxes.forEach((b) => { b.checked = false; }) }, 'Ninguna')),
      grid, warn, err,
      h('div', { class: 'row', style: 'justify-content:flex-end' },
        h('button', { class: 'btn', type: 'button', onclick: () => dlg.close() }, 'Cancelar'),
        h('button', { class: 'btn primary', type: 'button', onclick: () => {
          const sel = boxes.filter((b) => b.checked).map((b) => Number(b.value));
          if (!sel.length) { err.textContent = 'Elige al menos una semana.'; err.hidden = false; return; }
          close(sel);
        } }, confirmLabel))));
  });
}

/** Elegir un ejercicio existente o crear uno nuevo. Devuelve {exerciseId} | {name, muscle} | null. */
export async function pickExercise(repo) {
  const all = (await repo.list('exercises')).sort((a, b) => a.name.localeCompare(b.name, 'es'));
  return openDialog('Añadir ejercicio', (dlg, close) => {
    const q = h('input', { type: 'text', id: 'ex-q', placeholder: 'Buscar o escribir el nombre', autocomplete: 'off' });
    const list = h('div', { class: 'exlist' });
    const muscle = h('select', { id: 'ex-m' }, h('option', { value: '' }, 'Músculo (opcional)'), MUSCLES.map((m) => h('option', { value: m.id }, m.label)));
    const draw = () => {
      const t = q.value.trim().toLowerCase();
      const rows = all.filter((e) => !t || e.name.toLowerCase().includes(t)).slice(0, 40);
      list.replaceChildren(...(rows.length ? rows.map((e) => h('button', { type: 'button', onclick: () => close({ exerciseId: e.id }) }, e.name))
        : [h('p', { class: 'hint' }, all.length ? 'Ningún ejercicio coincide. Puedes crearlo abajo.' : 'Aún no tienes ejercicios. Créalo abajo.')]));
    };
    q.addEventListener('input', draw); draw();
    dlg.append(h('div', { class: 'stack' },
      h('div', { class: 'field' }, h('label', { for: 'ex-q' }, 'Ejercicio'), q), list,
      h('div', { class: 'field' }, h('label', { for: 'ex-m' }, 'Si es nuevo, ¿qué músculo trabaja?'), muscle),
      h('div', { class: 'row', style: 'justify-content:flex-end' },
        h('button', { class: 'btn', type: 'button', onclick: () => dlg.close() }, 'Cancelar'),
        h('button', { class: 'btn primary', type: 'button', onclick: () => { if (q.value.trim()) close({ name: q.value.trim(), muscle: muscle.value }); else q.focus(); } }, 'Crear y añadir'))));
    setTimeout(() => q.focus(), 0);
  });
}
