// Preferencia visual (claro/oscuro/auto). Es solo una preferencia de interfaz, no un dato de entrenamiento.
const KEY = 'wm-theme';
export const getTheme = () => { try { return localStorage.getItem(KEY) || 'auto'; } catch { return 'auto'; } };
export function setTheme(value) {
  try { localStorage.setItem(KEY, value); } catch { /* sin almacenamiento: se aplica solo a esta sesión */ }
  applyTheme();
}
export function applyTheme() {
  const t = getTheme();
  if (t === 'auto') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.dataset.theme = t;
}
