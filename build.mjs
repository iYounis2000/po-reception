import * as esbuild from 'esbuild';
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto';
const out = 'dist';
fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out);
await esbuild.build({ entryPoints: ['src/app.js'], bundle: true, format: 'esm', splitting: true, outdir: out, minify: true, target: 'es2020', chunkNames: 'chunk-[hash]', logLevel: 'warning' });
for (const f of fs.readdirSync('public')) fs.copyFileSync(path.join('public', f), path.join(out, f));
const files = fs.readdirSync(out).filter(f => f !== 'sw.js');
const h = crypto.createHash('sha256'); files.sort().forEach(f => h.update(f).update(fs.readFileSync(path.join(out, f))));
const ver = h.digest('hex').slice(0, 10);
fs.writeFileSync(path.join(out, 'sw.js'), `// P&O Reception offline cache (build ${ver})
const CACHE = 'po-${ver}';
const FILES = ${JSON.stringify(['./'].concat(files))};
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES))));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request).catch(() => caches.match('./'))));
});
`);
console.log('built', ver, files.length, 'files');
