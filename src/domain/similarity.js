import { exerciseKey } from './exercise.js';

export function editDistance(a, b) {
  if (a === b) return 0;
  const m = a.length, n = b.length; if (!m) return n; if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}

/** Dos claves son "parecidas" (posible errata) si difieren en pocas letras respecto a su longitud. */
export function isSimilarKey(a, b) {
  if (!a || !b || a === b) return false;
  const d = editDistance(a, b), max = Math.max(a.length, b.length);
  return d <= (max >= 12 ? 2 : 1) && d / max <= 0.2;
}

/** Ejercicios cuyo nombre es casi igual al escrito (sin ser idéntico). */
export function findSimilar(name, exercises, limit = 3) {
  const key = exerciseKey(name);
  return exercises.filter((e) => isSimilarKey(key, e.nameKey)).slice(0, limit);
}

/** Parejas de ejercicios con nombres parecidos. */
export function duplicatePairs(exercises) {
  const out = [];
  for (let i = 0; i < exercises.length; i++) for (let j = i + 1; j < exercises.length; j++) {
    if (isSimilarKey(exercises[i].nameKey, exercises[j].nameKey)) out.push([exercises[i], exercises[j]]);
  }
  return out;
}
