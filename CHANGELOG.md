# Registro de cambios

## 0.3.1 — Ajustes de la Fase 3 (2026-12-14)
**Añadido**
- Carga objetivo lineal: nuevo campo «Carga (kg)» por ejercicio. Al cambiar la carga de una serie se copia a las siguientes que tenían su mismo valor; cambiar solo una marca una excepción, que se respeta al modificar la general. Las series nuevas heredan la carga general.
- Escala de intensidad por sesión: cada sesión puede usar RPE, RIR o heredar la del programa. Al cambiar, los objetivos se convierten (RPE = 10 − RIR; «7-8» pasa a «2-3») previa confirmación; lo no numérico («fallo») se deja tal cual. La escala se copia al aplicar la sesión a otras semanas.
- 8 pruebas nuevas (36 en total).

**Modelo de datos**: `sessions` admite un campo opcional `intensityScale`. Compatible con los datos anteriores, sin migración.

**Pendiente (Fase 4)**: gestión de la biblioteca (editar, fusionar, archivar y eliminar ejercicios), objetivos de volumen editables y músculos secundarios.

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
