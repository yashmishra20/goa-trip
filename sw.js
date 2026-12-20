/* Goa '26 service worker: network-first for our files (always fresh), cache fallback offline.
   Other sites (Google, YouTube, Open-Meteo, fonts) are never cached here. */
const V = "31";
const C = "goa26-v" + V;
const SHELL = ["./", "index.html", "manifest.webmanifest", "icon-192.png", "vendor/fonts/instrument-serif-latin-400-normal.woff2", "vendor/fonts/instrument-serif-latin-400-italic.woff2", "vendor/fonts/bricolage-grotesque-latin-wght-normal.woff2", "media/mugs/meta.json"]
  .concat(["styles.css", "data.js", "app.js", "tools.js", "sheet-live.js", "ui.js", "world.js", "cheers.js", "drive.js", "memories.js", "vision.js"].map(f => f + "?v=" + V));
self.addEventListener("install", e => { e.waitUntil(caches.open(C).then(c => Promise.all(SHELL.map(u => c.add(u).catch(() => {}))))); self.skipWaiting(); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== C && k !== "goa26-models").map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  // big model files never change: serve from cache once downloaded (saves ~45 MB per visit)
  if (/\/vendor\/(models|faces|heic)\//.test(u.pathname) || /goa-cats\.js$/.test(u.pathname)) {
    e.respondWith(caches.open("goa26-models").then(c => c.match(e.request).then(hit => hit || fetch(e.request).then(r => { if (r.ok && r.status === 200) c.put(e.request, r.clone()).catch(() => {}); return r; }))));
    return;
  }
  e.respondWith(fetch(e.request).then(r => { if (r.ok && r.status === 200) { const cp = r.clone(); caches.open(C).then(c => c.put(e.request, cp)).catch(() => {}); } return r; })
    .catch(() => caches.match(e.request).then(r => r || caches.match(e.request, { ignoreSearch: true })).then(r => r || caches.match("index.html"))));
});
