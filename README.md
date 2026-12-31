# Wild Movement Training

App de entrenamiento local-first (PWA): HTML + CSS + JavaScript sin build, sin servidores y sin costes.
Los datos se guardan en el dispositivo (IndexedDB). Funciona offline una vez cargada.

## Probar en local
```bash
npm install          # solo para las pruebas (fake-indexeddb)
npm run serve        # http://localhost:8080
npm test             # 115 pruebas
```
> No abras `index.html` con doble clic (`file://`): los módulos ES y el service worker requieren `http(s)`.

## Después de cambiar archivos de la app
```bash
node scripts/build-sw.mjs   # regenera sw.js (lista de precarga y versión de caché)
npm test
```

## Publicar gratis en GitHub Pages
1. Crea un repositorio en GitHub y sube **el contenido de esta carpeta** (con `.gitignore`, sin `node_modules`).
2. Settings → Pages → Source: *Deploy from a branch* → `main` / `/ (root)`.
3. Abre la URL `https://<usuario>.github.io/<repositorio>/` en el móvil y elige «Añadir a pantalla de inicio».
Los datos de cada dispositivo son locales: usa Ajustes → Descargar copia con regularidad.

## Estructura
```
src/ui        interfaz (vistas, diálogos, navegación)
src/domain    reglas puras (músculos, rangos de reps, semanas, programación, conversión del HTML antiguo)
src/services  casos de uso (perfil, importación, copias, edición de programas)
src/data      esquema, repositorio (IndexedDB / memoria), migraciones
src/auth      sesión local (NO es seguridad; la real llegará con Supabase)
legacy/       HTML original, sin modificar
```

## Sincronización entre dispositivos
Ver `GUIA-SINCRONIZACION.md` (Supabase gratuito) y `supabase/schema.sql`. La configuración se introduce en Ajustes de cada dispositivo.

## Cambiar a Supabase en el futuro
Solo `src/data` conoce el almacenamiento. Bastará una clase que extienda `Repository` e implemente las primitivas `_get`, `_getAll`, `_getByIndex`, `_putMany` y `_replaceAll`.

## Licencias
Fuentes Fira Sans, Livvic y Pathway Gothic One (SIL OFL), incluidas en `src/assets/fonts`. Chart.js (MIT) se añadirá en la Fase 6.
