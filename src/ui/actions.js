import { toast } from './dom.js';

/** Ejecuta una acción de edición, avisa del resultado, repinta la pantalla y conserva el scroll. */
export async function act(ctx, fn, okMessage) {
  const y = window.scrollY;
  let ok = true;
  try { await fn(); if (okMessage) toast(okMessage); }
  catch (e) { ok = false; toast(e.message || 'No se pudo completar la acción.', 'err'); }
  await ctx.rerender();
  window.scrollTo(0, y);
  return ok;
}
