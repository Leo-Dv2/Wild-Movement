import { h, confirmDialog } from '../dom.js';
import { chevronMeter } from '../chevrons.js';
import { act } from '../actions.js';
import * as A from '../program-actions.js';
import { MUSCLES } from '../../domain/muscles.js';
import { plannedVolume, volumeStatus, blocksError } from '../../domain/program-ops.js';
import { currentWeek } from '../../domain/schedule.js';
import { VolumeSettings } from '../../services/volume-settings-service.js';
import { PROGRESSION_MODELS, DEFAULT_RULES } from '../../domain/progression.js';

const SECTIONS = [['semanas', 'Semanas'], ['bloques', 'Bloques'], ['volumen', 'Volumen'], ['progresion', 'Progresión'], ['historial', 'Historial']];
const lastSection = new Map();
const fmt = (iso) => new Date(iso).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });

export async function programDetailView(ctx, programId) {
  const ed = A.editorFor(ctx);
  let tree;
  try { tree = await ed.loadTree(programId); } catch {
    return h('div', {}, h('a', { class: 'crumb', href: '#/programas' }, '← Programas'), h('div', { class: 'msg err' }, 'Este programa ya no existe.'));
  }
  const p = tree.program;
  const section = lastSection.get(programId) ?? 'semanas';
  const logs = await ed.logsPerWeek(programId);
  const vset = await new VolumeSettings(ctx.repo, ctx.session.userId).get();
  const cw = p.isTemplate ? null : currentWeek(p.startDate, p.durationWeeks);
  const counts = (w) => `${w.sessions.length} ses · ${w.sessions.reduce((a, s) => a + s.exercises.length, 0)} ej`;

  const header = h('header', { class: 'page-head' },
    h('a', { class: 'crumb', href: '#/programas' }, '← Programas'),
    h('div', { class: 'card-head' }, h('h1', {}, p.name),
      h('span', { class: `badge ${p.status === 'active' && !p.isTemplate ? 'on' : ''}` }, p.isTemplate ? 'Plantilla' : { active: 'Activo', draft: 'Borrador', archived: 'Archivado' }[p.status])),
    h('p', {}, p.isTemplate ? `${p.durationWeeks} semanas · sin fechas` : `Semana ${cw} de ${p.durationWeeks}${p.startDate ? ` · inicio ${p.startDate.split('-').reverse().join('/')}` : ''}`),
    p.isTemplate ? null : h('div', { style: 'margin-top:6px' }, chevronMeter(cw, p.durationWeeks)),
    p.notes ? h('p', { class: 'hint' }, p.notes) : null,
    h('div', { class: 'actions' },
      h('button', { class: 'btn sm', type: 'button', onclick: () => A.editData(ctx, p) }, 'Editar datos'),
      h('button', { class: 'btn sm', type: 'button', onclick: () => A.duplicate(ctx, p) }, 'Duplicar'),
      p.isTemplate ? null : h('button', { class: 'btn sm', type: 'button', onclick: () => A.makeTemplate(ctx, p) }, 'Guardar como plantilla'),
      p.isTemplate ? null : h('button', { class: 'btn sm', type: 'button', onclick: () => A.toggleArchive(ctx, p) }, p.status === 'archived' ? 'Reactivar' : 'Archivar'),
      h('button', { class: 'btn sm danger', type: 'button', onclick: async () => { if (await A.remove(ctx, p)) location.hash = '#/programas'; } }, 'Eliminar')));

  const seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Secciones' }, SECTIONS.map(([k, label]) =>
    h('button', { type: 'button', 'aria-pressed': k === section ? 'true' : 'false', onclick: () => { lastSection.set(programId, k); ctx.rerender(); } }, label)));

  // ----- Semanas -----
  const weeksSection = () => {
    const last = tree.weeks.at(-1);
    const out = h('div', {});
    for (const b of tree.blocks) {
      const ws = tree.weeks.filter((w) => w.blockId === b.id);
      out.append(h('h3', {}, `${b.name} · ${b.startWeek === b.endWeek ? `semana ${b.startWeek}` : `semanas ${b.startWeek}–${b.endWeek}`}`),
        h('div', { class: 'weekgrid' }, ws.map((w) => h('a', { class: 'weekchip', href: `#/programas/${programId}/semana/${w.number}`, 'aria-current': w.number === cw ? 'true' : null },
          h('strong', {}, `S${w.number}`), h('span', {}, counts(w)), logs.get(w.number) ? h('span', {}, `${logs.get(w.number)} registro(s)`) : null))));
    }
    out.append(h('div', { class: 'actions' },
      h('button', { class: 'btn sm primary', type: 'button', disabled: p.durationWeeks >= 52, onclick: () => act(ctx, () => ed.addWeek(programId, { copyFromWeek: last.number }), 'Semana añadida.') }, '+ Semana (copia de la última)'),
      h('button', { class: 'btn sm', type: 'button', disabled: p.durationWeeks >= 52, onclick: () => act(ctx, () => ed.addWeek(programId, { copyFromWeek: null }), 'Semana vacía añadida.') }, '+ Semana vacía'),
      h('button', { class: 'btn sm danger', type: 'button', disabled: p.durationWeeks < 2, onclick: async () => {
        const n = logs.get(last.number);
        const ok = await confirmDialog({ title: `Quitar la semana ${last.number}`, confirmLabel: 'Quitar', danger: true,
          body: h('p', {}, `Se eliminará su programación${n ? `. Tiene ${n} entreno(s) registrado(s): se conservan en el histórico` : ''}.`) });
        if (ok) act(ctx, () => ed.removeLastWeek(programId), 'Semana eliminada.');
      } }, 'Quitar última semana')));
    return out;
  };

  // ----- Bloques -----
  const blocksSection = () => {
    const rows = tree.blocks.map((b) => ({ id: b.id, name: b.name, weeks: b.endWeek - b.startWeek + 1 }));
    const box = h('div', { class: 'stack' }); const status = h('p', { class: 'status', 'aria-live': 'polite' });
    const save = h('button', { class: 'btn primary', type: 'button', onclick: () => act(ctx, () => ed.setBlocks(programId, rows), 'Bloques guardados.') }, 'Guardar bloques');
    const draw = () => {
      box.replaceChildren(...rows.map((r, i) => h('div', { class: 'blockrow' },
        h('label', {}, 'Nombre', h('input', { type: 'text', value: r.name, oninput: (e) => { r.name = e.target.value; check(); } })),
        h('label', {}, 'Semanas', h('input', { type: 'text', inputmode: 'numeric', value: String(r.weeks), oninput: (e) => { r.weeks = parseInt(e.target.value, 10) || 0; check(); } })),
        h('button', { class: 'btn sm danger', type: 'button', disabled: rows.length < 2, 'aria-label': `Quitar ${r.name}`, onclick: () => {
          const [gone] = rows.splice(i, 1); (rows[i - 1] ?? rows[0]).weeks += gone.weeks; draw(); check();
        } }, 'Quitar'))));
    };
    const check = () => {
      const err = blocksError(rows.map((r) => ({ ...r, weeks: Number(r.weeks) })), p.durationWeeks);
      const total = rows.reduce((a, r) => a + (Number(r.weeks) || 0), 0);
      status.textContent = err ?? `Total: ${total} de ${p.durationWeeks} semanas`;
      status.className = `status ${err ? 'err' : 'ok'}`; save.disabled = !!err;
    };
    draw(); check();
    return h('div', { class: 'stack' }, h('p', { class: 'hint' }, 'Un bloque agrupa semanas consecutivas (por ejemplo: acumulación, intensificación, descarga). Los bloques deben cubrir todas las semanas.'), box,
      h('div', { class: 'actions' },
        h('button', { class: 'btn sm', type: 'button', onclick: () => {
          const donor = [...rows].reverse().find((r) => r.weeks > 1);
          if (!donor) return; donor.weeks -= 1; rows.push({ name: `Bloque ${rows.length + 1}`, weeks: 1 }); draw(); check();
        } }, '+ Añadir bloque'), save), status);
  };

  // ----- Volumen -----
  const num = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace('.', ','));
  const volumeSection = () => {
    const vol = plannedVolume(tree, { secondaryWeight: vset.secondaryWeight });
    const used = MUSCLES.filter((m) => vol.some((w) => w.byMuscle[m.id]));
    if (!used.length) return h('div', { class: 'empty' }, h('h2', {}, 'Aún no hay series planificadas'), h('p', {}, 'Añade ejercicios con su músculo en el editor de semana y aquí verás el volumen por músculo.'));
    const table = h('table', { class: 'vol' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Músculo'), h('th', {}, 'Obj.'), vol.map((w) => h('th', {}, `S${w.number}`)))),
      h('tbody', {}, used.map((m) => h('tr', {}, h('td', {}, m.label), h('td', { class: 'muted' }, `${vset.targets[m.id][0]}–${vset.targets[m.id][1]}`),
        vol.map((w) => h('td', { class: volumeStatus(w.byMuscle[m.id], m.id, vset.targets) }, w.byMuscle[m.id] ? num(w.byMuscle[m.id]) : '')))),
      h('tr', {}, h('td', {}, h('strong', {}, 'Total')), h('td', {}), vol.map((w) => h('td', {}, h('strong', {}, w.total ? String(w.total) : ''))))));
    const w = vset.secondaryWeight;
    return h('div', { class: 'stack' }, h('div', { class: 'scroll-x' }, table),
      h('p', { class: 'hint' }, 'Naranja: dentro del objetivo · gris: por debajo · negro: por encima.'),
      h('p', { class: 'hint' }, w === 0 ? 'Solo cuentan las series del músculo principal de cada ejercicio.' : `Cada serie cuenta 1 en el músculo principal y ${w === 1 ? '1' : '0,5'} en cada secundario. `,
        h('a', { href: '#/ajustes' }, 'Cambiar objetivos y criterio en Ajustes')));
  };

  // ----- Progresión -----
  const progressionSection = () => {
    const r = { ...DEFAULT_RULES, ...(p.progressionRules ?? {}) };
    const model = h('select', { id: 'pr-model' }, PROGRESSION_MODELS.map(([k, t]) => h('option', { value: k, selected: k === r.model }, t)));
    const inc = h('input', { id: 'pr-inc', type: 'text', inputmode: 'decimal', value: String(r.incrementKg).replace('.', ',') });
    const stall = h('input', { id: 'pr-stall', type: 'text', inputmode: 'numeric', value: String(r.stallSessions) });
    return h('div', { class: 'stack' },
      h('p', { class: 'hint' }, 'Reglas con las que la app te recomienda cómo progresar al terminar cada entreno. Nunca cambia el programa sin que tú lo aceptes.'),
      h('div', { class: 'field' }, h('label', { for: 'pr-model' }, 'Modelo de progresión'), model,
        h('p', { class: 'hint' }, 'Doble progresión: sube la carga al completar todas las series en el máximo del rango con el esfuerzo objetivo. Por peso: sube al completar todas las series dentro del rango. Por repeticiones: nunca propone cambiar la carga.')),
      h('div', { class: 'field' }, h('label', { for: 'pr-inc' }, 'Incremento de carga (kg)'), inc, h('p', { class: 'hint' }, 'Cada ejercicio puede tener el suyo en la biblioteca.')),
      h('div', { class: 'field' }, h('label', { for: 'pr-stall' }, 'Sesiones para detectar estancamiento'), stall, h('p', { class: 'hint' }, 'Se avisa si en ese número de sesiones no mejoras ni la carga ni las repeticiones.')),
      h('div', { class: 'actions' }, h('button', { class: 'btn primary', type: 'button', onclick: () => act(ctx, () => ed.setProgressionRules(programId, { model: model.value, incrementKg: inc.value, stallSessions: stall.value }), 'Reglas guardadas.') }, 'Guardar reglas')));
  };

  // ----- Historial -----
  const historySection = async () => {
    const revs = await ed.history(programId);
    return h('div', { class: 'stack' }, h('p', { class: 'hint' }, 'Registro de modificaciones de la programación. Los entrenos ya realizados no cambian.'),
      revs.map((r) => h('div', { class: 'rev' }, h('strong', {}, `Revisión ${r.revision}`), h('span', { class: 'muted' }, ` · ${fmt(r.updatedAt)}`), h('div', {}, r.summary),
        r.changes.length > 1 ? h('details', {}, h('summary', {}, 'Ver cambios'), h('ul', {}, r.changes.map((c) => h('li', {}, c.label)))) : null)));
  };

  const content = section === 'bloques' ? blocksSection() : section === 'volumen' ? volumeSection() : section === 'progresion' ? progressionSection() : section === 'historial' ? await historySection() : weeksSection();
  return h('div', {}, header, seg, content);
}
