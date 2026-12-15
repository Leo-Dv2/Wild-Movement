// Catálogos de la ficha de ejercicio y pack inicial opcional. Las clasificaciones del pack son orientativas y editables.
export const PATTERNS = [
  ['traccion-horizontal', 'Tracción horizontal'], ['traccion-vertical', 'Tracción vertical'],
  ['empuje-horizontal', 'Empuje horizontal'], ['empuje-vertical', 'Empuje vertical'],
  ['bisagra', 'Bisagra de cadera'], ['triple-flexoextension', 'Triple flexo-extensión'],
  ['aislamiento', 'Aislamiento'], ['otro', 'Otro'],
];
export const EQUIPMENT = [
  ['barra', 'Barra'], ['mancuernas', 'Mancuernas'], ['maquina-polea', 'Máquina / polea'],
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
  X('Press de pecho en máquina', 'pectoral', ['triceps', 'deltoides-anterior'], 'empuje-horizontal', 'maquina-polea', M),
  X('Fondos en paralelas', 'pectoral', ['triceps', 'deltoides-anterior'], 'empuje-horizontal', 'peso-corporal', M),
  X('Flexiones', 'pectoral', ['triceps', 'deltoides-anterior'], 'empuje-horizontal', 'peso-corporal', M),
  X('Aperturas con mancuernas', 'pectoral', [], 'aislamiento', 'mancuernas', I),
  X('Aperturas en polea', 'pectoral', [], 'aislamiento', 'maquina-polea', I),
  X('Contractora de pecho (peck deck)', 'pectoral', [], 'aislamiento', 'maquina-polea', I),
  X('Press militar con barra', 'deltoides-anterior', ['triceps', 'deltoides-lateral'], 'empuje-vertical', 'barra', M),
  X('Press de hombro con mancuernas', 'deltoides-anterior', ['triceps', 'deltoides-lateral'], 'empuje-vertical', 'mancuernas', M),
  X('Elevaciones laterales con mancuernas', 'deltoides-lateral', [], 'aislamiento', 'mancuernas', I),
  X('Elevaciones laterales en polea', 'deltoides-lateral', [], 'aislamiento', 'maquina-polea', I),
  X('Pájaros con mancuernas', 'deltoides-posterior', [], 'aislamiento', 'mancuernas', I),
  X('Pájaros en máquina', 'deltoides-posterior', [], 'aislamiento', 'maquina-polea', I),
  X('Face pull', 'deltoides-posterior', [], 'traccion-horizontal', 'maquina-polea', I),
  X('Dominadas', 'dorsal', ['biceps'], 'traccion-vertical', 'peso-corporal', M),
  X('Jalón al pecho', 'dorsal', ['biceps'], 'traccion-vertical', 'maquina-polea', M),
  X('Remo con barra', 'dorsal', ['biceps', 'deltoides-posterior'], 'traccion-horizontal', 'barra', M),
  X('Remo con mancuerna a una mano', 'dorsal', ['biceps', 'deltoides-posterior'], 'traccion-horizontal', 'mancuernas', M),
  X('Remo en polea baja', 'dorsal', ['biceps', 'deltoides-posterior'], 'traccion-horizontal', 'maquina-polea', M),
  X('Remo en máquina', 'dorsal', ['biceps', 'deltoides-posterior'], 'traccion-horizontal', 'maquina-polea', M),
  X('Pullover en polea', 'dorsal', [], 'aislamiento', 'maquina-polea', I),
  X('Curl de bíceps con barra', 'biceps', [], 'aislamiento', 'barra', I),
  X('Curl de bíceps con mancuernas', 'biceps', [], 'aislamiento', 'mancuernas', I),
  X('Curl martillo', 'biceps', [], 'aislamiento', 'mancuernas', I),
  X('Curl en banco inclinado', 'biceps', [], 'aislamiento', 'mancuernas', I),
  X('Curl de bíceps en polea', 'biceps', [], 'aislamiento', 'maquina-polea', I),
  X('Extensión de tríceps en polea', 'triceps', [], 'aislamiento', 'maquina-polea', I),
  X('Press francés', 'triceps', [], 'aislamiento', 'barra', I),
  X('Extensión de tríceps sobre la cabeza', 'triceps', [], 'aislamiento', 'maquina-polea', I),
  X('Sentadilla con barra', 'cuadriceps', ['gluteo', 'isquio'], 'triple-flexoextension', 'barra', M),
  X('Sentadilla en multipower', 'cuadriceps', ['gluteo'], 'triple-flexoextension', 'maquina-polea', M),
  X('Prensa de piernas', 'cuadriceps', ['gluteo'], 'triple-flexoextension', 'maquina-polea', M),
  X('Hack squat', 'cuadriceps', ['gluteo'], 'triple-flexoextension', 'maquina-polea', M),
  X('Sentadilla búlgara', 'cuadriceps', ['gluteo'], 'triple-flexoextension', 'mancuernas', M),
  X('Zancadas con mancuernas', 'cuadriceps', ['gluteo'], 'triple-flexoextension', 'mancuernas', M),
  X('Extensión de cuádriceps', 'cuadriceps', [], 'aislamiento', 'maquina-polea', I),
  X('Peso muerto rumano', 'isquio', ['gluteo'], 'bisagra', 'barra', M),
  X('Peso muerto convencional', 'isquio', ['gluteo', 'dorsal'], 'bisagra', 'barra', M),
  X('Curl femoral tumbado', 'isquio', [], 'aislamiento', 'maquina-polea', I),
  X('Curl femoral sentado', 'isquio', [], 'aislamiento', 'maquina-polea', I),
  X('Hip thrust', 'gluteo', ['isquio'], 'bisagra', 'barra', M),
  X('Patada de glúteo en polea', 'gluteo', [], 'aislamiento', 'maquina-polea', I),
  X('Abducciones en máquina', 'gluteo', [], 'aislamiento', 'maquina-polea', I),
  X('Elevación de gemelos de pie', 'gemelo', [], 'aislamiento', 'maquina-polea', I),
  X('Elevación de gemelos sentado', 'gemelo', [], 'aislamiento', 'maquina-polea', I),
  X('Elevación de gemelos en prensa', 'gemelo', [], 'aislamiento', 'maquina-polea', I),
  X('Crunch en polea', 'abdomen', [], 'otro', 'maquina-polea', I),
  X('Crunch en máquina', 'abdomen', [], 'otro', 'maquina-polea', I),
  X('Elevación de piernas colgado', 'abdomen', [], 'otro', 'peso-corporal', I),
  X('Plancha', 'abdomen', [], 'otro', 'peso-corporal', I),
  X('Rueda abdominal', 'abdomen', [], 'otro', 'otro', I),
];
