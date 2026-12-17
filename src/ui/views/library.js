import { h, confirmDialog, toast } from '../dom.js';
import { act } from '../actions.js';
import { formDialog } from '../dialogs.js';
import { ExerciseLibrary } from '../../services/exercise-library-service.js';
import { MUSCLES, muscleLabel } from '../../domain/muscles.js';
import { PATTERNS, EQUIPMENT, TYPES, labelOf } from '../../domain/catalog.js';
import { exerciseKey } from '../../domain/exercise.js';

const state = { q: '', muscle: '', equipment: '', pattern: '', archived: false }; // los filtros se conservan al repintar
const opts = (list, empty) => [['', empty], ...list];

export async function libraryView(ctx) {
  const lib = new ExerciseLibrary(ctx.repo, ctx.session.userId);
  const all = await lib.listWithUsage();
  const pairs = await lib.duplicates();
  const live = all.filter((e) => !e.archivedAt);

  // ---- formulario de ficha ----
  const form = (e) => formDialog({
    title: e ? 'Editar ejercicio' : 'Nuevo ejercicio', submitLabel: e ? 'Guardar' : 'Crear',
    fields: [
      { name: 'name', label: 'Nombre', required: true, value: e?.name ?? '' },
      { name: 'primaryMuscle', label: 'Músculo principal', type: 'select', value: e?.primaryMuscle ?? '', options: opts(MUSCLES.map((m) => [m.id, m.label]), 'Sin músculo asignado') },
      { name: 'secondaryMuscles', label: 'Músculos secundarios', type: 'checks', value: e?.secondaryMuscles ?? [], options: MUSCLES.map((m) => [m.id, m.label]) },
      { name: 'movementPattern', label: 'Patrón de movimiento', type: 'select', value: e?.movementPattern ?? '', options: opts(PATTERNS, '—') },
      { name: 'equipment', label: 'Equipamiento', type: 'select', value: e?.equipment ?? '', options: opts(EQUIPMENT, '—') },
      { name: 'type', label: 'Tipo', type: 'select', value: e?.type ?? '', options: opts(TYPES, '—') },
      { name: 'loadIncrementKg', label: 'Incremento de carga (kg, opcional)', inputmode: 'decimal', value: e?.loadIncrementKg != null ? String(e.loadIncrementKg).replace('.', ',') : '', hint: 'Para las recomendaciones de progresión. Vacío = el del programa.' },
      { name: 'videoUrl', label: 'Enlace de vídeo (opcional)', value: e?.videoUrl ?? '', hint: 'Debe empezar por http:// o https://' },
      { name: 'notes', label: 'Observaciones', type: 'textarea', value: e?.notes ?? '' },
    ],
    validate: (v) => (v.primaryMuscle && v.secondaryMuscles.includes(v.primaryMuscle) ? 'El músculo principal no puede ser también secundario.'
      : v.videoUrl.trim() && !/^https?:\/\/\S+$/i.test(v.videoUrl.trim()) ? 'El enlace debe empezar por http:// o https://.' : ''),
  });

  const edit = async (e) => { const v = await form(e); if (v) act(ctx, () => lib.update(e.id, v), 'Ejercicio guardado.'); };
  const create = async () => { const v = await form(null); if (v) act(ctx, () => lib.create(v), 'Ejercicio creado.'); };

  const mergeInto = async (src, tgt) => {
    const impact = await lib.mergeImpact(src.id);
    const ok = await confirmDialog({ title: `Unir «${src.name}» a «${tgt.name}»`, confirmLabel: 'Unir', danger: true,
      body: h('div', { class: 'stack' },
        h('p', {}, impact.exercises ? `En ${impact.programs} programa(s) se sustituirá por «${tgt.name}» (${impact.exercises} ejercicio(s)), con su anotación en el historial.` : `No se usa en ningún programa.`),
        h('p', { class: 'hint' }, `«${src.name}» desaparecerá de la biblioteca. Los entrenos ya registrados no se modifican.`)) });
    if (ok) act(ctx, () => lib.merge(src.id, tgt.id), 'Ejercicios unidos.');
  };
  const merge = async (src) => {
    const others = all.filter((x) => x.id !== src.id);
    if (!others.length) { toast('No hay otro ejercicio con el que unirlo.', 'err'); return; }
    const v = await formDialog({ title: `Unir «${src.name}» con otro`, submitLabel: 'Continuar',
      intro: 'Elige el ejercicio que se conserva. Útil para corregir duplicados o erratas.',
      fields: [{ name: 'target', label: 'Conservar este ejercicio', type: 'select', value: others[0].id, options: others.map((x) => [x.id, x.name]) }] });
    if (v) mergeInto(src, others.find((x) => x.id === v.target));
  };
  const remove = async (e) => {
    const ok = await confirmDialog({ title: `Eliminar «${e.name}»`, confirmLabel: 'Eliminar', danger: true,
      body: h('p', {}, e.programs || e.logs ? 'Este ejercicio se usa, así que no se puede eliminar. Archívalo o únelo a otro.' : 'Se eliminará de la biblioteca.') });
    if (ok) act(ctx, () => lib.remove(e.id), 'Ejercicio eliminado.');
  };
  const starter = async () => {
    const ok = await confirmDialog({ title: 'Añadir ejercicios básicos', confirmLabel: 'Añadir',
      body: h('div', { class: 'stack' }, h('p', {}, 'Se añaden unos 50 ejercicios comunes ya clasificados (músculos, patrón y equipamiento).'),
        h('p', { class: 'hint' }, 'No se duplican los que ya tengas. La clasificación es orientativa: puedes editar cualquier ejercicio.')) });
    if (ok) act(ctx, async () => { const r = await lib.addStarterPack(); toast(`${r.added} ejercicio(s) añadidos${r.skipped ? `, ${r.skipped} ya existían` : ''}.`); });
  };

  // ---- tarjetas y filtros ----
  const card = (e) => {
    const meta = [e.equipment && labelOf(EQUIPMENT, e.equipment), e.movementPattern && labelOf(PATTERNS, e.movementPattern), e.type && labelOf(TYPES, e.type)].filter(Boolean).join(' · ');
    const sec = (e.secondaryMuscles ?? []).map(muscleLabel).join(', ');
    return h('section', { class: `card lib-card ${e.archivedAt ? 'archived' : ''}` },
      h('div', { class: 'card-head' }, h('h3', {}, e.name),
        h('div', { class: 'row', style: 'gap:6px' }, e.primaryMuscle ? h('span', { class: 'badge on' }, muscleLabel(e.primaryMuscle)) : h('span', { class: 'badge' }, 'Sin músculo'),
          e.archivedAt ? h('span', { class: 'badge' }, 'Archivado') : null)),
      sec ? h('p', { class: 'hint' }, `Secundarios: ${sec}`) : null,
      meta ? h('p', { class: 'hint' }, meta) : null,
      e.notes ? h('p', { class: 'hint' }, e.notes) : null,
      e.videoUrl ? h('p', { class: 'hint' }, h('a', { href: e.videoUrl, target: '_blank', rel: 'noopener noreferrer' }, 'Ver vídeo')) : null,
      e.loadIncrementKg != null ? h('p', { class: 'hint' }, `Incremento de carga: ${String(e.loadIncrementKg).replace('.', ',')} kg`) : null,
      h('p', { class: 'hint' }, `${e.programs} programa(s) · ${e.logs} serie(s) registradas`),
      h('div', { class: 'actions' },
        h('button', { class: 'btn sm primary', type: 'button', onclick: () => edit(e) }, 'Editar'),
        h('button', { class: 'btn sm', type: 'button', onclick: () => merge(e) }, 'Unir con…'),
        h('button', { class: 'btn sm', type: 'button', onclick: () => act(ctx, () => (e.archivedAt ? lib.restore(e.id) : lib.archive(e.id)), e.archivedAt ? 'Ejercicio restaurado.' : 'Ejercicio archivado.') }, e.archivedAt ? 'Restaurar' : 'Archivar'),
        h('button', { class: 'btn sm danger', type: 'button', onclick: () => remove(e) }, 'Eliminar')));
  };

  const list = h('div', { class: 'stack', 'aria-live': 'polite' }); const count = h('p', { class: 'hint' });
  const draw = () => {
    const q = state.q.trim().toLowerCase(), key = exerciseKey(state.q);
    const rows = all.filter((e) => (state.archived || !e.archivedAt)
      && (!q || e.name.toLowerCase().includes(q) || (key && e.nameKey.includes(key)))
      && (!state.muscle || e.primaryMuscle === state.muscle || (e.secondaryMuscles ?? []).includes(state.muscle))
      && (!state.equipment || e.equipment === state.equipment) && (!state.pattern || e.movementPattern === state.pattern));
    count.textContent = `${rows.length} de ${state.archived ? all.length : live.length} ejercicio(s)`;
    list.replaceChildren(...(rows.length ? rows.map(card) : [h('div', { class: 'empty' }, h('h2', {}, all.length ? 'Ningún ejercicio coincide' : 'Tu biblioteca está vacía'),
      h('p', {}, all.length ? 'Prueba con otros filtros.' : 'Crea tus ejercicios o añade el pack básico para empezar más rápido.'))]));
  };
  const sel = (label, key, options) => h('label', { class: 'lib-sel' }, label,
    h('select', { onchange: (ev) => { state[key] = ev.target.value; draw(); } }, options.map(([v, t]) => h('option', { value: v, selected: state[key] === v }, t))));
  const search = h('input', { type: 'search', value: state.q, placeholder: 'Buscar ejercicio', 'aria-label': 'Buscar ejercicio', oninput: (ev) => { state.q = ev.target.value; draw(); } });
  draw();

  const dupBox = pairs.length ? h('details', { class: 'card', open: true },
    h('summary', {}, h('strong', {}, `Posibles duplicados (${pairs.length})`)),
    h('p', { class: 'hint' }, 'Nombres muy parecidos: podrían ser el mismo ejercicio con una errata.'),
    pairs.map(([a, b]) => h('div', { class: 'pair' }, h('p', {}, `«${a.name}» y «${b.name}»`),
      h('div', { class: 'actions' },
        h('button', { class: 'btn sm', type: 'button', onclick: () => mergeInto(a, b) }, `Unir en «${b.name}»`),
        h('button', { class: 'btn sm', type: 'button', onclick: () => mergeInto(b, a) }, `Unir en «${a.name}»`))))) : null;

  return h('div', {},
    h('header', { class: 'page-head' }, h('a', { class: 'crumb', href: '#/programas' }, '← Programas'), h('h1', {}, 'Biblioteca de ejercicios'),
      h('p', {}, 'Corrige, une y organiza tus ejercicios. Los programas se actualizan solos; el histórico no cambia.'),
      h('div', { class: 'actions' }, h('button', { class: 'btn primary', type: 'button', onclick: create }, '+ Nuevo ejercicio'),
        h('button', { class: 'btn', type: 'button', onclick: starter }, 'Añadir ejercicios básicos'))),
    dupBox,
    h('div', { class: 'lib-filters' }, search,
      sel('Músculo', 'muscle', opts(MUSCLES.map((m) => [m.id, m.label]), 'Todos')), sel('Equipamiento', 'equipment', opts(EQUIPMENT, 'Todos')), sel('Patrón', 'pattern', opts(PATTERNS, 'Todos')),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: state.archived ? true : null, onchange: (ev) => { state.archived = ev.target.checked; draw(); } }), h('span', {}, 'Mostrar archivados'))),
    count, list);
}
