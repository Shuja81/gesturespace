// Offline support: the app shell and the hand model are cached after the first visit.
const CACHE = 'gestures-v16';
const SHELL = ['./', 'index.html', 'dashboard.html', 'styles.css', 'manifest.webmanifest', 'icons/icon.png', 'js/app.js', 'js/handui.js', 'js/rigidity.js', 'js/puzzles.js', 'js/physics.js', 'js/gestures.js', 'js/model.js', 'js/synthetic.js', 'js/tracker.js', 'js/tutorial.js', 'js/view3d.js', 'js/viewer.js', 'js/accuracy.js', 'js/viewer-core.js',
  'vendor/three/three.module.js', 'vendor/mediapipe/vision_bundle.mjs', 'vendor/mediapipe/vision_wasm_internal.js', 'vendor/mediapipe/vision_wasm_internal.wasm', 'models/hand_landmarker.task'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;
  const isAsset = url.pathname.includes('/vendor/') || url.pathname.includes('/models/');
  if (isAsset) {
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((res) => { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return res; })));
    return;
  }
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' })
      .then((res) => { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return res; })
      .catch(() => caches.match(e.request))
  );
});
