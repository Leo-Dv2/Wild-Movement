// Grupos musculares y objetivos orientativos de series semanales (configurables en fases futuras).
export const MUSCLES = [
  { id: 'pectoral', label: 'Pectoral', target: [10, 20] },
  { id: 'dorsal', label: 'Dorsal', target: [10, 20] },
  { id: 'deltoides-lateral', label: 'Deltoides lateral', target: [8, 16] },
  { id: 'deltoides-anterior', label: 'Deltoides anterior', target: [6, 12] },
  { id: 'deltoides-posterior', label: 'Deltoides posterior', target: [6, 12] },
  { id: 'abdomen', label: 'Abdomen', target: [8, 16] },
  { id: 'triceps', label: 'Tríceps', target: [8, 14] },
  { id: 'biceps', label: 'Bíceps', target: [8, 14] },
  { id: 'cuadriceps', label: 'Cuádriceps', target: [8, 16] },
  { id: 'gemelo', label: 'Gemelo', target: [8, 16] },
  { id: 'isquio', label: 'Isquio', target: [6, 12] },
  { id: 'gluteo', label: 'Glúteo', target: [6, 12] },
];
export const MUSCLE_IDS = MUSCLES.map((m) => m.id);
export const muscleIdFromLabel = (label) => MUSCLES.find((m) => m.label === label)?.id ?? null;
export const muscleLabel = (id) => MUSCLES.find((m) => m.id === id)?.label ?? '';
