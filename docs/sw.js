// Caches the app so it opens with no signal. Online, it fetches fresh copies
// (asking the server rather than the browser's own cache, so updates show on the
// next reload) and falls back to the cache when the network fails.
const C='scout-sync-mx92rehd';
self.addEventListener('install',e=>{self.skipWaiting();e.waitUntil(caches.open(C).then(c=>c.addAll(["./","./index.html","./transfer-test.html","./zxing_reader.wasm","./manifest.webmanifest","./icon.svg","./icon-180.png","./icon-192.png","./icon-512.png","./events/2026-hopper.tsv"])))});
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(n=>n!==C).map(n=>caches.delete(n)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{if(e.request.method!=='GET'||new URL(e.request.url).pathname.includes('/api/'))return;e.respondWith(fetch(e.request,{cache:'no-cache'}).then(r=>{if(r.ok){const cl=r.clone();caches.open(C).then(c=>c.put(e.request,cl))}return r}).catch(()=>caches.match(e.request,{ignoreSearch:true}).then(r=>r||caches.match('./index.html'))))});
