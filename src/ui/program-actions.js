// Acciones sobre programas compartidas por la lista y el detalle.
import { h, confirmDialog } from './dom.js';
import { formDialog } from './dialogs.js';
import { act } from './actions.js';
import { ProgramEditor } from '../services/program-editor-service.js';
import { STRUCTURES } from '../domain/program-ops.js';

const today = () => { const d = new Date(), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
export const editorFor = (ctx) => new ProgramEditor(ctx.repo, ctx.session.userId);

export async function newProgram(ctx) {
  const v = await formDialog({
    title: 'Nuevo programa', submitLabel: 'Crear',
    fields: [
      { name: 'name', label: 'Nombre', required: true },
      { name: 'structure', label: 'Estructura', type: 'select', value: 'torsopierna', options: Object.entries(STRUCTURES).map(([k, s]) => [k, s.label]),
        hint: 'Solo crea los nombres de las sesiones; luego puedes cambiarlos todos.' },
      { name: 'sessionCount', label: 'Sesiones por semana', type: 'number', value: '3', min: 1, max: 7, inputmode: 'numeric', when: (x) => x.structure === 'custom' },
      { name: 'durationWeeks', label: 'Semanas', type: 'number', value: '8', min: 1, max: 52, inputmode: 'numeric' },
      { name: 'startDate', label: 'Inicio', type: 'date', value: today() },
      { name: 'intensityScale', label: 'Escala de esfuerzo por defecto', type: 'select', value: 'RPE', options: [['RPE', 'RPE'], ['RIR', 'RIR']] },
    ],
  });
  if (!v) return null;
  let id = null;
  await act(ctx, async () => { id = await editorFor(ctx).createProgram(v); }, 'Programa creado.');
  return id;
}

export async function editData(ctx, p) {
  const v = await formDialog({
    title: p.isTemplate ? 'Datos de la plantilla' : 'Datos del programa',
    fields: [
      { name: 'name', label: 'Nombre', required: true, value: p.name },
      ...(p.isTemplate ? [] : [{ name: 'startDate', label: 'Inicio', type: 'date', value: p.startDate ?? '' }]),
      { name: 'notes', label: 'Notas', type: 'textarea', value: p.notes ?? '' },
    ],
  });
  if (v) await act(ctx, () => editorFor(ctx).updateProgram(p.id, v), 'Datos guardados.');
}

export async function duplicate(ctx, p) {
  const v = await formDialog({ title: p.isTemplate ? 'Duplicar plantilla' : 'Duplicar programa', submitLabel: 'Duplicar',
    intro: 'Se copia la programación completa. Los entrenos registrados no se copian.',
    fields: [{ name: 'name', label: 'Nombre de la copia', required: true, value: `${p.name} (copia)` }] });
  if (v) await act(ctx, () => editorFor(ctx).duplicateProgram(p.id, v), 'Copia creada.');
}

export async function makeTemplate(ctx, p) {
  const v = await formDialog({ title: 'Guardar como plantilla', submitLabel: 'Guardar',
    intro: 'La plantilla guarda la programación sin fechas ni registros, para reutilizarla.',
    fields: [{ name: 'name', label: 'Nombre de la plantilla', required: true, value: `${p.name} (plantilla)` }] });
  if (v) await act(ctx, () => editorFor(ctx).saveAsTemplate(p.id, v), 'Plantilla guardada.');
}

export async function useTemplate(ctx, p) {
  const v = await formDialog({ title: 'Crear programa desde plantilla', submitLabel: 'Crear', fields: [
    { name: 'name', label: 'Nombre del programa', required: true, value: p.name.replace(/ \(plantilla\)$/, '') },
    { name: 'startDate', label: 'Inicio', type: 'date', value: today() }] });
  if (!v) return null;
  let id = null;
  await act(ctx, async () => { id = await editorFor(ctx).createFromTemplate(p.id, v); }, 'Programa creado.');
  return id;
}

export async function toggleArchive(ctx, p) {
  const to = p.status === 'archived' ? 'active' : 'archived';
  await act(ctx, () => editorFor(ctx).setProgramStatus(p.id, to), to === 'archived' ? 'Programa archivado.' : 'Programa activado.');
}

export async function remove(ctx, p) {
  const ok = await confirmDialog({ title: `Eliminar «${p.name}»`, confirmLabel: 'Eliminar', danger: true,
    body: h('p', {}, 'Desaparecerá de tus listas. Sus entrenos registrados se conservan en el histórico.') });
  if (!ok) return false;
  return act(ctx, () => editorFor(ctx).deleteProgram(p.id), 'Eliminado.');
}
