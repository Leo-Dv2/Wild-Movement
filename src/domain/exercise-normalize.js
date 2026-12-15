// Adapta valores antiguos de patrón y equipamiento a las listas actuales. Función pura e idempotente.
//  Patrón:  sentadilla, zancada → triple-flexoextension · core → otro · cualquier valor desconocido → otro
//  Equipo:  polea, maquina → maquina-polea · cualquier valor desconocido → otro
import { PATTERNS, EQUIPMENT, idsOf } from './catalog.js';

const PATTERN_MAP = { sentadilla: 'triple-flexoextension', zancada: 'triple-flexoextension', core: 'otro' };
const EQUIPMENT_MAP = { polea: 'maquina-polea', maquina: 'maquina-polea' };
const PATTERNS_OK = idsOf(PATTERNS), EQUIPMENT_OK = idsOf(EQUIPMENT);

const fix = (value, map, valid) => {
  if (value == null || value === '') return value;
  if (map[value]) return map[value];
  return valid.includes(value) ? value : 'otro';
};

/** Devuelve el ejercicio corregido, o null si no hace falta cambiar nada. */
export function normalizeExercise(ex) {
  const movementPattern = fix(ex.movementPattern, PATTERN_MAP, PATTERNS_OK);
  const equipment = fix(ex.equipment, EQUIPMENT_MAP, EQUIPMENT_OK);
  return movementPattern === ex.movementPattern && equipment === ex.equipment ? null : { ...ex, movementPattern, equipment };
}
