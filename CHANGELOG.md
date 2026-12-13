# Registro de cambios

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
