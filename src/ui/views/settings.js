import { h, toast, confirmDialog, downloadText, readFile } from '../dom.js';
import { act } from '../actions.js';
import { syncCard } from './sync-card.js';
import { MUSCLES } from '../../domain/muscles.js';
import { VolumeSettings, SECONDARY_OPTIONS } from '../../services/volume-settings-service.js';
import { STORE_NAMES } from '../../data/schema.js';
import {
  createBackup, backupFileName, parseBackup, restoreBackup, hasUndoSnapshot, undoLastRestore,
} from '../../services/backup-service.js';
import { previewLegacyImport, runLegacyImport } from '../../services/legacy-import-service.js';
import { getTheme, setTheme } from '../theme.js';
import { APP_VERSION } from '../../version.js';

const errBox = (e) => h('div', { class: 'msg err', role: 'alert' }, e.message || 'Ha ocurrido un error.',
  e.details?.length ? h('ul', {}, e.details.slice(0, 8).map((d) => h('li', {}, d))) : null);

export async function settingsView(ctx) {
  const { repo, session, rerender } = ctx;
  const counts = Object.fromEntries(await Promise.all(STORE_NAMES.map(async (s) => [s, await repo.count(s)])));
  const persisted = navigator.storage?.persisted ? await navigator.storage.persisted() : null;

  // ---- Apariencia ----
  const themeSel = h('select', { id: 'theme', onchange: (e) => setTheme(e.target.value) },
    [['auto', 'Automático (según tu dispositivo)'], ['light', 'Claro'], ['dark', 'Oscuro']]
      .map(([v, t]) => h('option', { value: v, selected: v === getTheme() }, t)));

  // ---- Objetivos de volumen ----
  const vs = new VolumeSettings(repo, session.userId); const vset = await vs.get();
  const rowsIn = MUSCLES.map((m) => ({ m, lo: h('input', { type: 'text', inputmode: 'numeric', value: String(vset.targets[m.id][0]), 'aria-label': `${m.label}: mínimo` }),
    hi: h('input', { type: 'text', inputmode: 'numeric', value: String(vset.targets[m.id][1]), 'aria-label': `${m.label}: máximo` }) }));
  const volumeCard = h('section', { class: 'card' }, h('h2', {}, 'Objetivos de volumen'),
    h('p', { class: 'hint' }, 'Series semanales por músculo que usa el semáforo de la pestaña Volumen. Son valores orientativos: ajústalos a tu criterio.'),
    h('div', { class: 'field', style: 'margin-top:12px' }, h('label', { for: 'sec-w' }, 'Series de músculos secundarios'),
      h('select', { id: 'sec-w', onchange: (e) => act(ctx, () => vs.setSecondaryWeight(e.target.value), 'Criterio guardado.') },
        SECONDARY_OPTIONS.map(([v, t]) => h('option', { value: String(v), selected: v === vset.secondaryWeight }, t)))),
    h('div', { class: 'targets' }, h('span', { class: 'hint' }, 'Músculo'), h('span', { class: 'hint' }, 'Mín.'), h('span', { class: 'hint' }, 'Máx.'),
      rowsIn.map(({ m, lo, hi }) => [h('span', {}, m.label), lo, hi])),
    h('div', { class: 'row', style: 'margin-top:12px' },
      h('button', { class: 'btn primary', type: 'button', onclick: () => act(ctx, () => vs.setTargets(Object.fromEntries(rowsIn.map(({ m, lo, hi }) => [m.id, [parseInt(lo.value, 10), parseInt(hi.value, 10)]]))), 'Objetivos guardados.') }, 'Guardar objetivos'),
      h('button', { class: 'btn', type: 'button', onclick: async () => {
        const ok = await confirmDialog({ title: 'Restaurar objetivos', confirmLabel: 'Restaurar', body: h('p', {}, 'Los objetivos de todos los músculos volverán a los valores por defecto.') });
        if (ok) act(ctx, () => vs.resetTargets(), 'Valores por defecto restaurados.');
      } }, 'Restaurar por defecto')));

  const syncSection = await syncCard(ctx);

  // ---- Copia de seguridad ----
  const backupMsg = h('div', { 'aria-live': 'polite' });
  const exportBtn = h('button', { class: 'btn primary', type: 'button', onclick: async () => {
    try { downloadText(backupFileName(), JSON.stringify(await createBackup(repo), null, 1)); toast('Copia descargada.'); }
    catch (e) { backupMsg.replaceChildren(errBox(e)); }
  } }, 'Descargar copia');
  const fileIn = h('input', { type: 'file', accept: '.json,application/json', class: 'sr-only', id: 'bk-file', onchange: async (e) => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    backupMsg.replaceChildren();
    try {
      const { counts: c, exportedAt } = parseBackup(await readFile(f));
      const ok = await confirmDialog({
        title: 'Reemplazar todos los datos', danger: true, confirmLabel: 'Reemplazar',
        body: h('div', { class: 'stack' },
          h('p', {}, `Se sustituirán tus datos actuales por los de la copia (${exportedAt ? new Date(exportedAt).toLocaleDateString('es-ES') : 'sin fecha'}): ${c.programs} programas, ${c.workoutLogs} entrenamientos, ${c.setLogs} series.`),
          h('p', { class: 'hint' }, 'Antes se guarda una foto interna de tus datos actuales para que puedas deshacerlo.')),
      });
      if (!ok) return;
      await restoreBackup(repo, parseBackup(await readFile(f)).backup);
      toast('Copia importada.'); rerender();
    } catch (err) { backupMsg.replaceChildren(errBox(err)); }
  } });
  const undoBtn = (await hasUndoSnapshot(repo)) ? h('button', { class: 'btn', type: 'button', onclick: async () => {
    const ok = await confirmDialog({ title: 'Deshacer la última importación', confirmLabel: 'Deshacer', danger: true,
      body: h('p', {}, 'Volverás a los datos que tenías justo antes de importar la copia.') });
    if (!ok) return;
    try { await undoLastRestore(repo); toast('Importación deshecha.'); rerender(); } catch (e) { backupMsg.replaceChildren(errBox(e)); }
  } }, 'Deshacer última importación') : null;

  // ---- Importar desde el HTML antiguo ----
  const legacyText = h('textarea', { id: 'legacy', placeholder: 'Pega aquí la copia («Mostrar copia» en ⚙ del HTML antiguo)', spellcheck: 'false' });
  const legacyOut = h('div', { class: 'stack', 'aria-live': 'polite' });
  const legacyFile = h('input', { type: 'file', accept: '.json,.txt,application/json,text/plain', class: 'sr-only', id: 'lg-file', onchange: async (e) => {
    const f = e.target.files[0]; e.target.value = ''; if (f) legacyText.value = await readFile(f);
  } });
  const analyze = h('button', { class: 'btn', type: 'button', onclick: async () => {
    legacyOut.replaceChildren();
    try {
      const p = await previewLegacyImport(repo, legacyText.value.trim(), session.userId);
      const s = p.summary;
      const go = h('button', { class: 'btn primary', type: 'button', disabled: p.alreadyImported, onclick: async () => {
        go.disabled = true;
        try { await runLegacyImport(repo, legacyText.value.trim(), session.userId); toast('Datos importados.'); rerender(); }
        catch (e) { legacyOut.replaceChildren(errBox(e)); }
      } }, 'Importar');
      legacyOut.replaceChildren(
        p.alreadyImported ? h('div', { class: 'msg' }, 'Esta copia ya se importó antes. No se duplicará.') : null,
        h('dl', { class: 'facts' },
          h('dt', {}, 'Programas'), h('dd', {}, String(s.programas)),
          h('dt', {}, 'Semanas'), h('dd', {}, String(s.semanas)),
          h('dt', {}, 'Sesiones'), h('dd', {}, String(s.sesiones)),
          h('dt', {}, 'Ejercicios nuevos en la biblioteca'), h('dd', {}, String(s.ejerciciosNuevos)),
          h('dt', {}, 'Entrenamientos registrados'), h('dd', {}, String(s.entrenamientosRegistrados)),
          h('dt', {}, 'Series registradas'), h('dd', {}, String(s.seriesRegistradas))),
        ...p.warnings.map((w) => h('div', { class: 'msg' }, w)),
        h('p', { class: 'hint' }, 'El HTML antiguo no guardaba el día de cada entreno: se estima por la semana del programa.'), go);
    } catch (e) { legacyOut.replaceChildren(errBox(e)); }
  } }, 'Analizar copia');

  return h('div', {},
    h('header', { class: 'page-head' }, h('h1', {}, 'Ajustes')),
    h('div', { class: 'stack' },
      h('section', { class: 'card' }, h('h2', {}, 'Apariencia'),
        h('div', { class: 'field' }, h('label', { for: 'theme' }, 'Tema'), themeSel)),
      volumeCard,
      syncSection,
      h('section', { class: 'card' }, h('h2', {}, 'Copia de seguridad'),
        h('p', { class: 'hint' }, 'Tus datos viven solo en este dispositivo. Descarga una copia con regularidad.'),
        h('div', { class: 'row', style: 'margin-top:12px' }, exportBtn,
          h('label', { class: 'btn', for: 'bk-file', tabindex: '0', role: 'button', onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileIn.click(); } } }, 'Importar copia'), fileIn, undoBtn),
        h('div', { style: 'margin-top:12px' }, backupMsg)),
      h('section', { class: 'card' }, h('h2', {}, 'Importar desde la app antigua'),
        h('p', { class: 'hint' }, 'Convierte tu programación y registros del HTML anterior. Se añaden sin borrar nada de lo que ya tengas.'),
        h('div', { class: 'field', style: 'margin-top:12px' }, h('label', { for: 'legacy' }, 'Copia de la app antigua'), legacyText),
        h('div', { class: 'row', style: 'margin:12px 0' }, analyze,
          h('label', { class: 'btn', for: 'lg-file', tabindex: '0', role: 'button', onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); legacyFile.click(); } } }, 'Elegir archivo'), legacyFile),
        legacyOut),
      h('section', { class: 'card' }, h('h2', {}, 'Tus datos'),
        h('dl', { class: 'facts', style: 'margin-top:8px' },
          h('dt', {}, 'Programas'), h('dd', {}, String(counts.programs)),
          h('dt', {}, 'Ejercicios en la biblioteca'), h('dd', {}, String(counts.exercises)),
          h('dt', {}, 'Entrenamientos registrados'), h('dd', {}, String(counts.workoutLogs)),
          h('dt', {}, 'Series registradas'), h('dd', {}, String(counts.setLogs)),
          h('dt', {}, 'Almacenamiento protegido'), h('dd', {}, persisted == null ? 'No disponible' : persisted ? 'Sí' : 'No solicitado'))),
      h('p', { class: 'hint' }, `Wild Movement Training · versión ${APP_VERSION}`)));
}
