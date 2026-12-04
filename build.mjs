// Bundles src/ into docs/ (what GitHub Pages serves):
//   index.html          the hub app
//   transfer-test.html  the original QR transfer prototype
//   zxing_reader.wasm   QR reader engine, served locally so it works offline
//   sw.js               caches everything so the app opens with no signal
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync } from 'node:fs';

mkdirSync('docs', { recursive: true });
const pages = [['src/hub.js', 'src/index.html', 'docs/index.html'], ['src/transfer-test.js', 'src/transfer-test.html', 'docs/transfer-test.html']];
for (const [entry, tpl, out] of pages) {
  const res = await build({ entryPoints: [entry], bundle: true, minify: true, format: 'iife', target: ['es2020', 'safari15'], write: false, loader: { '.json': 'json' } });
  const js = res.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
  const stamp = new Date().toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const html = readFileSync(tpl, 'utf8').replace('/*APP*/', () => js).replace('__BUILD__', stamp);
  writeFileSync(out, html);
  console.log(out, (html.length / 1024).toFixed(0), 'KB');
}
copyFileSync('node_modules/zxing-wasm/dist/reader/zxing_reader.wasm', 'docs/zxing_reader.wasm');
for (const f of ['icon.svg', 'icon-180.png', 'icon-192.png', 'icon-512.png']) if (existsSync('assets/' + f)) copyFileSync('assets/' + f, 'docs/' + f);
mkdirSync('docs/events', { recursive: true });
copyFileSync('assets/events/2026-hopper.tsv', 'docs/events/2026-hopper.tsv');

// On a plain static copy of the site (GitHub Pages), /api/ping is this file and
// says "no cloud here". On Cloudflare the Worker answers /api/* before the files.
mkdirSync('docs/api', { recursive: true });
writeFileSync('docs/api/ping', JSON.stringify({ ok: true, app: 'none' }));
writeFileSync('docs/manifest.webmanifest', JSON.stringify({
  id: './', name: 'Scout Sync', short_name: 'Scout Sync', description: 'Offline-first FRC scouting', start_url: './', scope: './', display: 'standalone',
  background_color: '#000000', theme_color: '#000000',
  icons: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }, { src: 'icon-512.png', sizes: '512x512', type: 'image/png' }, { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml' }],
}, null, 2));

const version = Date.now().toString(36);
const files = ['./', './index.html', './transfer-test.html', './zxing_reader.wasm', './manifest.webmanifest', './icon.svg', './icon-180.png', './icon-192.png', './icon-512.png', './events/2026-hopper.tsv'];
writeFileSync('docs/sw.js', `// Caches the app so it opens with no signal. Online, it fetches fresh copies
// (asking the server rather than the browser's own cache, so updates show on the
// next reload) and falls back to the cache when the network fails.
const C='scout-sync-${version}';
self.addEventListener('install',e=>{self.skipWaiting();e.waitUntil(caches.open(C).then(c=>c.addAll(${JSON.stringify(files)})))});
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(n=>n!==C).map(n=>caches.delete(n)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{if(e.request.method!=='GET'||new URL(e.request.url).pathname.includes('/api/'))return;e.respondWith(fetch(e.request,{cache:'no-cache'}).then(r=>{if(r.ok){const cl=r.clone();caches.open(C).then(c=>c.put(e.request,cl))}return r}).catch(()=>caches.match(e.request,{ignoreSearch:true}).then(r=>r||caches.match('./index.html'))))});
`);
