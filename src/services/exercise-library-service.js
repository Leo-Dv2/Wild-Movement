// Biblioteca de ejercicios: crear, editar, archivar, fusionar y eliminar, protegiendo programas e histórico.
//  - Renombrar: los programas enlazan por id, así que cambia en todos; los entrenos registrados conservan su snapshot.
//  - Fusionar: los programas pasan al ejercicio destino (con revisión en cada uno). Los registros realizados NO se
//    reescriben: el ejercicio origen queda eliminado con `mergedIntoId` para poder resolverlo en estadísticas.
//  - Eliminar: solo si no se usa en ningún programa ni registro; si se usa, hay que archivar o fusionar.
import { newId, nowIso } from '../shared/ids.js';
import { AppError } from '../shared/errors.js';
import { exerciseKey, toNumber } from '../domain/exercise.js';
import { MUSCLE_IDS } from '../domain/muscles.js';
import { PATTERNS, EQUIPMENT, TYPES, idsOf, STARTER_PACK } from '../domain/catalog.js';
import { duplicatePairs, findSimilar } from '../domain/similarity.js';
import { ProgramEditor } from './program-editor-service.js';

const fail = (code, msg) => { throw new AppError(code, msg); };
const opt = (v) => { const s = String(v ?? '').trim(); return s || null; };

export class ExerciseLibrary {
  constructor(repo, userId) { this.repo = repo; this.userId = userId; }

  _clean(data) {
    const name = String(data.name ?? '').trim();
    if (!name) fail('VALIDATION', 'El ejercicio necesita un nombre.');
    if (name.length > 80) fail('VALIDATION', 'El nombre es demasiado largo (máximo 80 caracteres).');
    const primary = opt(data.primaryMuscle);
    if (primary && !MUSCLE_IDS.includes(primary)) fail('VALIDATION', 'Músculo principal no válido.');
    const secondary = [...new Set(data.secondaryMuscles ?? [])];
    if (secondary.some((m) => !MUSCLE_IDS.includes(m))) fail('VALIDATION', 'Músculo secundario no válido.');
    if (primary && secondary.includes(primary)) fail('VALIDATION', 'El músculo principal no puede ser también secundario.');
    const pick = (v, list, label) => { const x = opt(v); if (x && !idsOf(list).includes(x)) fail('VALIDATION', `${label} no válido.`); return x; };
    const videoUrl = opt(data.videoUrl);
    if (videoUrl && (!/^https?:\/\/\S+$/i.test(videoUrl) || videoUrl.length > 300)) fail('VALIDATION', 'El enlace debe empezar por http:// o https://.');
    let inc = data.loadIncrementKg;
    if (inc == null || String(inc).trim() === '') inc = null;
    else { inc = toNumber(inc); if (inc == null || inc < 0.25 || inc > 50) fail('VALIDATION', 'El incremento de carga debe estar entre 0,25 y 50 kg.'); }
    const notes = opt(data.notes);
    if (notes && notes.length > 500) fail('VALIDATION', 'Las observaciones son demasiado largas (máximo 500 caracteres).');
    return {
      name, nameKey: exerciseKey(name), primaryMuscle: primary, secondaryMuscles: secondary,
      movementPattern: pick(data.movementPattern, PATTERNS, 'El patrón de movimiento'),
      equipment: pick(data.equipment, EQUIPMENT, 'El equipamiento'), type: pick(data.type, TYPES, 'El tipo'), notes, videoUrl, loadIncrementKg: inc,
    };
  }

  async _dupOf(nameKey, exceptId = null) {
    return (await this.repo.list('exercises', { where: { nameKey } })).find((e) => e.id !== exceptId) ?? null;
  }

  async create(data) {
    const c = this._clean(data);
    const dup = await this._dupOf(c.nameKey);
    if (dup) fail('DUPLICATE', `Ya existe «${dup.name}»${dup.archivedAt ? ' (archivado)' : ''}.`);
    const t = nowIso();
    return this.repo.create('exercises', { ...c, isCustom: true, archivedAt: null, mergedIntoId: null, createdAt: t });
  }

  async update(id, data) {
    const ex = await this.repo.get('exercises', id); if (!ex) fail('NOT_FOUND', 'El ejercicio ya no existe.');
    const c = this._clean({ ...ex, ...data });
    const dup = await this._dupOf(c.nameKey, id);
    if (dup) fail('DUPLICATE', `Ya existe «${dup.name}». Si son el mismo ejercicio, fusiónalos.`);
    return this.repo.update('exercises', id, c);
  }

  async archive(id) { return this.repo.update('exercises', id, { archivedAt: nowIso() }); }
  async restore(id) { return this.repo.update('exercises', id, { archivedAt: null }); }

  /** Ejercicios activos (no archivados) para el selector. */
  async pickerList() {
    return (await this.repo.list('exercises')).filter((e) => !e.archivedAt).sort((a, b) => a.name.localeCompare(b.name, 'es'));
  }

  /** Todos los ejercicios con su uso: nº de programas y de series registradas. */
  async listWithUsage() {
    const [exercises, pes, programs, setLogs] = await Promise.all([
      this.repo.list('exercises'), this.repo.list('prescribedExercises'), this.repo.list('programs'), this.repo.list('setLogs', { includeDeleted: true }),
    ]);
    const live = new Set(programs.map((p) => p.id));
    const progs = new Map(), logs = new Map();
    for (const p of pes) if (live.has(p.programId)) { if (!progs.has(p.exerciseId)) progs.set(p.exerciseId, new Set()); progs.get(p.exerciseId).add(p.programId); }
    for (const l of setLogs) logs.set(l.exerciseId, (logs.get(l.exerciseId) ?? 0) + 1);
    return exercises.map((e) => ({ ...e, programs: progs.get(e.id)?.size ?? 0, logs: logs.get(e.id) ?? 0 }))
      .sort((a, b) => a.name.localeCompare(b.name, 'es'));
  }

  async duplicates() { return duplicatePairs((await this.repo.list('exercises')).filter((e) => !e.archivedAt)); }
  async similarTo(name) { return findSimilar(name, await this.repo.list('exercises')); }

  async _inUse(id) {
    const pes = (await this.repo.list('prescribedExercises')).filter((p) => p.exerciseId === id);
    const logs = (await this.repo.list('setLogs', { includeDeleted: true })).filter((l) => l.exerciseId === id);
    const pointers = (await this.repo.list('exercises', { includeDeleted: true })).filter((e) => e.mergedIntoId === id);
    return { programs: pes.length, logs: logs.length, pointers: pointers.length };
  }

  /** Elimina un ejercicio SIN uso. Si se usa, lanza IN_USE (la persona debe archivar o fusionar). */
  async remove(id) {
    const ex = await this.repo.get('exercises', id); if (!ex) return;
    const u = await this._inUse(id);
    if (u.programs || u.logs || u.pointers) {
      fail('IN_USE', `«${ex.name}» se usa en ${u.programs} ejercicio(s) de programas${u.logs ? ` y ${u.logs} serie(s) registradas` : ''}. Puedes archivarlo o fusionarlo con otro.`);
    }
    await this.repo.softDelete('exercises', id);
  }

  /** Une `sourceId` a `targetId`. Atómico: o se hace todo o nada. */
  async merge(sourceId, targetId) {
    if (sourceId === targetId) fail('VALIDATION', 'Elige un ejercicio distinto.');
    const [src, tgt] = await Promise.all([this.repo.get('exercises', sourceId), this.repo.get('exercises', targetId)]);
    if (!src || !tgt) fail('NOT_FOUND', 'El ejercicio ya no existe.');
    const t = nowIso();
    const editor = new ProgramEditor(this.repo, this.userId);
    const plan = await editor.planReplaceExercise(src, tgt);
    const older = (await this.repo.list('exercises', { includeDeleted: true })).filter((e) => e.mergedIntoId === sourceId)
      .map((e) => ({ ...e, mergedIntoId: targetId, updatedAt: t })); // evita cadenas de uniones
    await this.repo.insertRecords({
      ...plan.puts,
      exercises: [{ ...src, deletedAt: t, mergedIntoId: targetId, updatedAt: t }, ...older],
    });
    return { programs: plan.programs, exercises: plan.exercises };
  }

  /** Cuántos ejercicios de programas y programas se verían afectados por una fusión. */
  async mergeImpact(sourceId) {
    const pes = (await this.repo.list('prescribedExercises')).filter((p) => p.exerciseId === sourceId);
    return { exercises: pes.length, programs: new Set(pes.map((p) => p.programId)).size };
  }

  /** Añade el pack inicial sin duplicar (compara por nombre normalizado). */
  async addStarterPack() {
    const have = new Set((await this.repo.list('exercises')).map((e) => e.nameKey));
    const t = nowIso(); const records = []; let skipped = 0;
    for (const x of STARTER_PACK) {
      const nameKey = exerciseKey(x.name);
      if (have.has(nameKey)) { skipped++; continue; }
      have.add(nameKey);
      records.push({ ...this.repo_base(t), id: newId(), name: x.name, nameKey, primaryMuscle: x.primaryMuscle, secondaryMuscles: x.secondaryMuscles,
        movementPattern: x.movementPattern, equipment: x.equipment, type: x.type, isCustom: false });
    }
    if (records.length) await this.repo.insertRecords({ exercises: records });
    return { added: records.length, skipped };
  }
  repo_base(t) { return { ownerId: this.userId, createdAt: t, updatedAt: t, deletedAt: null }; }
}
