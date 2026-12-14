// Catálogos de la ficha de ejercicio y pack inicial opcional. Las clasificaciones del pack son orientativas y editables.
export const PATTERNS = [
  ['empuje-horizontal', 'Empuje horizontal'], ['empuje-vertical', 'Empuje vertical'],
  ['traccion-horizontal', 'Tirón horizontal'], ['traccion-vertical', 'Tirón vertical'],
  ['sentadilla', 'Sentadilla'], ['bisagra', 'Bisagra de cadera'], ['zancada', 'Zancada / unilateral'],
  ['aislamiento', 'Aislamiento (flexión/extensión)'], ['core', 'Core'], ['otro', 'Otro'],
];
export const EQUIPMENT = [
  ['barra', 'Barra'], ['mancuernas', 'Mancuernas'], ['maquina', 'Máquina'], ['polea', 'Polea'],
  ['peso-corporal', 'Peso corporal'], ['banda', 'Banda elástica'], ['kettlebell', 'Kettlebell'], ['otro', 'Otro'],
];
export const TYPES = [['multiarticular', 'Multiarticular'], ['monoarticular', 'Monoarticular']];

export const labelOf = (list, id) => list.find(([k]) => k === id)?.[1] ?? '';
export const idsOf = (list) => list.map(([k]) => k);

const X = (name, primaryMuscle, secondaryMuscles, movementPattern, equipment, type) => ({ name, primaryMuscle, secondaryMuscles, movementPattern, equipment, type });
const M = 'multiarticular', I = 'monoarticular';

export const STARTER_PACK = [
  X('Press banca con barra', 'pectoral', ['triceps', 'deltoides-anterior'], 'empuje-horizontal', 'barra', M),
  X('Press banca inclinado con mancuernas', 'pectoral', ['deltoides-anterior', 'triceps'], 'empuje-horizontal', 'mancuernas', M),
  X('Press de pecho en máquina', 'pectoral', ['triceps', 'deltoides-anterior'], 'empuje-horizontal', 'maquina', M),
  X('Fondos en paralelas', 'pectoral', ['triceps', 'deltoides-anterior'], 'empuje-horizontal', 'peso-corporal', M),
  X('Flexiones', 'pectoral', ['triceps', 'deltoides-anterior'], 'empuje-horizontal', 'peso-corporal', M),
  X('Aperturas con mancuernas', 'pectoral', [], 'aislamiento', 'mancuernas', I),
  X('Aperturas en polea', 'pectoral', [], 'aislamiento', 'polea', I),
  X('Contractora de pecho (peck deck)', 'pectoral', [], 'aislamiento', 'maquina', I),
  X('Press militar con barra', 'deltoides-anterior', ['triceps', 'deltoides-lateral'], 'empuje-vertical', 'barra', M),
  X('Press de hombro con mancuernas', 'deltoides-anterior', ['triceps', 'deltoides-lateral'], 'empuje-vertical', 'mancuernas', M),
  X('Elevaciones laterales con mancuernas', 'deltoides-lateral', [], 'aislamiento', 'mancuernas', I),
  X('Elevaciones laterales en polea', 'deltoides-lateral', [], 'aislamiento', 'polea', I),
  X('Pájaros con mancuernas', 'deltoides-posterior', [], 'aislamiento', 'mancuernas', I),
  X('Pájaros en máquina', 'deltoides-posterior', [], 'aislamiento', 'maquina', I),
  X('Face pull', 'deltoides-posterior', [], 'traccion-horizontal', 'polea', I),
  X('Dominadas', 'dorsal', ['biceps'], 'traccion-vertical', 'peso-corporal', M),
  X('Jalón al pecho', 'dorsal', ['biceps'], 'traccion-vertical', 'polea', M),
  X('Remo con barra', 'dorsal', ['biceps', 'deltoides-posterior'], 'traccion-horizontal', 'barra', M),
  X('Remo con mancuerna a una mano', 'dorsal', ['biceps', 'deltoides-posterior'], 'traccion-horizontal', 'mancuernas', M),
  X('Remo en polea baja', 'dorsal', ['biceps', 'deltoides-posterior'], 'traccion-horizontal', 'polea', M),
  X('Remo en máquina', 'dorsal', ['biceps', 'deltoides-posterior'], 'traccion-horizontal', 'maquina', M),
  X('Pullover en polea', 'dorsal', [], 'aislamiento', 'polea', I),
  X('Curl de bíceps con barra', 'biceps', [], 'aislamiento', 'barra', I),
  X('Curl de bíceps con mancuernas', 'biceps', [], 'aislamiento', 'mancuernas', I),
  X('Curl martillo', 'biceps', [], 'aislamiento', 'mancuernas', I),
  X('Curl en banco inclinado', 'biceps', [], 'aislamiento', 'mancuernas', I),
  X('Curl de bíceps en polea', 'biceps', [], 'aislamiento', 'polea', I),
  X('Extensión de tríceps en polea', 'triceps', [], 'aislamiento', 'polea', I),
  X('Press francés', 'triceps', [], 'aislamiento', 'barra', I),
  X('Extensión de tríceps sobre la cabeza', 'triceps', [], 'aislamiento', 'polea', I),
  X('Sentadilla con barra', 'cuadriceps', ['gluteo', 'isquio'], 'sentadilla', 'barra', M),
  X('Sentadilla en multipower', 'cuadriceps', ['gluteo'], 'sentadilla', 'maquina', M),
  X('Prensa de piernas', 'cuadriceps', ['gluteo'], 'sentadilla', 'maquina', M),
  X('Hack squat', 'cuadriceps', ['gluteo'], 'sentadilla', 'maquina', M),
  X('Sentadilla búlgara', 'cuadriceps', ['gluteo'], 'zancada', 'mancuernas', M),
  X('Zancadas con mancuernas', 'cuadriceps', ['gluteo'], 'zancada', 'mancuernas', M),
  X('Extensión de cuádriceps', 'cuadriceps', [], 'aislamiento', 'maquina', I),
  X('Peso muerto rumano', 'isquio', ['gluteo'], 'bisagra', 'barra', M),
  X('Peso muerto convencional', 'isquio', ['gluteo', 'dorsal'], 'bisagra', 'barra', M),
  X('Curl femoral tumbado', 'isquio', [], 'aislamiento', 'maquina', I),
  X('Curl femoral sentado', 'isquio', [], 'aislamiento', 'maquina', I),
  X('Hip thrust', 'gluteo', ['isquio'], 'bisagra', 'barra', M),
  X('Patada de glúteo en polea', 'gluteo', [], 'aislamiento', 'polea', I),
  X('Abducciones en máquina', 'gluteo', [], 'aislamiento', 'maquina', I),
  X('Elevación de gemelos de pie', 'gemelo', [], 'aislamiento', 'maquina', I),
  X('Elevación de gemelos sentado', 'gemelo', [], 'aislamiento', 'maquina', I),
  X('Elevación de gemelos en prensa', 'gemelo', [], 'aislamiento', 'maquina', I),
  X('Crunch en polea', 'abdomen', [], 'core', 'polea', I),
  X('Crunch en máquina', 'abdomen', [], 'core', 'maquina', I),
  X('Elevación de piernas colgado', 'abdomen', [], 'core', 'peso-corporal', I),
  X('Plancha', 'abdomen', [], 'core', 'peso-corporal', I),
  X('Rueda abdominal', 'abdomen', [], 'core', 'otro', I),
];
