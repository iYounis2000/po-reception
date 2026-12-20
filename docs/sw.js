// P&O Reception offline cache (build 7f1fe89137)
const CACHE = 'po-7f1fe89137';
const FILES = ["./","app.css","app.js","chunk-5BEVYMCJ.js","chunk-C3K7QXID.js","chunk-E5UZOVZK.js","chunk-EFX3HPUO.js","chunk-FK6H3RFT.js","chunk-HBM7EWCC.js","chunk-L26IXLKZ.js","chunk-L3X67UAC.js","chunk-TBNQXRX5.js","config.js","hi-logo-blue.png","hi-logo-white.png","icon-192.png","icon-512.png","icon.svg","index.html","manifest.webmanifest"];
// cache: 'reload' = take the files from the server, never from the browser's own HTTP cache (GitHub Pages keeps files 10 minutes)
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))));
// "Update now" in the app asks the new version to take over at once
self.addEventListener('message', e => { if (e.data === 'skipWaiting') self.skipWaiting(); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request).catch(() => caches.match('./'))));
});
