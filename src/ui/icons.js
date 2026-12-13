const NS = 'http://www.w3.org/2000/svg';
const PATHS = {
  inicio: 'M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10',
  programas: 'M4 5h16M4 12h16M4 19h10',
  entrenar: 'M3 9v6M6 6v12M18 6v12M21 9v6M6 12h12',
  estadisticas: 'M4 20V10M10 20V4M16 20v-8M22 20H2',
  ajustes: 'M12 15a3 3 0 100-6 3 3 0 000 6zM19 12l2-1-2-4-2 .5a7 7 0 00-2-1.2L14 4h-4l-1 2.3a7 7 0 00-2 1.2L5 7l-2 4 2 1a7 7 0 000 2l-2 1 2 4 2-.5a7 7 0 002 1.2L10 22h4l1-2.3a7 7 0 002-1.2l2 .5 2-4-2-1a7 7 0 000-2z',
};
export function icon(name) {
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
  s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor');
  s.setAttribute('stroke-width', '2'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round');
  const p = document.createElementNS(NS, 'path'); p.setAttribute('d', PATHS[name]); s.append(p);
  return s;
}
