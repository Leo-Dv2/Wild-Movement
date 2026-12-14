# Registro de cambios

## 0.3.0 — Fase 3: sistema de programación (2026-12-14)
**Añadido**
- Programas: crear (en blanco o con estructura Full Body, Torso-Pierna, Push-Pull-Legs, Empuje-Tirón-Pierna o personalizada), duplicar, renombrar, archivar/reactivar, eliminar (borrado lógico, con confirmación) y editar datos.
- Plantillas: guardar un programa como plantilla y crear programas nuevos desde ella.
- Bloques: crear, renombrar y repartir las semanas entre bloques (deben cubrir todas las semanas).
- Semanas independientes: añadir (copia de la última o vacía), quitar la última, y copiar una semana a otras.
- Sesiones: añadir, renombrar, reordenar, eliminar y aplicar a otras semanas.
- Ejercicios y series: añadir desde la biblioteca o crear al momento (sin duplicados por nombre), rango de reps, RPE/RIR objetivo, nº de series, carga objetivo por serie, notas, reordenar y eliminar.
- Cada edición queda en el historial de modificaciones (agrupadas en ventanas de 5 minutos; se abre una revisión nueva si ya hay entrenos registrados contra la actual).
- Volumen planificado por músculo y semana con semáforo de objetivos.
- Mensaje de «Cargando…» y aviso claro si la app no consigue arrancar (por ejemplo, faltan carpetas al publicarla).
- 12 pruebas nuevas (28 en total), incluida la que garantiza que editar o borrar la programación no altera los entrenos registrados.

**Sin cambios en el modelo de datos**: los datos de la v0.2.0 siguen siendo válidos.

## 0.2.0 — Fase 2: cimientos y rediseño (2026-12-13)
Proyecto nuevo y separado. El HTML original se conserva intacto en `legacy/`.

**Añadido**
- Arquitectura modular: `ui`, `domain`, `services`, `data`, `auth`, `shared`.
- Modelo de datos v1 (17 entidades) con validación, referencias entre entidades, UUID, `ownerId` y borrado lógico.
- Capa de acceso a datos con contrato `Repository`: implementación IndexedDB y en memoria (para pruebas).
- Migraciones de base de datos versionadas.
- Perfil local único que actúa como entrenador y atleta (vínculo `self`), con el modelo ya preparado para multiusuario.
- Importador de la copia del HTML antiguo (preview, importación atómica, sin duplicados). Separa lo prescrito de lo realizado y guarda un *snapshot* de lo planificado en cada entreno.
- Copias de seguridad: descargar, validar (tipos, ids, referencias), importar con confirmación y deshacer la última importación.
- Sistema de diseño Wild Movement Training (colores, tipografías incluidas en local, logo vectorizado, chevrones de progreso), temas claro/oscuro.
- Navegación: barra inferior en móvil y lateral en escritorio; Inicio, Programas, Entrenar, Estadísticas y Ajustes.
- PWA: manifiesto, iconos y service worker (offline).
- 16 pruebas automáticas.

**Pendiente (fases siguientes)**: edición de programas (F3), biblioteca (F4), registro y progresión (F5), analítica con Chart.js (F6).
