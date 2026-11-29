/* FR32: service worker. Keeps a copy of the pages and scripts so the survey opens with
no connection. Pages are always fetched fresh when online (network first) and the saved
copy is only used offline. /api requests are never cached here: survey.js keeps its own
copy of the bin list, and outbox.js holds records until they upload.
Change CACHE when the list below changes so old copies are cleared. */

const CACHE = "waste-collection-v2";
const SUPABASE_JS = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.min.js";
const PRECACHE = [
  "/index.html",
  "/survey.html",
  "/style.css",
  "/app.js",
  "/survey.js",
  "/outbox.js",
  "/alerts.js",
  "/data.js",
  SUPABASE_JS
];

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    //one by one, so a single missing file doesn't stop the rest from being saved
    await Promise.all(PRECACHE.map(url => cache.add(url).catch(err => console.warn("Not cached:", url, err))));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(n => n !== CACHE).map(n => caches.delete(n)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  const sameOrigin = url.origin === self.location.origin;
  if (sameOrigin && url.pathname.startsWith("/api/")) return;
  if (!sameOrigin && req.url !== SUPABASE_JS) return; //maps, charts, Supabase API: leave alone

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await fetch(req);
      if (res.ok && (sameOrigin || res.type === "cors")) cache.put(req, res.clone()).catch(() => {});
      return res;
    } catch (err) {
      //offline: QR links like survey.html?binId=... use the saved survey.html
      const saved = await cache.match(req, { ignoreSearch: req.mode === "navigate" });
      if (saved) return saved;
      throw err;
    }
  })());
});
