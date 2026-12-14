// Objetivos de volumen semanal y peso de los músculos secundarios. Se guardan en el perfil de entrenador
// (incluidos en las copias de seguridad y listos para el futuro modelo entrenador-atleta).
import { MUSCLES } from '../domain/muscles.js';
import { DEFAULT_SECONDARY_WEIGHT } from '../domain/program-ops.js';
import { AppError } from '../shared/errors.js';

export const SECONDARY_OPTIONS = [[0, 'No contar'], [0.5, 'Medio (0,5 por serie)'], [1, 'Completo (1 por serie)']];
const fail = (msg) => { throw new AppError('VALIDATION', msg); };

export class VolumeSettings {
  constructor(repo, userId) { this.repo = repo; this.userId = userId; }
  async _profile() {
    const p = (await this.repo.list('coachProfiles', { where: { userId: this.userId } }))[0];
    if (!p) throw new AppError('NOT_FOUND', 'No se encontró el perfil de entrenador.');
    return p;
  }
  async get() {
    const p = await this._profile(); const targets = {};
    for (const m of MUSCLES) targets[m.id] = p.volumeTargets?.[m.id] ?? m.target;
    return { targets, secondaryWeight: p.secondaryWeight ?? DEFAULT_SECONDARY_WEIGHT };
  }
  /** `map`: {muscleId: [min, max]} con enteros entre 0 y 100. */
  async setTargets(map) {
    const out = {};
    for (const m of MUSCLES) {
      const v = map[m.id]; if (!Array.isArray(v)) fail(`Falta el objetivo de ${m.label}.`);
      const [lo, hi] = v.map(Number);
      if (![lo, hi].every((n) => Number.isInteger(n) && n >= 0 && n <= 100)) fail(`${m.label}: usa números enteros entre 0 y 100.`);
      if (lo > hi) fail(`${m.label}: el mínimo no puede superar al máximo.`);
      out[m.id] = [lo, hi];
    }
    await this.repo.update('coachProfiles', (await this._profile()).id, { volumeTargets: out });
  }
  async resetTargets() { await this.repo.update('coachProfiles', (await this._profile()).id, { volumeTargets: null }); }
  async setSecondaryWeight(w) {
    const n = Number(w); if (![0, 0.5, 1].includes(n)) fail('Valor no válido.');
    await this.repo.update('coachProfiles', (await this._profile()).id, { secondaryWeight: n });
  }
}
