// Service worker generado por scripts/build-sw.mjs — no editar sw.js a mano: edita esta plantilla.
const CACHE = 'wm-7be85f053e';
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icons/favicon.svg",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./src/assets/fonts/fira-sans-latin-400-normal.woff2",
  "./src/assets/fonts/fira-sans-latin-500-normal.woff2",
  "./src/assets/fonts/fira-sans-latin-600-normal.woff2",
  "./src/assets/fonts/fira-sans-latin-700-normal.woff2",
  "./src/assets/fonts/livvic-latin-400-normal.woff2",
  "./src/assets/fonts/livvic-latin-500-normal.woff2",
  "./src/assets/fonts/livvic-latin-600-normal.woff2",
  "./src/assets/fonts/livvic-latin-700-normal.woff2",
  "./src/assets/fonts/pathway-gothic-one-latin-400-normal.woff2",
  "./src/assets/paw.svg",
  "./src/auth/session.js",
  "./src/data/index.js",
  "./src/data/indexeddb-repository.js",
  "./src/data/memory-repository.js",
  "./src/data/migrations.js",
  "./src/data/repository.js",
  "./src/data/schema.js",
  "./src/domain/catalog.js",
  "./src/domain/exercise-normalize.js",
  "./src/domain/exercise.js",
  "./src/domain/intensity.js",
  "./src/domain/legacy-converter.js",
  "./src/domain/muscles.js",
  "./src/domain/program-ops.js",
  "./src/domain/progression.js",
  "./src/domain/schedule.js",
  "./src/domain/similarity.js",
  "./src/domain/workout.js",
  "./src/main.js",
  "./src/services/backup-service.js",
  "./src/services/exercise-library-service.js",
  "./src/services/legacy-import-service.js",
  "./src/services/normalize-service.js",
  "./src/services/profile-service.js",
  "./src/services/program-editor-service.js",
  "./src/services/program-service.js",
  "./src/services/recommendation-service.js",
  "./src/services/volume-settings-service.js",
  "./src/services/workout-service.js",
  "./src/shared/errors.js",
  "./src/shared/ids.js",
  "./src/styles/base.css",
  "./src/styles/editor.css",
  "./src/styles/tokens.css",
  "./src/sync/engine.js",
  "./src/sync/manager.js",
  "./src/sync/storage.js",
  "./src/sync/supabase.js",
  "./src/ui/actions.js",
  "./src/ui/app.js",
  "./src/ui/chevrons.js",
  "./src/ui/dialogs.js",
  "./src/ui/dom.js",
  "./src/ui/icons.js",
  "./src/ui/logo.js",
  "./src/ui/program-actions.js",
  "./src/ui/theme.js",
  "./src/ui/views/home.js",
  "./src/ui/views/library.js",
  "./src/ui/views/placeholder.js",
  "./src/ui/views/program-detail.js",
  "./src/ui/views/programs.js",
  "./src/ui/views/recommendations.js",
  "./src/ui/views/settings.js",
  "./src/ui/views/sync-card.js",
  "./src/ui/views/train.js",
  "./src/ui/views/week-editor.js",
  "./src/ui/views/workout.js",
  "./src/version.js"
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('wm-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()));
});

// Cache primero: la app funciona sin conexión. Los datos del usuario NO pasan por aquí (están en IndexedDB).
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  if (new URL(e.request.url).origin !== self.location.origin) return; // sincronización (Supabase): siempre a la red, nunca en caché
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then((hit) => hit ?? fetch(e.request).catch(() =>
      e.request.mode === 'navigate' ? caches.match('./index.html') : Response.error())));
});
