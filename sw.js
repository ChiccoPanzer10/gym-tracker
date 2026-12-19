/* Service worker del Gym tracker.
   Serve a due cose: Chrome su Android lo richiede per far comparire "Installa",
   e permette di aprire l'app anche senza rete (in palestra il segnale spesso manca).

   - La pagina: prima la rete, così le modifiche caricate su GitHub arrivano subito.
     Se la rete manca o ci mette più di 3 secondi si usa l'ultima copia salvata.
   - Icone, font e libreria dei coriandoli: dalla copia salvata, aggiornata in secondo piano.
   Il progresso delle serie non passa di qui: sta nella memoria della pagina e non viene toccato. */

const CACHE = 'gym-tracker-v1';
const CORE = ['index.html', 'manifest.json', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png'];
const PAGE = new URL('index.html', self.registration.scope).href;   // la pagina si salva sempre con questo nome
const SLOW = 3000;
const EXTERNAL = ['fonts.googleapis.com', 'fonts.gstatic.com', 'cdn.jsdelivr.net'];

self.addEventListener('install', event => {
    event.waitUntil(
        caches.open(CACHE)
            // un file mancante nel repository non deve impedire l'installazione del service worker
            .then(cache => Promise.allSettled(CORE.map(file => cache.add(new Request(file, { cache: 'reload' })))))
            .then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', event => {
    event.waitUntil(
        caches.keys()
            .then(keys => Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key))))
            .then(() => self.clients.claim())
    );
});

async function pageNetworkFirst(request) {
    const cache = await caches.open(CACHE);
    // "no-cache" = chiede sempre al server se la pagina è cambiata (GitHub Pages la fa tenere 10 minuti
    // in memoria: senza questo le modifiche arriverebbero in ritardo). Se non è cambiata risponde subito "304".
    const network = fetch(request.url, { cache: 'no-cache' }).then(response => {
        if (response.redirected) return fetch(request);   // una pagina arrivata da un reindirizzamento non si può passare così
        if (response.ok) cache.put(PAGE, response.clone());
        return response;
    });
    network.catch(() => {});   // se arriva dopo il tempo limite l'errore non deve restare in sospeso
    const limit = new Promise(resolve => setTimeout(() => resolve(null), SLOW));
    try {
        const first = await Promise.race([network, limit]);
        if (first) return first;
    } catch (e) {}
    const saved = await cache.match(PAGE);
    return saved || network;   // senza copia salvata si aspetta la rete
}

async function cacheThenUpdate(event) {
    const request = event.request;
    const cache = await caches.open(CACHE);
    const saved = await cache.match(request, { ignoreVary: true });
    const update = fetch(request)
        .then(response => {
            if (response && (response.ok || response.type === 'opaque')) cache.put(request, response.clone());
            return response;
        })
        .catch(() => null);
    if (saved) {
        event.waitUntil(update);   // l'aggiornamento finisce in secondo piano
        return saved;
    }
    return (await update) || Response.error();
}

self.addEventListener('fetch', event => {
    const request = event.request;
    if (request.method !== 'GET') return;
    const url = new URL(request.url);
    if (request.mode === 'navigate') {
        if (url.origin === self.location.origin) event.respondWith(pageNetworkFirst(request));
        return;
    }
    if (url.origin === self.location.origin || EXTERNAL.includes(url.hostname)) {
        event.respondWith(cacheThenUpdate(event));
    }
});
