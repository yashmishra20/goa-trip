/* Goa '26 — "Drive" sheet.
   Websites can't draw on CarPlay / Android Auto directly. What works: hand the trip
   to a navigation app on the phone. When the phone is plugged into the car,
   Google Maps / Apple Maps / Waze show that route on the car screen. */
(function () {
  "use strict";
  const T = window.TRIP || {};
  const STAY = [15.616, 73.763];
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const R = Math.PI / 180;
  function hav(a, b) { const dp = (b[0] - a[0]) * R, dl = (b[1] - a[1]) * R, h = Math.sin(dp / 2) ** 2 + Math.cos(a[0] * R) * Math.cos(b[0] * R) * Math.sin(dl / 2) ** 2; return 6371 * 2 * Math.asin(Math.sqrt(h)); }
  const road = k => k * 1.35;                       // straight line → Goa road distance
  const mins = (k, peak) => Math.round(road(k) / (peak ? 22 : 32) * 60 + 4);
  const isApple = /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent) && "ontouchend" in document;
  const isAndroid = /Android/i.test(navigator.userAgent);

  const links = (lat, lon, name) => ({
    google: `https://www.google.com/maps/dir/?api=1&destination=${lat},${lon}&travelmode=driving&dir_action=navigate`,
    apple: `https://maps.apple.com/?daddr=${lat},${lon}&dirflg=d&q=${encodeURIComponent(name)}`,
    waze: `https://waze.com/ul?ll=${lat},${lon}&navigate=yes`,
    android: `google.navigation:q=${lat},${lon}&mode=d`
  });

  const sheet = document.createElement("div");
  sheet.className = "dsheet"; sheet.hidden = true; sheet.setAttribute("role", "dialog"); sheet.setAttribute("aria-modal", "true"); sheet.setAttribute("aria-labelledby", "dtitle");
  sheet.innerHTML = `<div class="dpanel" tabindex="-1"><div class="dgrab"></div>
    <div class="dhead"><div><p class="dk">Drive</p><h3 id="dtitle"></h3></div><button class="x" data-dclose aria-label="Close">✕</button></div>
    <div class="dstats"><div><b id="dkm"></b><span>from the Airbnb</span></div><div><b id="dmin"></b><span>normal traffic</span></div><div><b id="dpeak"></b><span>Dec peak traffic</span></div></div>
    <div class="dlive" id="dlive"><button class="dloc" id="dloc">📍 Distance from where I am now</button></div>
    <div class="dbtns" id="dbtns"></div>
    <div class="dcar"><b>🚗 On the car screen</b><span>Plug your phone into the car (or connect wirelessly) first. Tap a button above and the route opens on CarPlay or Android Auto automatically.</span></div>
    <div class="dshare"><button id="dshare">Send to the group</button><button id="dcopy">Copy link</button></div>
  </div>`;
  document.body.append(sheet);
  let cur = null, lastFocus = null;

  function open(lat, lon, name) {
    lat = +lat; lon = +lon; cur = { lat, lon, name }; lastFocus = document.activeElement;
    const k = hav(STAY, [lat, lon]);
    $("#dtitle").textContent = name;
    $("#dkm").textContent = `${Math.max(0.2, road(k)).toFixed(1)} km`;
    $("#dmin").textContent = `~${mins(k)} min`;
    $("#dpeak").textContent = `~${mins(k, 1)} min`;
    $("#dlive").innerHTML = `<button class="dloc" id="dloc">📍 Distance from where I am now</button>`;
    $("#dloc").onclick = locate;
    const L = links(lat, lon, name);
    const order = isApple ? ["apple", "google", "waze"] : ["google", "waze", "apple"];
    const meta = { google: ["Google Maps", "CarPlay + Android Auto"], apple: ["Apple Maps", "CarPlay"], waze: ["Waze", "CarPlay + Android Auto"] };
    $("#dbtns").innerHTML = order.map((k2, i) => `<a class="dbtn ${i ? "" : "main"}" data-app="${k2}" href="${L[k2]}" target="_blank" rel="noopener"><b>${meta[k2][0]}</b><span>${meta[k2][1]}</span></a>`).join("");
    sheet.hidden = false; requestAnimationFrame(() => sheet.classList.add("on"));
    document.documentElement.style.overflow = "hidden";
    setTimeout(() => sheet.querySelector(".dpanel").focus(), 50);
  }
  function close() {
    sheet.classList.remove("on"); document.documentElement.style.overflow = "";
    setTimeout(() => { sheet.hidden = true; }, 320);
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }
  function locate() {
    const box = $("#dlive");
    if (!navigator.geolocation) { box.innerHTML = `<p class="dnote">This browser can't share location.</p>`; return; }
    box.innerHTML = `<p class="dnote">Finding you…</p>`;
    navigator.geolocation.getCurrentPosition(p => {
      const k = hav([p.coords.latitude, p.coords.longitude], [cur.lat, cur.lon]);
      box.innerHTML = `<p class="dnote"><b>${road(k).toFixed(1)} km</b> from you · about <b>${mins(k)}–${mins(k, 1)} min</b> by car right now (estimate). The nav app will give the live time.</p>`;
    }, () => { box.innerHTML = `<p class="dnote">Location is off. Allow it in your browser settings to see this.</p>`; }, { enableHighAccuracy: true, timeout: 9000, maximumAge: 60000 });
  }
  sheet.addEventListener("click", e => { if (e.target === sheet || e.target.closest("[data-dclose]")) close(); });
  addEventListener("keydown", e => {
    if (sheet.hidden) return;
    if (e.key === "Escape") close();
    if (e.key === "Tab") { const f = [...sheet.querySelectorAll("button,a")]; if (!f.length) return; const a = f[0], z = f[f.length - 1]; if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); } }
  });
  // Android: try the native nav intent first (opens Google Maps nav → Android Auto), fall back to web link.
  sheet.addEventListener("click", e => {
    const a = e.target.closest('[data-app="google"]'); if (!a || !isAndroid || !cur) return;
    e.preventDefault(); const L = links(cur.lat, cur.lon, cur.name), t = setTimeout(() => { location.href = L.google; }, 700);
    addEventListener("blur", () => clearTimeout(t), { once: true }); location.href = L.android;
  });
  sheet.addEventListener("click", async e => {
    if (!cur) return;
    const url = links(cur.lat, cur.lon, cur.name).google;
    if (e.target.id === "dshare") {
      const data = { title: cur.name, text: `${cur.name}: let's go 🚗`, url };
      try { if (navigator.share) await navigator.share(data); else { await navigator.clipboard.writeText(url); e.target.textContent = "Link copied ✓"; } } catch (err) {}
    }
    if (e.target.id === "dcopy") { try { await navigator.clipboard.writeText(url); e.target.textContent = "Copied ✓"; } catch (err) { prompt("Copy this link", url); } setTimeout(() => e.target.textContent = "Copy link", 1600); }
  });
  // swipe down to close on phones
  let sy = null; const panel = sheet.querySelector(".dpanel");
  panel.addEventListener("touchstart", e => { sy = e.touches[0].clientY; }, { passive: true });
  panel.addEventListener("touchmove", e => { if (sy == null) return; const d = e.touches[0].clientY - sy; if (d > 0 && panel.scrollTop <= 0) panel.style.transform = `translateY(${d}px)`; }, { passive: true });
  panel.addEventListener("touchend", e => { const d = (e.changedTouches[0].clientY - (sy || 0)); panel.style.transform = ""; sy = null; if (d > 110) close(); });

  document.addEventListener("click", e => {
    const b = e.target.closest("[data-drive]"); if (!b) return;
    e.preventDefault(); const [lat, lon] = b.dataset.drive.split(","); open(lat, lon, b.dataset.title || "Destination");
  });
  window.GoaDrive = open;
})();
/* install prompt (Android/desktop Chrome); iOS users use Share → Add to Home Screen */
(function () {
  let ev = null; const b = document.getElementById("install"); if (!b) return;
  addEventListener("beforeinstallprompt", e => { e.preventDefault(); ev = e; b.hidden = false; });
  b.onclick = async () => { if (!ev) return; ev.prompt(); try { await ev.userChoice; } catch (e) {} ev = null; b.hidden = true; };
  addEventListener("appinstalled", () => { b.hidden = true; });
})();
