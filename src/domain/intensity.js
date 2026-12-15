/** Convierte un objetivo de intensidad entre RPE y RIR (RPE = 10 − RIR). "7-8" ↔ "2-3". Devuelve null si no es convertible. */
export function convertIntensityText(text) {
  const raw = String(text ?? '').trim();
  if (!raw) return null;
  const m = raw.match(/^(\d+(?:[.,]\d+)?)\s*(?:[-–—]\s*(\d+(?:[.,]\d+)?))?$/);
  if (!m) return null;
  const nums = [m[1], m[2]].filter((x) => x != null).map((x) => parseFloat(x.replace(',', '.')));
  if (nums.some((n) => n < 0 || n > 10)) return null;
  const comma = raw.includes(',');
  const fmt = (n) => { const s = String(Math.round(n * 100) / 100); return comma ? s.replace('.', ',') : s; };
  return nums.map((n) => 10 - n).sort((a, b) => a - b).map(fmt).join('-');
}

/** Escala efectiva de un ejercicio: la suya, si no la de su sesión, si no la del programa. */
export const effectiveScale = (exercise, session, program) => exercise?.intensityScale ?? session?.intensityScale ?? program.intensityScale;
