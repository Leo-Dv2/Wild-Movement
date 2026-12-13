// Indicador de progreso con los chevrones de la marca: relleno = hecho, contorno naranja = actual, contorno suave = pendiente.
const NS = 'http://www.w3.org/2000/svg';

export function chevronMeter(current, total, { max = 12 } = {}) {
  const n = Math.min(total, max);
  const filled = Math.round(((current - 1) / total) * n);
  const box = document.createElement('div');
  box.className = 'chev';
  box.setAttribute('role', 'img');
  box.setAttribute('aria-label', `Semana ${current} de ${total}`);
  for (let i = 0; i < n; i++) {
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 18 22');
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', 'M1.5 1.5h6.5l8.5 9.5-8.5 9.5H1.5L10 11z');
    p.setAttribute('stroke-width', '1.6'); p.setAttribute('stroke-linejoin', 'round');
    p.setAttribute('class', i < filled ? 'on' : i === filled ? 'now' : 'off');
    svg.append(p); box.append(svg);
  }
  return box;
}
