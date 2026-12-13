// Utilidades básicas de identificadores y fechas (sin dependencias).
export const newId = () => globalThis.crypto.randomUUID();
export const nowIso = () => new Date().toISOString();

/** Hash corto y determinista (djb2) para detectar importaciones repetidas. No es criptográfico. */
export function shortHash(text) {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return (h >>> 0).toString(16).padStart(8, '0');
}
