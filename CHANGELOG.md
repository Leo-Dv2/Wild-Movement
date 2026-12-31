# Registro de cambios

## 0.6.1 — Recomendaciones que siguen lo realizado y mejoras del registro (2026-12-29)
**Añadido**
- **El plan sigue lo realizado:** aceptar «Mantén X kg» o «Intenta una repetición más» también escribe la carga usada en la semana siguiente (si ya tenía esa carga, no se cambia nada ni se ensucia el historial).
- **Alcance al aceptar:** «Aplicar X kg a la semana N» o también «…y a las semanas siguientes» que aún conserven la misma carga (nunca pisa lo cambiado a mano).
- **Registro:** botón «Usar kg planificados» que rellena los kg de las series vacías; marca **F (fallo)** por serie (cuenta como esfuerzo máximo, impide recomendar subir carga y se explica en la recomendación); **RIR hasta 20** (el RPE sigue en 0–10); al terminar el entreno se pregunta **cuánto ha costado de 1 a 10** (opcional, se puede corregir después y se ve en el historial).
- **Copiar semanas:** el diálogo marca las semanas «ajustadas por recomendación» y avisa antes de sustituirlas.
- **Inicio:** al tocar un programa se abre igual que desde Programas.

**Corregido**
- En el móvil no se podía escribir el guion de un rango («2-3») en el objetivo RIR/RPE de la programación: ahora usa teclado de texto.
- Las series extra del registro ocupaban una fila de más en la cuadrícula.

**Modelo de datos**: solo campos opcionales (`setLogs.failed`, `workoutLogs.sessionEffort`). Sin migración.

**Pendiente (v0.7.0)**: trabajo por tiempo. Objetivos de volumen por atleta: fase de atletas.

## 0.6.0 — Sincronización entre dispositivos (Supabase gratuito) (2026-12-20)
**Añadido**
- **Sincronización automática** entre móvil y ordenador mediante un proyecto gratuito de Supabase. Sigue siendo «local primero»: la app funciona sin conexión y envía los cambios al recuperarla.
- Sincroniza al abrir la app, al volver a ella, al recuperar la conexión, unos segundos después de cada cambio y cada 5 minutos, además del botón «Sincronizar ahora». Gana el cambio más reciente de cada registro; los borrados (lógicos) también se propagan. Los cambios recibidos repintan la pantalla sin interrumpir lo que estés escribiendo.
- **Ajustes → Sincronización**: configuración del proyecto (se guarda en cada dispositivo), cuenta (crear / iniciar / cerrar sesión), **primera unión** con resumen previo (dispositivo principal: subir; otro: sustituir por la nube, con copia de seguridad automática y posibilidad de deshacer), estado, «Diagnóstico» y «Desvincular».
- `supabase/schema.sql` (tabla, reglas de acceso y función que solo acepta cambios más recientes) y `GUIA-SINCRONIZACION.md`.
- Acceso a Supabase por su API REST, sin librerías nuevas; renovación automática de la sesión; mensajes de error claros.
- 19 pruebas nuevas (109 en total), con dos dispositivos simulados y un servidor de Supabase simulado.

**Corregido**
- Al volver a abrir la app tras importar una copia de otro dispositivo, ya no se crea un usuario local nuevo: se adopta el existente.

**Modelo de datos**: sin cambios ni migración. El estado de sincronización se guarda en `meta`, que no entra en las copias de seguridad ni se sube a la nube.

**Notas**: el service worker no guarda en caché las peticiones a Supabase. La sincronización es personal (una cuenta, tus dispositivos); la parte de entrenador y atleta con permisos por atleta sigue prevista para fases posteriores. No probado contra un proyecto real de Supabase (el entorno de desarrollo no tiene acceso): usa «Diagnóstico» en la primera configuración.

## 0.5.1 — Fase 5B: progresión híbrida con recomendaciones (2026-12-17)
**Añadido**
- **Recomendaciones al terminar un entreno** (completado o parcial), con reglas locales y sin IA: subir carga, mantener, más repeticiones, estancamiento y series sin completar. Cada una explica su motivo y cita lo que hiciste la vez anterior.
- **Reglas por programa** (pestaña «Progresión»): modelo (doble progresión, por peso o por repeticiones), incremento de carga (2,5 kg por defecto; cada ejercicio puede tener el suyo en la biblioteca) y sesiones para detectar estancamiento (3 por defecto).
- El esfuerzo solo se compara con objetivos de su misma escala (RIR con RIR, RPE con RPE).
- **Aceptar o rechazar**: «Aplicar a la semana siguiente» cambia solo la carga de ese ejercicio en la siguiente semana y misma sesión (respeta las excepciones por serie) y queda en el historial del programa. Las informativas se marcan como «Entendido». Rechazar no se vuelve a proponer con los mismos datos. Nada se modifica sin tu aprobación.
- Las pendientes se sustituyen al recalcular o al registrar de nuevo el ejercicio, y caducan al reabrir o eliminar el entreno.
- Pantalla **Recomendaciones** (desde Entrenar e Inicio) con las pendientes y las anteriores.
- 25 pruebas nuevas (90 en total), incluida la actualización de una base de datos de la versión anterior con datos.

**Modelo de datos / migración**: versión 2 del esquema. Añade el almacén `recommendations` (migración aditiva: solo crea el almacén; no modifica datos existentes) y los campos opcionales `programs.progressionRules` y `exercises.loadIncrementKg`. Las copias de seguridad de versiones anteriores se importan; una copia de la versión 2 no se puede importar en versiones anteriores.

**No incluido (a propósito)**: reglas de adaptación tras subir de carga; se probarán con el uso real.

## 0.5.0 — Fase 5A: registro de entrenos (2026-12-16)
**Añadido**
- **Entrenar**: sesiones de la semana de tu programa activo con su estado (pendiente, en curso, completada, parcial, omitida), selector de programa y semana, e historial de entrenos.
- **Empezar un entreno** guarda una **foto de lo planificado** (ejercicios, series, objetivos, cargas y la escala RIR/RPE de cada ejercicio). Editar o borrar la programación después no altera el entreno.
- **Registro de series** con autoguardado al salir de cada campo (kg, repeticiones y esfuerzo en la escala de cada ejercicio, guardada con cada valor). El peso de una serie se copia a las siguientes vacías. Series extra, notas por ejercicio, incidencias y nota de sesión. Se puede cerrar la app y retomar el entreno.
- **Planificado frente a realizado**: series completadas, repeticiones frente al rango, carga frente al objetivo y esfuerzo frente al objetivo **solo dentro de la misma escala** (RIR y RPE no se mezclan ni se convierten). Resumen por ejercicio y de la sesión, con cumplimiento.
- Referencia de «**última vez**» de cada ejercicio (une ejercicios fusionados).
- Corregir cualquier serie, cambiar la fecha, reabrir y eliminar entrenos (con confirmación; borrado lógico). Los entrenos importados del HTML antiguo aparecen marcados como «fecha estimada» y se pueden corregir.
- **Inicio**: tarjeta «Siguiente entreno».
- 11 pruebas nuevas (65 en total).

**Modelo de datos**: solo campos opcionales (`workoutLogs.incidents`, `workoutLogs.finishedAt`) y el estado «en curso». Sin migración.

**Pendiente (Fase 5B)**: progresión híbrida con recomendaciones aceptables o rechazables.

## 0.4.1 — Patrones, equipamiento y escala por ejercicio (2026-12-15)
**Cambiado**
- **Patrones de movimiento**: Tracción horizontal, Tracción vertical, Empuje horizontal, Empuje vertical, Bisagra de cadera, Triple flexo-extensión, Aislamiento y Otro. Adaptación de los ejercicios existentes: sentadilla y zancada → Triple flexo-extensión; core → Otro; el resto conserva su categoría (solo cambian los nombres «Tirón» → «Tracción» y «Bisagra» → «Bisagra de cadera»).
- **Equipamiento**: «Máquina» y «Polea» se unen en **«Máquina / polea»**.
- La corrección de los ejercicios existentes se hace sola al abrir la app (una sola operación atómica, idempotente; no duplica ni pierde ejercicios, conserva el resto de la ficha y no toca programas ni registros). Las copias de seguridad antiguas se adaptan al importarlas. Los valores desconocidos pasan a «Otro».
- El campo de escala del programa pasa a llamarse «Escala de esfuerzo por defecto».

**Añadido**
- **Escala RIR/RPE por ejercicio**: cada ejercicio puede heredar la de su sesión/programa o usar la suya. Prioridad: ejercicio > sesión > programa. Al cambiarla se convierte el objetivo de ese ejercicio (RPE = 10 − RIR) previa confirmación; lo no numérico se deja tal cual. El cambio de escala de una sesión ya no afecta a los ejercicios con escala propia. Las copias, plantillas y duplicados conservan la escala de cada ejercicio.
- 9 pruebas nuevas (54 en total).

**Modelo de datos**: campo opcional `prescribedExercises.intensityScale`. Sin cambio de versión del esquema ni migración de base de datos.

## 0.4.0 — Fase 4: biblioteca de ejercicios (2026-12-14)
**Añadido**
- Pantalla **Biblioteca de ejercicios** (desde Programas y desde el selector de ejercicios): búsqueda, filtros por músculo, equipamiento y patrón, y uso de cada ejercicio (programas y series registradas).
- Ficha completa: nombre, músculo principal, músculos secundarios, patrón de movimiento, equipamiento, tipo, observaciones y enlace de vídeo opcional (solo http/https).
- **Editar** (corrige erratas en todos los programas a la vez; los entrenos registrados conservan el nombre de su día), **archivar/restaurar**, **unir** duplicados y **eliminar** (solo si no se usa; si se usa, hay que archivar o unir).
- La unión es atómica: sustituye el ejercicio en los programas con su anotación en el historial de cada uno y **no reescribe los registros realizados** (el ejercicio origen queda con una marca «unido a…»).
- Detección de **posibles duplicados** por nombres parecidos, y aviso «¿Quisiste decir…?» al añadir ejercicios al programa.
- **Pack inicial opcional** de 52 ejercicios clasificados (botón «Añadir ejercicios básicos»); no duplica los existentes.
- **Objetivos de volumen editables** por músculo y criterio para los **músculos secundarios** (no contar / medio / completo), en Ajustes. Se guardan en el perfil de entrenador (incluidos en las copias de seguridad).
- La pestaña Volumen usa esos objetivos y cuenta los secundarios según el criterio elegido.
- 17 pruebas nuevas (45 en total).

**Modelo de datos**: solo campos opcionales nuevos (`exercises.archivedAt`, `exercises.mergedIntoId`, `coachProfiles.volumeTargets`, `coachProfiles.secondaryWeight`). Compatible con los datos anteriores, sin migración.

**Pendiente**: Fase 5 (registro de entrenos y progresión híbrida).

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
