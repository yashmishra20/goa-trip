/* Goa '26 service worker: network-first for our files (always fresh), cache fallback offline.
   Other sites (Google, YouTube, Mixkit, Open-Meteo) are never cached here. */
const V = "10";
const C = "goa26-v" + V;
const SHELL = ["./", "index.html", "manifest.webmanifest", "icon-192.png", "vendor/lenis/lenis.min.js", "vendor/three/three.module.min.js", "vendor/env/warm_bar_512.hdr",
  "media/cheers-wide.jpg", "media/cheers-blur.jpg"].concat(["styles.css", "extras.css", "data.js", "app.js", "tools.js", "sheet-live.js", "scene.js", "fx.js", "cheers-real.js", "drive.js", "smooth.js", "fx3d.js"].map(f => f + "?v=" + V));
self.addEventListener("install", e => { e.waitUntil(caches.open(C).then(c => Promise.all(SHELL.map(u => c.add(u).catch(() => {}))))); self.skipWaiting(); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== C).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  if (e.request.headers.get("range")) return;                 // let video range requests go straight to the network
  e.respondWith(fetch(e.request).then(r => { if (r.ok && r.status === 200) { const cp = r.clone(); caches.open(C).then(c => c.put(e.request, cp)).catch(() => {}); } return r; })
    .catch(() => caches.match(e.request, { ignoreSearch: false }).then(r => r || caches.match(e.request, { ignoreSearch: true })).then(r => r || caches.match("index.html"))));
});
