// Registro de entrenos. Cada entreno guarda una foto (snapshot) de lo planificado al empezar: editar o borrar la
// programación después NO lo altera. Las series se guardan una a una (autoguardado) y cada una lleva su escala RIR/RPE.
import { AppError } from '../shared/errors.js';
import { nowIso } from '../shared/ids.js';
import { toNumber } from '../domain/exercise.js';
import { currentWeek } from '../domain/schedule.js';
import { buildSnapshot, compareSession, snapshotScale } from '../domain/workout.js';
import { ProgramEditor } from './program-editor-service.js';
import { RecommendationService } from './recommendation-service.js';

const fail = (code, msg) => { throw new AppError(code, msg); };
const STATUSES = ['completed', 'partial', 'skipped'];
export const todayStr = (d = new Date()) => { const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

function optNum(v, min, max, label, { int = false, half = false } = {}) {
  if (v == null || String(v).trim() === '') return null;
  const n = toNumber(v);
  if (n == null || n < min || n > max || (int && !Number.isInteger(n)) || (half && (n * 2) % 1 !== 0)) {
    fail('VALIDATION', `${label} debe ser un número entre ${min} y ${max}${int ? ' entero' : half ? ' (admite medios puntos)' : ''}.`);
  }
  return n;
}

export class WorkoutService {
  constructor(repo, userId) { this.repo = repo; this.userId = userId; }

  async _log(id) {
    const log = await this.repo.get('workoutLogs', id);
    if (!log) fail('NOT_FOUND', 'Este entreno ya no existe.');
    return log;
  }
  _checkDate(date) {
    if (!isDate(date)) fail('VALIDATION', 'La fecha no es válida.');
    if (date > todayStr()) fail('VALIDATION', 'La fecha no puede ser futura.');
  }

  // ---------- empezar y consultar ----------
  /** Sesiones de una semana con su estado de registro. */
  async sessionsForWeek(programId, weekNumber) {
    const editor = new ProgramEditor(this.repo, this.userId);
    const tree = await editor.loadTree(programId);
    const week = tree.weeks.find((w) => w.number === weekNumber);
    if (!week) return { tree, week: null, sessions: [] };
    const logs = (await this.repo.list('workoutLogs', { where: { programId } })).filter((l) => l.weekId === week.id);
    const sessions = week.sessions.map((s) => {
      const log = logs.filter((l) => l.sessionId === s.id).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))[0] ?? null;
      return { session: s, exercises: s.exercises.length, log, state: log ? log.status : 'pending' };
    });
    return { tree, week, sessions };
  }

  /** Empieza un entreno (o retoma el que estaba en curso). Guarda la foto de lo planificado. */
  async start({ programId, weekNumber, sessionId, date }) {
    const editor = new ProgramEditor(this.repo, this.userId);
    const tree = await editor.loadTree(programId);
    if (tree.program.isTemplate) fail('VALIDATION', 'Una plantilla no se puede entrenar. Crea un programa a partir de ella.');
    const week = tree.weeks.find((w) => w.number === weekNumber);
    const session = week?.sessions.find((s) => s.id === sessionId);
    if (!session) fail('NOT_FOUND', 'La sesión ya no existe.');
    const existing = (await this.repo.list('workoutLogs', { where: { programId } })).filter((l) => l.sessionId === sessionId);
    const running = existing.find((l) => l.status === 'in_progress');
    if (running) return { id: running.id, resumed: true };
    if (existing.some((l) => l.status !== 'skipped')) fail('ALREADY_LOGGED', 'Esta sesión ya está registrada. Ábrela desde el historial para corregirla.');
    const skipped = existing.find((l) => l.status === 'skipped');
    if (skipped) { await this.reopen(skipped.id); return { id: skipped.id, resumed: true }; }
    const day = date || todayStr(); this._checkDate(day);
    const assignment = (await this.repo.list('assignments', { where: { programId } }))[0];
    if (!assignment) fail('NOT_FOUND', 'El programa no está asignado.');
    const revision = Math.max(0, ...(await this.repo.list('programRevisions', { where: { programId } })).map((r) => r.revision));
    const log = await this.repo.create('workoutLogs', {
      assignmentId: assignment.id, programId, weekId: week.id, sessionId, athleteId: this.userId, date: day, dateEstimated: false, revision,
      plannedSnapshot: buildSnapshot({ program: tree.program, week, session, revision }), status: 'in_progress', notes: null, exerciseNotes: {}, incidents: {},
    });
    return { id: log.id, resumed: false };
  }

  async detail(logId) {
    const log = await this._log(logId);
    const setLogs = (await this.repo.list('setLogs', { where: { workoutLogId: logId } })).sort((a, b) => a.setIndex - b.setIndex);
    return { log, setLogs, comparison: compareSession(log.plannedSnapshot, setLogs) };
  }

  // ---------- series ----------
  /** Guarda (o borra, si todo queda vacío) una serie. Idempotente. */
  async saveSet(logId, prescribedExerciseId, setIndex, { reps, loadKg, intensity, failed }) {
    const log = await this._log(logId);
    const snap = log.plannedSnapshot;
    const ex = (snap.exercises ?? []).find((e) => e.prescribedExerciseId === prescribedExerciseId);
    if (!ex) fail('NOT_FOUND', 'Ese ejercicio no forma parte de este entreno.');
    if (!Number.isInteger(setIndex) || setIndex < 1 || setIndex > 30) fail('VALIDATION', 'Número de serie no válido.');
    const r = optNum(reps, 0, 200, 'Las repeticiones', { int: true });
    const kg = optNum(loadKg, 0, 1000, 'La carga');
    const scale = snapshotScale(snap, ex);
    const eff = optNum(intensity, 0, scale === 'RIR' ? 20 : 10, `El ${scale}`, { half: true }); // el RIR puede superar 10; el RPE no
    const existing = (await this.repo.list('setLogs', { where: { workoutLogId: logId } })).find((s) => s.prescribedExerciseId === prescribedExerciseId && s.setIndex === setIndex);
    const fl = failed === undefined ? !!existing?.failed : failed === true;
    if (r == null && kg == null && eff == null && !fl) { if (existing) await this.repo.softDelete('setLogs', existing.id); return null; }
    if (existing) return this.repo.update('setLogs', existing.id, { reps: r, loadKg: kg, intensity: eff, failed: fl });
    return this.repo.create('setLogs', {
      workoutLogId: logId, exerciseId: ex.exerciseId, prescribedExerciseId, setIndex, reps: r, intensity: eff, loadKg: kg,
      intensityScale: scale, plannedSnapshot: ex.sets.find((s) => s.index === setIndex) ?? null, failed: fl,
    });
  }
  removeSet(logId, prescribedExerciseId, setIndex) { return this.saveSet(logId, prescribedExerciseId, setIndex, {}); }

  // ---------- notas, fecha y estado ----------
  async setExerciseNote(logId, peId, text) { const l = await this._log(logId); return this._mapText(l, 'exerciseNotes', peId, text); }
  async setIncident(logId, peId, text) { const l = await this._log(logId); return this._mapText(l, 'incidents', peId, text); }
  async _mapText(log, key, peId, text) {
    const map = { ...(log[key] ?? {}) }; const t = String(text ?? '').trim().slice(0, 500);
    if (t) map[peId] = t; else delete map[peId];
    return this.repo.update('workoutLogs', log.id, { [key]: map });
  }
  _effort(v) { return optNum(v, 1, 10, 'El esfuerzo de la sesión', { int: true }); }
  async setSessionEffort(logId, v) { await this._log(logId); return this.repo.update('workoutLogs', logId, { sessionEffort: this._effort(v) }); }
  async setNotes(logId, text) { await this._log(logId); return this.repo.update('workoutLogs', logId, { notes: String(text ?? '').trim().slice(0, 1000) || null }); }
  async setDate(logId, date) { await this._log(logId); this._checkDate(date); return this.repo.update('workoutLogs', logId, { date, dateEstimated: false }); }

  async finish(logId, status, { sessionEffort } = {}) {
    if (!STATUSES.includes(status)) fail('VALIDATION', 'Estado no válido.');
    await this._log(logId);
    const patch = { status, finishedAt: nowIso() };
    if (sessionEffort !== undefined) patch.sessionEffort = this._effort(sessionEffort);
    await this.repo.update('workoutLogs', logId, patch);
    const recs = new RecommendationService(this.repo, this.userId);
    const recommendations = status === 'skipped' ? (await recs.expireForLog(logId), []) : await recs.generateForLog(logId);
    return { ...(await this.detail(logId)), recommendations };
  }
  async reopen(logId) {
    await this._log(logId);
    await new RecommendationService(this.repo, this.userId).expireForLog(logId); // los datos pueden cambiar: se recalculan al terminar
    return this.repo.update('workoutLogs', logId, { status: 'in_progress', finishedAt: null });
  }

  /** Elimina el entreno y sus series (borrado lógico). */
  async remove(logId) {
    const log = await this._log(logId); const t = nowIso();
    await new RecommendationService(this.repo, this.userId).expireForLog(logId);
    const sets = await this.repo.list('setLogs', { where: { workoutLogId: logId } });
    await this.repo.insertRecords({ workoutLogs: [{ ...log, deletedAt: t, updatedAt: t }], setLogs: sets.map((s) => ({ ...s, deletedAt: t, updatedAt: t })) });
  }

  // ---------- historial y referencias ----------
  async history() {
    const [logs, sets] = await Promise.all([this.repo.list('workoutLogs'), this.repo.list('setLogs')]);
    const by = new Map();
    for (const s of sets) { if (!by.has(s.workoutLogId)) by.set(s.workoutLogId, []); by.get(s.workoutLogId).push(s); }
    return logs.map((l) => ({ log: l, comparison: compareSession(l.plannedSnapshot, by.get(l.id) ?? []) }))
      .sort((a, b) => (a.log.date === b.log.date ? (a.log.createdAt < b.log.createdAt ? 1 : -1) : a.log.date < b.log.date ? 1 : -1));
  }

  /** Última vez que se hizo cada ejercicio de este entreno (en otro entreno anterior). Une ejercicios fusionados. */
  async lastTime(logId) {
    const log = await this._log(logId);
    const all = await this.repo.list('exercises', { includeDeleted: true });
    const byId = new Map(all.map((e) => [e.id, e]));
    const root = (id) => { let e = byId.get(id), n = 0; while (e?.mergedIntoId && n++ < 10) e = byId.get(e.mergedIntoId); return e?.id ?? id; };
    const out = {};
    for (const ex of log.plannedSnapshot.exercises ?? []) {
      const r = root(ex.exerciseId);
      const ids = all.filter((e) => root(e.id) === r).map((e) => e.id);
      const sets = (await Promise.all(ids.map((id) => this.repo.list('setLogs', { where: { exerciseId: id } })))).flat()
        .filter((s) => s.workoutLogId !== logId && s.reps != null);
      const logIds = [...new Set(sets.map((s) => s.workoutLogId))];
      const cands = (await Promise.all(logIds.map((id) => this.repo.get('workoutLogs', id)))).filter((l) => l && l.status !== 'skipped' && l.date <= log.date);
      cands.sort((a, b) => (a.date === b.date ? (a.createdAt < b.createdAt ? 1 : -1) : a.date < b.date ? 1 : -1));
      const prev = cands[0]; if (!prev) continue;
      out[ex.prescribedExerciseId] = { date: prev.date, estimated: prev.dateEstimated,
        sets: sets.filter((s) => s.workoutLogId === prev.id).sort((a, b) => a.setIndex - b.setIndex).map((s) => ({ reps: s.reps, loadKg: s.loadKg, intensity: s.intensity, scale: s.intensityScale })) };
    }
    return out;
  }

  /** Siguiente entreno sugerido para Inicio: primer programa activo, semana actual, primera sesión sin registrar. */
  async next(today = new Date()) {
    const programs = (await this.repo.list('programs')).filter((p) => p.status === 'active' && !p.isTemplate);
    for (const p of programs) {
      const wn = currentWeek(p.startDate, p.durationWeeks, today);
      const { sessions } = await this.sessionsForWeek(p.id, wn);
      const open = sessions.find((s) => s.state === 'in_progress') ?? sessions.find((s) => s.state === 'pending' && s.exercises > 0);
      if (open) return { program: p, weekNumber: wn, ...open };
    }
    return null;
  }
}
