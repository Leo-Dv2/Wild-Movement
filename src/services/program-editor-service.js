// Edición de programas. Cada operación se guarda de forma atómica junto con su entrada en el historial
// de modificaciones (programRevisions). Los entrenos ya registrados NO se modifican nunca: guardan su
// propia foto (snapshot) de lo prescrito, y lo "eliminado" se archiva con borrado lógico.
import { newId, nowIso } from '../shared/ids.js';
import { AppError } from '../shared/errors.js';
import { exerciseKey, toNumber } from '../domain/exercise.js';
import { convertIntensityText } from '../domain/intensity.js';
import { validateRules } from '../domain/progression.js';
import { MUSCLE_IDS } from '../domain/muscles.js';

import {
  STRUCTURES, MAX_WEEKS, buildTree, cloneSessions, cloneProgramTree, byOrder, blocksError,
} from '../domain/program-ops.js';

const COALESCE_MS = 5 * 60 * 1000; // ediciones seguidas del mismo autor se agrupan en una revisión
const MAX_SETS = 12;
const fail = (msg) => { throw new AppError('VALIDATION', msg); };

function intIn(v, min, max, label) {
  const n = toNumber(v);
  if (n == null || !Number.isInteger(n) || n < min || n > max) fail(`${label} debe ser un número entre ${min} y ${max}.`);
  return n;
}
function optNum(v, min, max, label) {
  if (v == null || String(v).trim() === '') return null;
  const n = toNumber(v);
  if (n == null || n < min || n > max) fail(`${label} debe estar entre ${min} y ${max}.`);
  return n;
}
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
const todayStr = () => { const d = new Date(), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };

export class ProgramEditor {
  constructor(repo, userId) { this.repo = repo; this.userId = userId; }

  // ---------- utilidades internas ----------
  _base(t) { return { ownerId: this.userId, createdAt: t, updatedAt: t, deletedAt: null }; }
  _del(rec, t) { return { ...rec, deletedAt: t, updatedAt: t }; }

  async _raw(programId) {
    const where = { programId };
    const [program, blocks, weeks, sessions, prescribedExercises, prescribedSets, exercises] = await Promise.all([
      this.repo.get('programs', programId), this.repo.list('blocks', { where }), this.repo.list('weeks', { where }),
      this.repo.list('sessions', { where }), this.repo.list('prescribedExercises', { where }),
      this.repo.list('prescribedSets', { where }), this.repo.list('exercises'),
    ]);
    if (!program) throw new AppError('NOT_FOUND', 'El programa ya no existe.');
    return { program, blocks, weeks, sessions, prescribedExercises, prescribedSets, exercises };
  }

  async loadTree(programId) { return buildTree(await this._raw(programId)); }

  async _tree(programId) { const raw = await this._raw(programId); return { raw, tree: buildTree(raw) }; }

  async _hasLogsForRevision(programId, revision) {
    return (await this.repo.list('workoutLogs', { where: { programId } })).some((l) => l.revision === revision);
  }

  /** Construye `puts` + la entrada de historial del programa (sin escribir). */
  async _buildCommit(programId, change, puts = {}) {
    const t = nowIso();
    const program = (puts.programs ?? []).find((p) => p.id === programId) ?? (await this.repo.get('programs', programId));
    const revs = (await this.repo.list('programRevisions', { where: { programId } })).sort((a, b) => a.revision - b.revision);
    const last = revs.at(-1);
    const entry = { op: change.op, label: change.label, at: t };
    let rev;
    if (last && last.authorId === this.userId && Date.parse(t) - Date.parse(last.updatedAt) < COALESCE_MS
      && last.changes.length < 100 && !(await this._hasLogsForRevision(programId, last.revision))) {
      const changes = [...last.changes, entry];
      rev = { ...last, changes, summary: changes.length === 1 ? changes[0].label : `${changes.length} cambios`, updatedAt: t };
    } else {
      rev = { ...this._base(t), id: newId(), programId, revision: (last?.revision ?? 0) + 1, summary: change.label, changes: [entry], authorId: this.userId };
    }
    return {
      ...puts,
      programs: [{ ...program, updatedAt: t }, ...(puts.programs ?? []).filter((p) => p.id !== programId)],
      programRevisions: [rev],
    };
  }

  /** Guarda `puts` + la entrada de historial en una única operación atómica. */
  async _commit(programId, change, puts = {}) {
    await this.repo.insertRecords(await this._buildCommit(programId, change, puts));
  }

  /** Prepara (sin escribir) la sustitución de un ejercicio por otro en todos los programas, con su revisión en cada uno. */
  async planReplaceExercise(fromEx, toEx) {
    const t = nowIso();
    const rows = (await this.repo.list('prescribedExercises')).filter((p) => p.exerciseId === fromEx.id);
    const byProgram = new Map();
    for (const r of rows) { if (!byProgram.has(r.programId)) byProgram.set(r.programId, []); byProgram.get(r.programId).push(r); }
    let out = {}; let programs = 0;
    for (const [programId, list] of byProgram) {
      const moved = list.map((r) => ({ ...r, exerciseId: toEx.id, updatedAt: t }));
      if (await this.repo.get('programs', programId)) {
        programs++;
        out = this._concat(out, await this._buildCommit(programId, { op: 'exercise.merge', label: `«${fromEx.name}» unido a «${toEx.name}» (${list.length} ejercicio${list.length > 1 ? 's' : ''})` }, { prescribedExercises: moved }));
      } else out = this._concat(out, { prescribedExercises: moved });
    }
    return { puts: out, programs, exercises: rows.length };
  }

  _concat(...parts) {
    const out = {};
    for (const p of parts) for (const [k, v] of Object.entries(p)) out[k] = [...(out[k] ?? []), ...v];
    return out;
  }

  /** Marca como eliminados una sesión y todo lo que cuelga de ella. */
  _deleteSessions(raw, sessionIds, t) {
    const ids = new Set(sessionIds);
    const pes = raw.prescribedExercises.filter((p) => ids.has(p.sessionId));
    const peIds = new Set(pes.map((p) => p.id));
    return {
      sessions: raw.sessions.filter((s) => ids.has(s.id)).map((s) => this._del(s, t)),
      prescribedExercises: pes.map((p) => this._del(p, t)),
      prescribedSets: raw.prescribedSets.filter((s) => peIds.has(s.prescribedExerciseId)).map((s) => this._del(s, t)),
    };
  }

  // ---------- programas ----------
  async createProgram({ name, durationWeeks = 8, startDate, intensityScale = 'RPE', structure = 'custom', sessionCount = 3 }) {
    name = String(name ?? '').trim(); if (!name) fail('El programa necesita un nombre.');
    const dur = intIn(durationWeeks, 1, MAX_WEEKS, 'Las semanas');
    const start = startDate || todayStr(); if (!isDate(start)) fail('La fecha de inicio no es válida.');
    if (!['RPE', 'RIR'].includes(intensityScale)) fail('Escala no válida.');
    const preset = STRUCTURES[structure]; if (!preset) fail('Estructura no válida.');
    const names = structure === 'custom'
      ? Array.from({ length: intIn(sessionCount, 1, 7, 'Las sesiones por semana') }, (_, i) => `Sesión ${i + 1}`) : preset.sessions;
    const t = nowIso(); const b = () => this._base(t);
    const program = { ...b(), id: newId(), name, status: 'active', isTemplate: false, startDate: start, durationWeeks: dur, intensityScale, coachId: this.userId };
    const block = { ...b(), id: newId(), programId: program.id, name: 'Bloque 1', order: 0, startWeek: 1, endWeek: dur };
    const out = { programs: [program], blocks: [block], weeks: [], sessions: [], assignments: [], programRevisions: [] };
    for (let n = 1; n <= dur; n++) {
      const w = { ...b(), id: newId(), programId: program.id, blockId: block.id, number: n };
      out.weeks.push(w);
      names.forEach((nm, i) => out.sessions.push({ ...b(), id: newId(), programId: program.id, weekId: w.id, name: nm, order: i }));
    }
    out.assignments.push({ ...b(), id: newId(), programId: program.id, athleteId: this.userId, coachId: this.userId, status: 'active', startDate: start });
    out.programRevisions.push({ ...b(), id: newId(), programId: program.id, revision: 1, authorId: this.userId, summary: 'Programa creado', changes: [{ op: 'create', label: 'Programa creado', at: t }] });
    await this.repo.insertRecords(out);
    return program.id;
  }

  async _duplicate(programId, { name, asTemplate, startDate, status, label }) {
    const { raw, tree } = await this._tree(programId);
    name = String(name ?? '').trim() || `${raw.program.name} (copia)`;
    const t = nowIso(); const b = () => this._base(t);
    const start = asTemplate ? null : (startDate || todayStr());
    if (start && !isDate(start)) fail('La fecha de inicio no es válida.');
    const program = {
      ...b(), id: newId(), name, status, isTemplate: asTemplate, startDate: start, durationWeeks: raw.program.durationWeeks,
      intensityScale: raw.program.intensityScale, coachId: this.userId, ...(raw.program.notes ? { notes: raw.program.notes } : {}),
    };
    const out = cloneProgramTree(tree, { program, userId: this.userId, now: t });
    out.programRevisions = [{ ...b(), id: newId(), programId: program.id, revision: 1, authorId: this.userId, summary: label(raw.program.name), changes: [{ op: 'create', label: label(raw.program.name), at: t }] }];
    if (!asTemplate) out.assignments = [{ ...b(), id: newId(), programId: program.id, athleteId: this.userId, coachId: this.userId, status: 'active', startDate: start }];
    await this.repo.insertRecords(out);
    return program.id;
  }
  duplicateProgram(id, { name } = {}) {
    return this._duplicate(id, { name, asTemplate: false, status: 'draft', label: (n) => `Duplicado desde «${n}»` });
  }
  saveAsTemplate(id, { name } = {}) {
    return this._duplicate(id, { name, asTemplate: true, status: 'draft', label: (n) => `Plantilla creada desde «${n}»` });
  }
  createFromTemplate(id, { name, startDate } = {}) {
    return this._duplicate(id, { name, asTemplate: false, startDate, status: 'active', label: (n) => `Creado desde la plantilla «${n}»` });
  }

  async updateProgram(programId, { name, startDate, notes }) {
    const program = await this.repo.get('programs', programId); if (!program) throw new AppError('NOT_FOUND', 'El programa ya no existe.');
    name = String(name ?? '').trim(); if (!name) fail('El programa necesita un nombre.');
    if (startDate && !isDate(startDate)) fail('La fecha de inicio no es válida.');
    const next = { ...program, name, startDate: program.isTemplate ? null : (startDate || null), notes: notes?.trim() || null };
    await this._commit(programId, { op: 'program.update', label: 'Datos del programa editados' }, { programs: [next] });
  }

  /** Reglas de progresión del programa: {model, incrementKg, stallSessions}. */
  async setProgressionRules(programId, rules) {
    const err = validateRules(rules); if (err) fail(err);
    const program = await this.repo.get('programs', programId); if (!program) throw new AppError('NOT_FOUND', 'El programa ya no existe.');
    const next = { model: rules.model, incrementKg: toNumber(rules.incrementKg), stallSessions: Number(rules.stallSessions) };
    await this._commit(programId, { op: 'program.rules', label: 'Reglas de progresión editadas' }, { programs: [{ ...program, progressionRules: next }] });
  }

  async setProgramStatus(programId, status) {
    if (!['active', 'draft', 'archived'].includes(status)) fail('Estado no válido.');
    const program = await this.repo.get('programs', programId);
    const label = { active: 'Programa activado', draft: 'Programa pasado a borrador', archived: 'Programa archivado' }[status];
    await this._commit(programId, { op: 'program.status', label }, { programs: [{ ...program, status }] });
  }

  /** Elimina el programa de las listas. Sus datos y registros se conservan (borrado lógico). */
  async deleteProgram(programId) {
    const t = nowIso();
    const program = await this.repo.get('programs', programId); if (!program) return;
    const assignments = await this.repo.list('assignments', { where: { programId } });
    await this.repo.insertRecords({ programs: [this._del(program, t)], assignments: assignments.map((a) => this._del(a, t)) });
  }

  async logsPerWeek(programId) {
    const [logs, weeks] = await Promise.all([this.repo.list('workoutLogs', { where: { programId } }), this.repo.list('weeks', { where: { programId } })]);
    const num = new Map(weeks.map((w) => [w.id, w.number])); const out = new Map();
    for (const l of logs) { const n = num.get(l.weekId); if (n) out.set(n, (out.get(n) ?? 0) + 1); }
    return out;
  }

  async history(programId) {
    return (await this.repo.list('programRevisions', { where: { programId } })).sort((a, b) => b.revision - a.revision);
  }

  // ---------- bloques ----------
  async setBlocks(programId, list) {
    const { raw } = await this._tree(programId);
    const norm = list.map((b) => ({ ...b, name: String(b.name ?? '').trim(), weeks: Number(b.weeks) }));
    const err = blocksError(norm, raw.program.durationWeeks); if (err) fail(err);
    const t = nowIso(); const keep = new Set(norm.map((b) => b.id).filter(Boolean));
    const puts = { blocks: raw.blocks.filter((b) => !keep.has(b.id)).map((b) => this._del(b, t)), weeks: [] };
    let start = 1; const weekBlock = new Map();
    norm.forEach((b, i) => {
      const old = raw.blocks.find((x) => x.id === b.id);
      const rec = { ...(old ?? this._base(t)), id: old?.id ?? newId(), programId, name: b.name, order: i, startWeek: start, endWeek: start + b.weeks - 1, updatedAt: t };
      puts.blocks.push(rec);
      for (let n = start; n < start + b.weeks; n++) weekBlock.set(n, rec.id);
      start += b.weeks;
    });
    for (const w of raw.weeks) if (weekBlock.get(w.number) !== w.blockId) puts.weeks.push({ ...w, blockId: weekBlock.get(w.number), updatedAt: t });
    await this._commit(programId, { op: 'blocks.set', label: 'Bloques reorganizados' }, puts);
  }

  // ---------- semanas ----------
  /** Añade una semana al final. `copyFromWeek`: número de semana a copiar, o null para una semana vacía. */
  async addWeek(programId, { copyFromWeek = null } = {}) {
    const { raw, tree } = await this._tree(programId);
    const n = raw.program.durationWeeks + 1; if (n > MAX_WEEKS) fail(`Un programa admite como máximo ${MAX_WEEKS} semanas.`);
    const t = nowIso(); const lastBlock = tree.blocks.at(-1);
    const week = { ...this._base(t), id: newId(), programId, blockId: lastBlock.id, number: n };
    const puts = { weeks: [week], blocks: [{ ...lastBlock, endWeek: n, updatedAt: t }], programs: [{ ...raw.program, durationWeeks: n }] };
    if (copyFromWeek != null) {
      const src = tree.weeks.find((w) => w.number === copyFromWeek); if (!src) fail('La semana de origen no existe.');
      Object.assign(puts, this._concat(puts, cloneSessions(src.sessions, { programId, weekId: week.id, userId: this.userId, now: t })));
    }
    await this._commit(programId, { op: 'week.add', label: copyFromWeek != null ? `Semana ${n} añadida (copia de la ${copyFromWeek})` : `Semana ${n} añadida (vacía)` }, puts);
    return n;
  }

  async removeLastWeek(programId) {
    const { raw, tree } = await this._tree(programId);
    const n = raw.program.durationWeeks; if (n < 2) fail('Un programa necesita al menos una semana.');
    const t = nowIso(); const w = tree.weeks.find((x) => x.number === n);
    const lastBlock = tree.blocks.at(-1);
    const puts = {
      weeks: [this._del(raw.weeks.find((x) => x.id === w.id), t)], programs: [{ ...raw.program, durationWeeks: n - 1 }],
      ...this._deleteSessions(raw, w.sessions.map((s) => s.id), t),
      blocks: [lastBlock.startWeek > n - 1 ? this._del(lastBlock, t) : { ...lastBlock, endWeek: n - 1, updatedAt: t }],
    };
    await this._commit(programId, { op: 'week.remove', label: `Semana ${n} eliminada` }, puts);
  }

  /** Sustituye el contenido de las semanas de destino por una copia de la semana de origen. */
  async copyWeekTo(programId, fromWeek, toWeeks) {
    const { raw, tree } = await this._tree(programId);
    const src = tree.weeks.find((w) => w.number === fromWeek); if (!src) fail('La semana de origen no existe.');
    const targets = [...new Set(toWeeks)].filter((n) => n !== fromWeek).map((n) => tree.weeks.find((w) => w.number === n)).filter(Boolean);
    if (!targets.length) fail('Elige al menos una semana de destino.');
    const t = nowIso(); let puts = {};
    for (const w of targets) {
      puts = this._concat(puts, this._deleteSessions(raw, w.sessions.map((s) => s.id), t),
        cloneSessions(src.sessions, { programId, weekId: w.id, userId: this.userId, now: t }));
    }
    await this._commit(programId, { op: 'week.copy', label: `Semana ${fromWeek} copiada a ${targets.map((w) => w.number).join(', ')}` }, puts);
  }

  // ---------- sesiones ----------
  async _session(sessionId) {
    const s = await this.repo.get('sessions', sessionId); if (!s) throw new AppError('NOT_FOUND', 'La sesión ya no existe.');
    return s;
  }
  async _weekNumber(programId, weekId) { return (await this.repo.list('weeks', { where: { programId } })).find((w) => w.id === weekId)?.number; }

  async addSession(programId, weekNumber, name) {
    const { tree } = await this._tree(programId);
    const w = tree.weeks.find((x) => x.number === weekNumber); if (!w) fail('La semana no existe.');
    const order = (w.sessions.at(-1)?.order ?? -1) + 1; const t = nowIso();
    const nm = String(name ?? '').trim() || `Sesión ${w.sessions.length + 1}`;
    await this._commit(programId, { op: 'session.add', label: `Semana ${weekNumber}: sesión «${nm}» añadida` },
      { sessions: [{ ...this._base(t), id: newId(), programId, weekId: w.id, name: nm, order }] });
  }

  async renameSession(sessionId, name) {
    const s = await this._session(sessionId); name = String(name ?? '').trim(); if (!name) fail('La sesión necesita un nombre.');
    if (name === s.name) return;
    const wn = await this._weekNumber(s.programId, s.weekId);
    await this._commit(s.programId, { op: 'session.rename', label: `Semana ${wn}: «${s.name}» renombrada a «${name}»` }, { sessions: [{ ...s, name }] });
  }

  async moveSession(sessionId, dir) {
    const s = await this._session(sessionId);
    const sibs = (await this.repo.list('sessions', { where: { programId: s.programId } })).filter((x) => x.weekId === s.weekId).sort(byOrder);
    const i = sibs.findIndex((x) => x.id === s.id); const j = i + dir;
    if (j < 0 || j >= sibs.length) return;
    const t = nowIso(); const a = sibs[i], b = sibs[j];
    const wn = await this._weekNumber(s.programId, s.weekId);
    await this._commit(s.programId, { op: 'session.move', label: `Semana ${wn}: «${s.name}» reordenada` },
      { sessions: [{ ...a, order: b.order, updatedAt: t }, { ...b, order: a.order, updatedAt: t }] });
  }

  async deleteSession(sessionId) {
    const s = await this._session(sessionId); const { raw } = await this._tree(s.programId);
    const wn = await this._weekNumber(s.programId, s.weekId);
    await this._commit(s.programId, { op: 'session.delete', label: `Semana ${wn}: sesión «${s.name}» eliminada` }, this._deleteSessions(raw, [s.id], nowIso()));
  }

  /** Copia esta sesión a otras semanas, sustituyendo la sesión que ocupe su misma posición (o añadiéndola). */
  async applySessionToWeeks(sessionId, weekNumbers) {
    const s = await this._session(sessionId); const { raw, tree } = await this._tree(s.programId);
    const src = tree.weeks.flatMap((w) => w.sessions).find((x) => x.id === s.id);
    const srcWeek = tree.weeks.find((w) => w.id === s.weekId);
    const targets = [...new Set(weekNumbers)].filter((n) => n !== srcWeek.number).map((n) => tree.weeks.find((w) => w.number === n)).filter(Boolean);
    if (!targets.length) fail('Elige al menos una semana de destino.');
    const t = nowIso(); let puts = {};
    for (const w of targets) {
      const same = w.sessions.filter((x) => x.order === src.order);
      puts = this._concat(puts, this._deleteSessions(raw, same.map((x) => x.id), t),
        cloneSessions([src], { programId: s.programId, weekId: w.id, userId: this.userId, now: t }));
    }
    await this._commit(s.programId, { op: 'session.apply', label: `«${src.name}» (semana ${srcWeek.number}) aplicada a ${targets.map((w) => w.number).join(', ')}` }, puts);
  }

  // ---------- ejercicios y series ----------
  async addExercise(sessionId, { exerciseId, name, muscle }) {
    const s = await this._session(sessionId); const t = nowIso(); const puts = {};
    let ex = exerciseId ? await this.repo.get('exercises', exerciseId) : null;
    if (!ex) {
      name = String(name ?? '').trim(); if (!name) fail('Elige un ejercicio o escribe su nombre.');
      const key = exerciseKey(name);
      ex = (await this.repo.list('exercises', { where: { nameKey: key } }))[0];
      if (ex?.archivedAt) { ex = { ...ex, archivedAt: null, updatedAt: t }; puts.exercises = [ex]; }
      if (!ex) {
        if (muscle && !MUSCLE_IDS.includes(muscle)) fail('Músculo no válido.');
        ex = { ...this._base(t), id: newId(), name, nameKey: key, primaryMuscle: muscle || null, secondaryMuscles: [], isCustom: true };
        puts.exercises = [ex];
      }
    }
    const all = (await this.repo.list('prescribedExercises', { where: { programId: s.programId } })).filter((p) => p.sessionId === s.id);
    const pe = { ...this._base(t), id: newId(), programId: s.programId, sessionId: s.id, exerciseId: ex.id, order: (Math.max(-1, ...all.map((p) => p.order)) + 1), repMin: 8, repMax: 12, targetRpe: null, notes: null };
    puts.prescribedExercises = [pe];
    puts.prescribedSets = [1, 2, 3].map((k) => ({ ...this._base(t), id: newId(), programId: s.programId, prescribedExerciseId: pe.id, order: k, repMin: 8, repMax: 12, targetRpe: null, targetLoadKg: null }));
    const wn = await this._weekNumber(s.programId, s.weekId);
    await this._commit(s.programId, { op: 'exercise.add', label: `Semana ${wn}: «${ex.name}» añadido a «${s.name}»` }, puts);
  }

  async _pe(peId) {
    const pe = await this.repo.get('prescribedExercises', peId); if (!pe) throw new AppError('NOT_FOUND', 'El ejercicio ya no existe.');
    const ex = await this.repo.get('exercises', pe.exerciseId);
    const s = await this._session(pe.sessionId);
    return { pe, name: ex?.name ?? 'Ejercicio', session: s, wn: await this._weekNumber(pe.programId, s.weekId) };
  }

  async updateExercise(peId, patch) {
    const { pe, name, wn } = await this._pe(peId);
    const next = { ...pe }; const changed = [];
    if ('repMin' in patch) { next.repMin = optNum(patch.repMin, 1, 100, 'Las repeticiones mínimas'); changed.push('repeticiones'); }
    if ('repMax' in patch) { next.repMax = optNum(patch.repMax, 1, 100, 'Las repeticiones máximas'); if (!changed.includes('repeticiones')) changed.push('repeticiones'); }
    if (next.repMin != null && next.repMax != null && next.repMin > next.repMax) fail('Las repeticiones mínimas no pueden superar a las máximas.');
    if ('targetRpe' in patch) { const v = String(patch.targetRpe ?? '').trim(); if (v.length > 12) fail('El RPE/RIR objetivo es demasiado largo.'); next.targetRpe = v || null; changed.push('RPE/RIR objetivo'); }
    if ('notes' in patch) { next.notes = String(patch.notes ?? '').trim() || null; changed.push('notas'); }
    const t = nowIso(); next.updatedAt = t;
    const sets = (await this.repo.list('prescribedSets', { where: { prescribedExerciseId: peId } }))
      .map((st) => {
        const u = { ...st };
        for (const f of ['repMin', 'repMax', 'targetRpe']) if (f in patch && st[f] === pe[f]) u[f] = next[f]; // solo series que seguían al ejercicio
        return { ...u, updatedAt: t };
      });
    await this._commit(pe.programId, { op: 'exercise.update', label: `Semana ${wn}: «${name}» editado (${changed.join(', ')})` }, { prescribedExercises: [next], prescribedSets: sets });
  }

  async setSetCount(peId, count) {
    const { pe, name, wn } = await this._pe(peId); const n = intIn(count, 1, MAX_SETS, 'Las series');
    const sets = (await this.repo.list('prescribedSets', { where: { prescribedExerciseId: peId } })).sort(byOrder);
    if (n === sets.length) return;
    const t = nowIso(); const puts = { prescribedSets: [] };
    if (n > sets.length) {
      const tpl = sets.at(-1) ?? pe; const general = sets[0]?.targetLoadKg ?? null; // carga general = la de la primera serie
      for (let k = sets.length + 1; k <= n; k++) puts.prescribedSets.push({ ...this._base(t), id: newId(), programId: pe.programId, prescribedExerciseId: peId, order: k, repMin: tpl.repMin ?? null, repMax: tpl.repMax ?? null, targetRpe: tpl.targetRpe ?? null, targetLoadKg: general });
    } else puts.prescribedSets = sets.slice(n).map((s) => this._del(s, t));
    await this._commit(pe.programId, { op: 'exercise.sets', label: `Semana ${wn}: «${name}» a ${n} series` }, puts);
  }

  /** Edita una serie. Si cambia la carga, se copia a las series siguientes que tenían el mismo valor que esta antes. */
  async updateSet(setId, patch, { labelSuffix = '' } = {}) {
    const st = await this.repo.get('prescribedSets', setId); if (!st) throw new AppError('NOT_FOUND', 'La serie ya no existe.');
    const { name, wn } = await this._pe(st.prescribedExerciseId); const next = { ...st }; const t = nowIso();
    if ('targetLoadKg' in patch) next.targetLoadKg = optNum(patch.targetLoadKg, 0, 1000, 'La carga');
    if ('repMin' in patch) next.repMin = optNum(patch.repMin, 1, 100, 'Las repeticiones');
    if ('repMax' in patch) next.repMax = optNum(patch.repMax, 1, 100, 'Las repeticiones');
    if ('targetRpe' in patch) next.targetRpe = String(patch.targetRpe ?? '').trim() || null;
    if (next.repMin != null && next.repMax != null && next.repMin > next.repMax) fail('Las repeticiones mínimas no pueden superar a las máximas.');
    next.updatedAt = t;
    const sets = [next];
    if ('targetLoadKg' in patch && (next.targetLoadKg ?? null) !== (st.targetLoadKg ?? null)) {
      const later = (await this.repo.list('prescribedSets', { where: { prescribedExerciseId: st.prescribedExerciseId } }))
        .filter((x) => x.order > st.order && (x.targetLoadKg ?? null) === (st.targetLoadKg ?? null));
      for (const l of later) sets.push({ ...l, targetLoadKg: next.targetLoadKg, updatedAt: t });
    }
    const extra = sets.length - 1;
    const label = 'targetLoadKg' in patch
      ? `Semana ${wn}: «${name}» carga objetivo de la serie ${st.order}${extra ? ` y ${extra} siguiente${extra > 1 ? 's' : ''}` : ''}`
      : `Semana ${wn}: «${name}» serie ${st.order} editada`;
    await this._commit(st.programId, { op: 'set.update', label: label + labelSuffix }, { prescribedSets: sets });
  }

  /** Escala de intensidad de una sesión: 'RPE', 'RIR' o null (hereda la del programa). Convierte los objetivos si la escala efectiva cambia. */
  async setSessionScale(sessionId, scale) {
    if (scale !== null && !['RPE', 'RIR'].includes(scale)) fail('Escala no válida.');
    const s = await this._session(sessionId);
    const program = await this.repo.get('programs', s.programId);
    if ((s.intensityScale ?? null) === scale) return { converted: 0, skipped: 0, scale: scale ?? program.intensityScale };
    const oldEff = s.intensityScale ?? program.intensityScale, newEff = scale ?? program.intensityScale;
    const t = nowIso(); const puts = { sessions: [{ ...s, intensityScale: scale, updatedAt: t }] };
    let converted = 0, skipped = 0;
    if (oldEff !== newEff) {
      // Los ejercicios con escala propia no cambian de escala efectiva: no se tocan
      const pes = (await this.repo.list('prescribedExercises', { where: { programId: s.programId } })).filter((p) => p.sessionId === s.id && !p.intensityScale);
      const ids = new Set(pes.map((p) => p.id));
      const sets = (await this.repo.list('prescribedSets', { where: { programId: s.programId } })).filter((x) => ids.has(x.prescribedExerciseId));
      puts.prescribedExercises = []; puts.prescribedSets = [];
      for (const pe of pes) {
        if (pe.targetRpe == null) continue;
        const c = convertIntensityText(pe.targetRpe);
        if (c == null) { skipped++; continue; }
        converted++; puts.prescribedExercises.push({ ...pe, targetRpe: c, updatedAt: t });
      }
      for (const st of sets) {
        const c = st.targetRpe == null ? null : convertIntensityText(st.targetRpe);
        if (c != null) puts.prescribedSets.push({ ...st, targetRpe: c, updatedAt: t });
      }
    }
    const wn = await this._weekNumber(s.programId, s.weekId);
    const label = `Semana ${wn}: «${s.name}» ${scale ? `usa ${scale}` : `usa la escala del programa (${newEff})`}${converted ? ' (objetivos convertidos)' : ''}`;
    await this._commit(s.programId, { op: 'session.scale', label }, puts);
    return { converted, skipped, scale: newEff };
  }

  /** Escala de un ejercicio: 'RPE', 'RIR' o null (hereda la de su sesión/programa). Convierte su objetivo si la escala efectiva cambia. */
  async setExerciseScale(peId, scale) {
    if (scale !== null && !['RPE', 'RIR'].includes(scale)) fail('Escala no válida.');
    const { pe, name, session, wn } = await this._pe(peId);
    const program = await this.repo.get('programs', pe.programId);
    const base = session.intensityScale ?? program.intensityScale;
    if ((pe.intensityScale ?? null) === scale) return { converted: 0, skipped: 0, scale: scale ?? base };
    const oldEff = pe.intensityScale ?? base, newEff = scale ?? base;
    const t = nowIso(); const next = { ...pe, intensityScale: scale, updatedAt: t }; const sets = [];
    let converted = 0, skipped = 0;
    if (oldEff !== newEff) {
      if (pe.targetRpe != null) {
        const c = convertIntensityText(pe.targetRpe);
        if (c == null) skipped++; else { converted++; next.targetRpe = c; }
      }
      for (const st of await this.repo.list('prescribedSets', { where: { prescribedExerciseId: peId } })) {
        const c = st.targetRpe == null ? null : convertIntensityText(st.targetRpe);
        if (c != null) sets.push({ ...st, targetRpe: c, updatedAt: t });
      }
    }
    const label = `Semana ${wn}: «${name}» ${scale ? `usa ${scale}` : `usa la escala de su sesión (${newEff})`}${converted ? ' (objetivo convertido)' : ''}`;
    await this._commit(pe.programId, { op: 'exercise.scale', label }, { prescribedExercises: [next], prescribedSets: sets });
    return { converted, skipped, scale: newEff };
  }

  async moveExercise(peId, dir) {
    const { pe, name, wn } = await this._pe(peId);
    const sibs = (await this.repo.list('prescribedExercises', { where: { programId: pe.programId } })).filter((p) => p.sessionId === pe.sessionId).sort(byOrder);
    const i = sibs.findIndex((p) => p.id === peId); const j = i + dir; if (j < 0 || j >= sibs.length) return;
    const t = nowIso(); const a = sibs[i], b = sibs[j];
    await this._commit(pe.programId, { op: 'exercise.move', label: `Semana ${wn}: «${name}» reordenado` },
      { prescribedExercises: [{ ...a, order: b.order, updatedAt: t }, { ...b, order: a.order, updatedAt: t }] });
  }

  async removeExercise(peId) {
    const { pe, name, wn } = await this._pe(peId); const t = nowIso();
    const sets = await this.repo.list('prescribedSets', { where: { prescribedExerciseId: peId } });
    await this._commit(pe.programId, { op: 'exercise.remove', label: `Semana ${wn}: «${name}» eliminado` },
      { prescribedExercises: [this._del(pe, t)], prescribedSets: sets.map((s) => this._del(s, t)) });
  }
}

