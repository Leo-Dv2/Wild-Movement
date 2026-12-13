/** Clave normalizada de nombre para evitar ejercicios duplicados ("Press banca" = "press  de banca"). */
export function exerciseKey(name) {
  return String(name ?? '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/\bde\b|\bdel\b|\bla\b|\bel\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ').trim();
}

/** "8-10" → [8,10]; "10" → [10,10]; vacío o ilegible → [null,null]. */
export function parseRepRange(text) {
  const m = String(text ?? '').replace(',', '.').match(/^\s*(\d+(?:\.\d+)?)\s*(?:[-–—]\s*(\d+(?:\.\d+)?))?\s*$/);
  if (!m) return [null, null];
  const a = Number(m[1]);
  const b = m[2] != null ? Number(m[2]) : a;
  return a <= b ? [a, b] : [b, a];
}

/** Número tolerante a coma decimal; devuelve null si no es válido. */
export function toNumber(v) {
  if (v == null || v === '') return null;
  const x = parseFloat(String(v).replace(',', '.'));
  return Number.isFinite(x) ? x : null;
}
