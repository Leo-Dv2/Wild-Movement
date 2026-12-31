// Recomendaciones de progresión. Se generan al terminar un entreno y NUNCA cambian el programa por sí solas:
// solo «subir carga» es aplicable, y únicamente cuando la persona la acepta (carga de la siguiente semana, misma sesión).
import { AppError } from '../shared/errors.js';
import { newId, nowIso } from '../shared/ids.js';
import { compareExercise } from '../domain/workout.js';
import { evaluateExercise, performanceOf, describeSets, resolveRules, isApplicable } from '../domain/progression.js';
import { ProgramEditor } from './program-editor-service.js';

const fail = (code, msg) => { throw new AppError(code, msg); };

async function resolver(repo) {
  const all = await repo.list('exercises', { includeDeleted: true });
  const byId = new Map(all.map((e) => [e.id, e]));
  const root = (id) => { let e = byId.get(id), n = 0; while (e?.mergedIntoId && n++ < 10) e = byId.get(e.mergedIntoId); return e?.id ?? id; };
  return { all, byId, root };
}

export class RecommendationService {
  constructor(repo, userId) { this.repo = repo; this.userId = userId; }
  _base(t) { return { ownerId: this.userId, createdAt: t, updatedAt: t, deletedAt: null }; }

  /** Historial del mismo ejercicio (más reciente primero), de otros entrenos terminados, con su rendimiento. */
  async _history(log, snapEx, { all, root }, take) {
    const r = root(snapEx.exerciseId);
    const ids = all.filter((e) => root(e.id) === r).map((e) => e.id);
    const sets = (await Promise.all(ids.map((id) => this.repo.list('setLogs', { where: { exerciseId: id } })))).flat().filter((s) => s.workoutLogId !== log.id && s.reps != null);
    const logIds = [...new Set(sets.map((s) => s.workoutLogId))];
    const logs = (await Promise.all(logIds.map((id) => this.repo.get('workoutLogs', id)))).filter((l) => l && ['completed', 'partial'].includes(l.status) && l.date <= log.date);
    logs.sort((a, b) => (a.date === b.date ? (a.createdAt < b.createdAt ? 1 : -1) : a.date < b.date ? 1 : -1));
    const out = [];
    for (const l of logs) {
      const ex = (l.plannedSnapshot.exercises ?? []).find((e) => root(e.exerciseId) === r); if (!ex) continue;
      const mine = (await this.repo.list('setLogs', { where: { workoutLogId: l.id } })).filter((s) => s.prescribedExerciseId === ex.prescribedExerciseId);
      const cmp = compareExercise(ex, l.plannedSnapshot, mine); const perf = performanceOf(cmp);
      if (!perf.doneSets) continue;
      out.push({ date: l.date, text: describeSets(cmp.rows, cmp.scale), ...perf });
      if (out.length >= take) break;
    }
    return out;
  }

  /** Genera las recomendaciones de un entreno terminado. Las anteriores pendientes se sustituyen; las resueltas se respetan. */
  async generateForLog(logId) {
    const log = await this.repo.get('workoutLogs', logId);
    if (!log || !['completed', 'partial'].includes(log.status)) return [];
    const program = await this.repo.get('programs', log.programId, { includeDeleted: true });
    const session = await this.repo.get('sessions', log.sessionId, { includeDeleted: true });
    const snap = log.plannedSnapshot; const res = await resolver(this.repo);
    const setLogs = await this.repo.list('setLogs', { where: { workoutLogId: logId } });
    const existing = await this.repo.list('recommendations', { where: { basedOnLogId: logId } });
    const resolved = new Set(existing.filter((r) => ['accepted', 'rejected'].includes(r.status)).map((r) => `${r.prescribedExerciseId}:${r.type}`));
    const t = nowIso(); const created = []; const touched = new Map();
    const expire = (r) => touched.set(r.id, { ...r, status: 'expired', resolvedAt: t, updatedAt: t });
    existing.filter((r) => r.status === 'pending').forEach(expire);
    const groups = new Set((snap.exercises ?? []).map((e) => res.root(e.exerciseId)));
    for (const r of await this.repo.list('recommendations')) if (r.status === 'pending' && r.basedOnLogId !== logId && groups.has(res.root(r.exerciseId))) expire(r); // sustituidas por esta sesión

    for (const ex of snap.exercises ?? []) {
      const rules = resolveRules(program, res.byId.get(ex.exerciseId));
      const comparison = compareExercise(ex, snap, setLogs);
      const history = await this._history(log, ex, res, Math.max(rules.stallSessions - 1, 1));
      for (const r of evaluateExercise({ snapEx: ex, comparison, rules, history })) {
        if (resolved.has(`${ex.prescribedExerciseId}:${r.type}`)) continue;
        created.push({ ...this._base(t), id: newId(), programId: log.programId, exerciseId: ex.exerciseId, prescribedExerciseId: ex.prescribedExerciseId, basedOnLogId: logId,
          type: r.type, status: 'pending', title: r.title, reason: r.reason, resolvedAt: null,
          payload: { ...r.payload, exerciseName: ex.exerciseName, scale: comparison.scale, weekNumber: snap.weekNumber, sessionName: snap.sessionName, sessionOrder: session?.order ?? null } });
      }
    }
    if (created.length || touched.size) await this.repo.insertRecords({ recommendations: [...touched.values(), ...created] });
    return created;
  }

  async expireForLog(logId) {
    const t = nowIso();
    const pend = (await this.repo.list('recommendations', { where: { basedOnLogId: logId } })).filter((r) => r.status === 'pending');
    if (pend.length) await this.repo.insertRecords({ recommendations: pend.map((r) => ({ ...r, status: 'expired', resolvedAt: t, updatedAt: t })) });
  }

  _sort(rows) { return rows.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)); }
  async listPending() { return this._sort((await this.repo.list('recommendations')).filter((r) => r.status === 'pending')); }
  async listForLog(logId) { return this._sort((await this.repo.list('recommendations', { where: { basedOnLogId: logId } })).filter((r) => r.status !== 'expired')); }
  async listResolved(limit = 15) { return this._sort((await this.repo.list('recommendations')).filter((r) => r.status === 'accepted' || r.status === 'rejected')).slice(0, limit); }

  /** Dónde se aplicaría: siguiente semana, misma sesión, mismo ejercicio. `followers`: semanas posteriores que aún tienen la misma carga. */
  async target(rec) {
    const ed = new ProgramEditor(this.repo, this.userId);
    let tree; try { tree = await ed.loadTree(rec.programId); } catch { return { error: 'El programa ya no existe.' }; }
    const { root } = await resolver(this.repo);
    const sessionOf = (w) => (rec.payload.sessionOrder != null ? w.sessions.find((s) => s.order === rec.payload.sessionOrder) : w.sessions.find((s) => s.name === rec.payload.sessionName));
    const exerciseOf = (s) => s?.exercises.find((e) => root(e.exerciseId) === root(rec.exerciseId));
    const week = tree.weeks.find((w) => w.number === rec.payload.weekNumber + 1);
    if (!week) return { error: 'No hay una semana siguiente en el programa. Añade una semana o ajusta la carga a mano.' };
    const session = sessionOf(week);
    if (!session) return { error: 'La semana siguiente no tiene esa sesión.' };
    const pe = exerciseOf(session);
    if (!pe || !pe.sets.length) return { error: 'La semana siguiente no incluye este ejercicio en esa sesión.' };
    const set = pe.sets[0]; const old = set.targetLoadKg ?? null; const followers = [];
    for (const w of tree.weeks.filter((x) => x.number > week.number)) {
      const p2 = exerciseOf(sessionOf(w));
      if (p2?.sets.length && (p2.sets[0].targetLoadKg ?? null) === old) followers.push({ week: w, set: p2.sets[0] });
    }
    return { week, session, pe, set, old, followers };
  }

  /** Semanas cuya carga se ajustó al aceptar recomendaciones: Map(semana → nº de ajustes). Sirve para avisar antes de copiar encima. */
  async appliedWeeks(programId) {
    const out = new Map();
    for (const r of await this.repo.list('recommendations', { where: { programId } })) {
      if (r.status !== 'accepted') continue;
      for (const w of r.payload?.applied?.weeks ?? []) out.set(w, (out.get(w) ?? 0) + 1);
    }
    return out;
  }

  /** Acepta una recomendación. Las que llevan carga la escriben en la semana siguiente (`scope: 'next'`) o también en las
   *  siguientes que aún conserven la misma carga (`scope: 'following'`); nunca pisa lo que se haya cambiado a mano. */
  async accept(recId, { scope = 'next' } = {}) {
    const rec = await this.repo.get('recommendations', recId); if (!rec) fail('NOT_FOUND', 'La recomendación ya no existe.');
    if (rec.status !== 'pending') fail('RESOLVED', 'Esta recomendación ya está resuelta.');
    let applied = null;
    if (isApplicable(rec)) {
      const t = await this.target(rec); if (t.error) fail('NOT_APPLICABLE', t.error);
      const ed = new ProgramEditor(this.repo, this.userId); const to = rec.payload.toLoadKg; const weeks = [];
      const apply = async (set, wn) => { await ed.updateSet(set.id, { targetLoadKg: to }, { labelSuffix: ' · recomendación aceptada' }); weeks.push(wn); };
      if (t.old !== to) {
        await apply(t.set, t.week.number);
        if (scope === 'following') for (const f of t.followers) await apply(f.set, f.week.number);
      }
      applied = { weekNumber: t.week.number, weeks, toLoadKg: to, scope, unchanged: weeks.length === 0, sessionName: t.session.name };
    }
    return this.repo.update('recommendations', recId, { status: 'accepted', resolvedAt: nowIso(), payload: { ...rec.payload, applied } });
  }

  async reject(recId) {
    const rec = await this.repo.get('recommendations', recId); if (!rec) fail('NOT_FOUND', 'La recomendación ya no existe.');
    if (rec.status !== 'pending') fail('RESOLVED', 'Esta recomendación ya está resuelta.');
    return this.repo.update('recommendations', recId, { status: 'rejected', resolvedAt: nowIso() });
  }
}
