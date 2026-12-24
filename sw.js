// 인터넷 없이도 열리도록 캐시 (네트워크 우선)
const CACHE = 'quizgrader-v3';
const FILES = ['./', 'index.html', 'style.css', 'core.js', 'zipgrade.js', 'xlsx.js', 'app.js', 'manifest.json'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES))));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request)));
});
