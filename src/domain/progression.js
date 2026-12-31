// Reglas de progresión (locales, sin IA). Lógica pura: recibe la comparación de un ejercicio y su historial y
// devuelve recomendaciones. Nunca modifica nada: aplicar una recomendación requiere aprobación (ver recommendation-service).
// El esfuerzo (RIR/RPE) solo se compara con su misma escala; aquí llega ya resuelto en `effortStatus`.
export const PROGRESSION_MODELS = [['double', 'Doble progresión'], ['weight', 'Por peso'], ['reps', 'Por repeticiones']];
export const DEFAULT_RULES = { model: 'double', incrementKg: 2.5, stallSessions: 3 };
export const REC_LABEL = { increase_load: 'Subir carga', keep_load: 'Mantener', add_reps: 'Más repeticiones', stall: 'Estancamiento', incomplete_sets: 'Series sin completar' };
export const ACTIONABLE = ['increase_load', 'keep_load', 'add_reps'];
/** ¿Se puede aplicar al programa (escribe la carga en la semana siguiente)? Solo si lleva una carga. */
export const isApplicable = (rec) => ACTIONABLE.includes(rec.type) && rec.payload?.toLoadKg != null;

export const roundLoad = (n) => Math.round(n * 4) / 4;
const fmt = (n) => String(n).replace('.', ',');

/** Reglas efectivas: las del programa, con el incremento propio del ejercicio si lo tiene. */
export function resolveRules(program, exercise) {
  const r = { ...DEFAULT_RULES, ...(program?.progressionRules ?? {}) };
  return { model: r.model, incrementKg: exercise?.loadIncrementKg ?? r.incrementKg, stallSessions: r.stallSessions };
}

/** Devuelve un texto de error o null. */
export function validateRules(r) {
  if (!PROGRESSION_MODELS.some(([k]) => k === r.model)) return 'Modelo de progresión no válido.';
  const inc = Number(String(r.incrementKg).replace(',', '.'));
  if (!(inc >= 0.25 && inc <= 50)) return 'El incremento de carga debe estar entre 0,25 y 50 kg.';
  const st = Number(r.stallSessions);
  if (!Number.isInteger(st) || st < 2 || st > 10) return 'Las sesiones para detectar estancamiento deben ser un número entero entre 2 y 10.';
  return null;
}

/** Rendimiento de una sesión para un ejercicio: carga más alta y repeticiones totales a esa carga. */
export function performanceOf(cmp) {
  const done = cmp.rows.filter((r) => r.done);
  const loads = done.map((r) => r.log.loadKg).filter((x) => x != null);
  const topLoad = loads.length ? Math.max(...loads) : null;
  const atTop = topLoad == null ? done : done.filter((r) => r.log.loadKg === topLoad);
  return { topLoad, repsAtTop: atTop.reduce((a, r) => a + r.log.reps, 0), doneSets: cmp.doneSets, plannedSets: cmp.plannedSets };
}

/** ¿`b` (posterior) mejora a `a`? Más carga, o la misma carga con más repeticiones. */
export function improved(a, b) {
  if (b.topLoad != null && (a.topLoad == null || b.topLoad > a.topLoad)) return true;
  if (b.topLoad === a.topLoad) return b.repsAtTop > a.repsAtTop;
  return false;
}

/** Estancamiento: ninguna de las últimas N sesiones (incluida la actual) mejora a la primera de la ventana. */
export function detectStall(current, history, n) {
  if (history.length < n - 1) return false;
  const window = [...history.slice(0, n - 1)].reverse().concat(current);
  return window.slice(1).every((s) => !improved(window[0], s));
}

/** Resumen legible de lo hecho: «80 kg × 10, 10, 9 (RIR 2, 2, 1)». */
export function describeSets(rows, scale) {
  const done = rows.filter((r) => r.done); if (!done.length) return 'sin series registradas';
  const loads = [...new Set(done.map((r) => r.log.loadKg))];
  const reps = done.map((r) => r.log.reps);
  const base = loads.length === 1 ? `${loads[0] != null ? `${fmt(loads[0])} kg × ` : ''}${reps.join(', ')}`
    : done.map((r) => `${r.log.loadKg != null ? `${fmt(r.log.loadKg)}×` : ''}${r.log.reps}`).join(', ');
  const eff = done.map((r) => (r.log.failed ? 'fallo' : r.log.intensity != null ? fmt(r.log.intensity) : null)).filter((x) => x != null);
  return eff.length ? `${base} (${eff.some((e) => e !== 'fallo') ? `${scale} ` : ''}${eff.join(', ')})` : base;
}

/**
 * Evalúa un ejercicio tras un entreno. `history`: rendimientos de sesiones anteriores (la más reciente primero),
 * cada uno con {date, doneSets, plannedSets, topLoad, repsAtTop, text}. Devuelve [{type, title, reason, payload}].
 */
export function evaluateExercise({ snapEx, comparison, rules, history = [] }) {
  const cur = performanceOf(comparison);
  if (!comparison.plannedSets || (!cur.doneSets && !comparison.extraSets)) return [];
  const planned = comparison.rows.filter((r) => !r.extra);
  const done = planned.filter((r) => r.done);
  const allDone = done.length >= comparison.plannedSets;
  const below = done.filter((r) => r.repStatus === 'below').length;
  const harder = done.filter((r) => r.effortStatus === 'harder').length;
  const hasRange = done.length > 0 && done.every((r) => r.repStatus != null);
  const atTop = allDone && hasRange && done.every((r) => r.log.reps >= (r.planned?.repMax ?? snapEx.repMax));
  const effortUnknown = done.some((r) => (r.planned?.targetRpe ?? snapEx.targetRpe) && (r.effortStatus == null || r.effortStatus === 'mismatch'));
  const hasLoad = cur.topLoad != null && cur.topLoad > 0;
  const prev = history[0] ?? null;
  const today = `Hoy: ${describeSets(comparison.rows, comparison.scale)}.`;
  const before = prev ? ` La vez anterior (${prev.date.split('-').reverse().join('/')}): ${prev.text}.` : '';
  const out = []; const rec = (type, title, reason, payload = {}) => out.push({ type, title, reason: `${reason}`, payload });

  const keepReasons = [];
  if (!allDone) keepReasons.push(`completaste ${comparison.doneSets} de ${comparison.plannedSets} series`);
  if (below) keepReasons.push(`${below} serie(s) por debajo del mínimo de repeticiones`);
  if (harder) keepReasons.push(`${harder} serie(s) con esfuerzo más duro que el objetivo (${comparison.scale})`);
  const noEffort = effortUnknown ? ' Sin esfuerzo registrado en alguna serie: confírmalo antes de subir.' : '';
  const loadTxt = hasLoad ? `${fmt(cur.topLoad)} kg` : null;

  const increase = () => {
    const to = roundLoad(cur.topLoad + rules.incrementKg);
    rec('increase_load', `Sube a ${fmt(to)} kg`, `${today}${before} Completaste todas las series${atTop ? ' en el máximo del rango' : ' dentro del rango'} sin pasarte del esfuerzo objetivo. Incremento: +${fmt(rules.incrementKg)} kg.${noEffort}`,
      { fromLoadKg: cur.topLoad, toLoadKg: to, incrementKg: rules.incrementKg });
  };
  const keepPayload = hasLoad ? { toLoadKg: cur.topLoad, fromLoadKg: cur.topLoad } : {};
  const addReps = () => rec('add_reps', `${loadTxt ? `Mantén ${loadTxt} e i` : 'I'}ntenta una repetición más`,
    `${today}${before} Estás dentro del rango pero no en el máximo en todas las series.${hasLoad ? '' : ' No hay carga registrada, así que solo se trabaja con repeticiones.'}`, keepPayload);
  const keep = (extra) => rec('keep_load', loadTxt ? `Mantén ${loadTxt}` : 'Mantén la carga', `${today}${before} ${extra ?? `No subas todavía: ${keepReasons.join('; ')}.`}`, keepPayload);

  const { model } = rules;
  if (model === 'weight') {
    if (allDone && !below && !harder && hasLoad) increase(); else keep();
  } else if (model === 'reps') {
    if (allDone && atTop) keep('Has llegado al máximo del rango en todas las series. Este programa progresa por repeticiones: decide tú si subes la carga.');
    else if (allDone && !below && !harder) addReps(); else keep();
  } else if (allDone && !harder && atTop && hasLoad) increase();
  else if (allDone && !harder && atTop && !hasLoad) rec('add_reps', 'Has llegado al máximo del rango', `${today}${before} No hay carga registrada, así que no puedo proponer subir peso.`);
  else if (allDone && !below && !harder && hasRange) addReps();
  else keep();

  if (detectStall(cur, history, rules.stallSessions)) {
    rec('stall', 'Estancamiento', `${today} No has mejorado ni la carga ni las repeticiones en las últimas ${rules.stallSessions} sesiones. Opciones: cambiar el rango de repeticiones, probar una variante del ejercicio o hacer una descarga. No cambio nada por mi cuenta.`);
  }
  if (!allDone && prev && prev.doneSets < prev.plannedSets) {
    rec('incomplete_sets', 'Series sin completar', `Dos sesiones seguidas sin completar las series planificadas (${comparison.doneSets} de ${comparison.plannedSets} hoy; ${prev.doneSets} de ${prev.plannedSets} la vez anterior). Considera bajar la carga o reducir una serie.`);
  }
  return out;
}
