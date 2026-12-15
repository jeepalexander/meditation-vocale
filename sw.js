/* Service worker de « Méditation vocale » (même principe que Belvédère).
   APP_VERSION doit changer à chaque version (tools/release.py le fait) : le navigateur ne réinstalle
   le service worker que si le contenu de ce fichier change.
   La nouvelle version se télécharge toute seule, mais l'ancienne reste servie tant que tu n'as pas
   touché « Installer » (message ACCEPTER), même après une fermeture de l'application.
   Les textes et audios (IndexedDB) ne sont jamais touchés. */
const APP_VERSION = '1.1.0';
const PREFIX = 'meditation-vocale-';
const CACHE_NAME = PREFIX + 'app-' + APP_VERSION;
const ETAT_CACHE = 'meditation-vocale-etat';
const ACCEPTEE = './__acceptee__';
const FILES = [
  './', 'index.html', 'app.js', 'ocr.js', 'manifest.webmanifest', 'nouveautes.json',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png', 'icons/apple-touch-icon.png',
  'vendor/tesseract/tesseract.min.js', 'vendor/tesseract/worker.min.js', 'lang/fra.traineddata.gz',
  'vendor/tesseract/core/tesseract-core-lstm.wasm.js',
  'vendor/tesseract/core/tesseract-core-relaxedsimd-lstm.wasm.js',
  'vendor/tesseract/core/tesseract-core-simd-lstm.wasm.js'
];
let acceptee = null;

async function lireEtat(){
  try { const r = await (await caches.open(ETAT_CACHE)).match(ACCEPTEE); return r ? await r.json() : null; } catch(e) { return null; }
}
async function ecrireEtat(e){
  const c = await caches.open(ETAT_CACHE);
  await c.put(ACCEPTEE, new Response(JSON.stringify(e), { headers: { 'Content-Type': 'application/json' } }));
}
async function cacheServi(){
  if (!acceptee){ const e = await lireEtat(); acceptee = (e && e.cache) || CACHE_NAME; }
  if (acceptee !== CACHE_NAME && !(await caches.has(acceptee))) acceptee = CACHE_NAME;
  return acceptee;
}
async function nettoyer(){
  const garder = new Set([CACHE_NAME, acceptee, ETAT_CACHE]);
  for (const k of await caches.keys()) if (k.startsWith(PREFIX) && !garder.has(k)) await caches.delete(k);
}
async function accepter(){
  acceptee = CACHE_NAME;
  await ecrireEtat({ cache: CACHE_NAME });
  await nettoyer();
}
async function nouveautes(){
  try { const r = await (await caches.open(CACHE_NAME)).match('nouveautes.json'); return r ? await r.json() : {}; } catch(e) { return {}; }
}

self.addEventListener('install', e => {
  // cache: 'reload' : on prend les fichiers sur le serveur, jamais une copie périmée du navigateur
  e.waitUntil(caches.open(CACHE_NAME)
    .then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const etat = await lireEtat();
    // Sans version acceptée (première installation, ou ancien système v5/v6/v7), celle-ci est acceptée d'office
    if (etat && etat.cache && etat.cache !== CACHE_NAME && await caches.has(etat.cache)) acceptee = etat.cache;
    else { acceptee = CACHE_NAME; await ecrireEtat({ cache: CACHE_NAME }); }
    await nettoyer();
    await self.clients.claim();
    (await self.clients.matchAll()).forEach(c => c.postMessage({ type: 'SW_ACTIVATED', version: APP_VERSION }));
  })());
});
self.addEventListener('message', event => {
  const d = event.data; if (!d) return;
  const repondre = m => { if (event.ports && event.ports[0]) event.ports[0].postMessage(m); else if (event.source) event.source.postMessage(m); };
  if (d.type === 'ETAT_MAJ') event.waitUntil((async () => {
    const servi = await cacheServi();
    repondre({ type: 'ETAT_MAJ', version: APP_VERSION, servie: servi.slice((PREFIX + 'app-').length), nouveautes: await nouveautes() });
  })());
  if (d.type === 'ACCEPTER') event.waitUntil(accepter().then(() => repondre({ type: 'ACCEPTEE', version: APP_VERSION })));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  if (req.headers.has('range')) { e.respondWith(rangeResponse(req)); return; }
  e.respondWith((async () => {
    const c = await caches.open(await cacheServi());
    const hit = await c.match(req, { ignoreSearch: true });
    if (hit) return hit;
    try { return await fetch(req); }
    catch(err) { return req.mode === 'navigate' ? (await c.match('./')) || Response.error() : Response.error(); }
  })());
});

// Safari lit l'audio par morceaux (requêtes « Range ») : on les sert depuis le cache pour le hors-ligne
async function rangeResponse(req){
  const url = req.url.split('#')[0];
  const c = await caches.open(await cacheServi());
  let res = await c.match(url, { ignoreSearch: true });
  if (!res) { try { return await fetch(req); } catch(e) { return Response.error(); } }
  const buf = await res.arrayBuffer();
  const m = /bytes=(\d*)-(\d*)/.exec(req.headers.get('range') || '');
  const size = buf.byteLength;
  let start = m && m[1] ? parseInt(m[1], 10) : 0;
  let end = m && m[2] ? parseInt(m[2], 10) : size - 1;
  if (!m || !m[1]) { if (m && m[2]) { start = Math.max(0, size - parseInt(m[2], 10)); end = size - 1; } }
  end = Math.min(end, size - 1);
  return new Response(buf.slice(start, end + 1), { status: 206, statusText: 'Partial Content', headers: {
    'Content-Type': res.headers.get('Content-Type') || 'audio/mpeg',
    'Content-Range': `bytes ${start}-${end}/${size}`,
    'Content-Length': String(end - start + 1), 'Accept-Ranges': 'bytes' } });
}
