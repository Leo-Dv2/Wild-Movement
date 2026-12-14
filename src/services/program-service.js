import { currentWeek } from '../domain/schedule.js';

/** Resumen de programas y plantillas para Inicio y Programas. */
export async function summarizePrograms(repo, today = new Date()) {
  const programs = await repo.list('programs');
  const rows = [];
  for (const p of programs) {
    const [weeks, sessions, logs] = await Promise.all([
      repo.list('weeks', { where: { programId: p.id } }),
      repo.list('sessions', { where: { programId: p.id } }),
      repo.list('workoutLogs', { where: { programId: p.id } }),
    ]);
    const week1 = weeks.find((w) => w.number === 1);
    rows.push({
      id: p.id, name: p.name, status: p.status, isTemplate: p.isTemplate, durationWeeks: p.durationWeeks, startDate: p.startDate,
      currentWeek: currentWeek(p.startDate, p.durationWeeks, today),
      sessionsPerWeek: week1 ? sessions.filter((s) => s.weekId === week1.id).length : 0,
      logs: logs.length, weeks: weeks.length,
    });
  }
  const order = { active: 0, draft: 1, archived: 2 };
  return rows.sort((a, b) => order[a.status] - order[b.status] || a.name.localeCompare(b.name, 'es'));
}
