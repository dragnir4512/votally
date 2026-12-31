/*
 * VOTALLY — service worker de l'application installable (PWA).
 *
 * RÈGLE : une seule chose est gardée sur le téléphone, la page « hors connexion » (offline.html).
 * Votes, classements, paiements, billets, espace organisateur et réponses de /api ne sont JAMAIS mis en cache ici :
 * tout vient du réseau, comme sur le site classique. Ne pas ajouter de cache de pages ou d'API dans ce fichier.
 *
 * Après une modification de offline.html, augmenter le numéro de OFFLINE_CACHE.
 */
const OFFLINE_CACHE = 'votally-hors-connexion-v1';
const OFFLINE_URL = '/offline.html';

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(OFFLINE_CACHE);
    await cache.add(new Request(OFFLINE_URL, { cache: 'reload' }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name !== OFFLINE_CACHE) await caches.delete(name);
    // La page est demandée au serveur sans attendre le réveil du service worker.
    if (self.registration.navigationPreload) await self.registration.navigationPreload.enable();
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  // Seule l'ouverture d'une page est surveillée ; le reste (API, images, scripts) ne passe pas par ici.
  if (request.mode !== 'navigate' || request.method !== 'GET') return;
  if (new URL(request.url).pathname.startsWith('/api/')) return;
  event.respondWith((async () => {
    try {
      return (await event.preloadResponse) || (await fetch(request));
    } catch {
      return (await caches.match(OFFLINE_URL, { cacheName: OFFLINE_CACHE })) || Response.error();
    }
  })());
});
