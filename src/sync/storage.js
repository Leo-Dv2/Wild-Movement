// Almacenamiento clave-valor simple (localStorage en el navegador, en memoria en las pruebas).
export const memoryStorage = () => {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } };
};
export const browserStorage = () => { try { return globalThis.localStorage ?? memoryStorage(); } catch { return memoryStorage(); } };
export const readJson = (st, key) => { try { return JSON.parse(st.getItem(key)); } catch { return null; } };
