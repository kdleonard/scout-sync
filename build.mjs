// Bundles src/ into one self-contained dist/index.html (plus a tiny offline service worker).
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs';

const out = await build({ entryPoints: ['src/app.js'], bundle: true, minify: true, format: 'iife', target: 'es2020', write: false });
const js = out.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const html = readFileSync('src/index.html', 'utf8').replace('/*APP*/', () => js);
mkdirSync('docs', { recursive: true });
writeFileSync('docs/index.html', html);
copyFileSync('node_modules/zxing-wasm/dist/reader/zxing_reader.wasm', 'docs/zxing_reader.wasm');
const version = Date.now().toString(36);
writeFileSync('docs/sw.js', `// Caches the page so it opens with no signal.
const C='scout-sync-${version}';
self.addEventListener('install',e=>{self.skipWaiting();e.waitUntil(caches.open(C).then(c=>c.addAll(['./','./index.html','./zxing_reader.wasm'])))});
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(n=>n!==C).map(n=>caches.delete(n)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{if(e.request.method!=='GET')return;e.respondWith(fetch(e.request).then(r=>{const cl=r.clone();caches.open(C).then(c=>c.put(e.request,cl));return r}).catch(()=>caches.match(e.request,{ignoreSearch:true}).then(r=>r||caches.match('./index.html'))))});
`);
console.log('docs/index.html', (html.length / 1024).toFixed(0), 'KB');
