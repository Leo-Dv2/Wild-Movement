/** Semana actual de un programa (1..duración) a partir de la fecha de inicio. */
export function currentWeek(startDate, durationWeeks, today = new Date()) {
  if (!startDate) return 1;
  const start = new Date(startDate + 'T00:00:00');
  if (Number.isNaN(start.getTime())) return 1;
  const w = Math.floor((today - start) / (7 * 24 * 3600 * 1000)) + 1;
  return Math.min(durationWeeks || 1, Math.max(1, w));
}

/** Fecha (yyyy-mm-dd) del inicio de la semana `week` de un programa. */
export function weekStartDate(startDate, week) {
  const d = new Date(startDate + 'T00:00:00');
  d.setDate(d.getDate() + 7 * (week - 1));
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
