/* Goa '26 trip site: all data in data.js (window.TRIP) */
(function () {
const T = window.TRIP;
const $ = s => document.querySelector(s);
const esc = s => String(s ?? "");
const fmt = n => "₹" + Number(n).toLocaleString("en-IN");
const enc = encodeURIComponent;
const gmSearch = q => "https://www.google.com/maps/search/?api=1&query=" + enc(q);
const gmEmbed = q => "https://maps.google.com/maps?q=" + enc(q) + "&z=15&output=embed";
const routeEmbed = st => "https://maps.google.com/maps?saddr=" + enc(st[0]) + "&daddr=" + st.slice(1).map(enc).join("+to:") + "&output=embed";
const dirLink = st => { let u = "https://www.google.com/maps/dir/?api=1&travelmode=driving&origin=" + enc(st[0]) + "&destination=" + enc(st[st.length - 1]); if (st.length > 2) u += "&waypoints=" + enc(st.slice(1, -1).join("|")); return u; };
const gsearch = q => "https://www.google.com/search?q=" + enc(q);
const fq = p => p.name + ", " + p.area + ", Goa";
const ppq = n => n.split("(")[0].trim() + ", Goa";
const STAY_LL = [15.616, 73.763];
function km(lat, lon) { const R = Math.PI / 180, a = STAY_LL[0] * R, b = lat * R, dl = (lon - STAY_LL[1]) * R, dp = b - a; const h = Math.sin(dp / 2) ** 2 + Math.cos(a) * Math.cos(b) * Math.sin(dl / 2) ** 2; return Math.round(6371 * 2 * Math.asin(Math.sqrt(h)) * 1.35 * 10) / 10; }
const est3 = p => p.for_two ? [Math.round(p.for_two * 1.65 / 100) * 100, Math.round(p.for_two * 2.1 / 100) * 100] : null;

/* ---------- countdown ---------- */
function tick() {
  const t = new Date("2026-12-24T19:00:00+05:30") - new Date();
  const el = $("#countdown");
  if (t <= 0) { el.innerHTML = `<div><b>🌴</b><span>We're in Goa</span></div>`; return; }
  const v = [Math.floor(t / 864e5), Math.floor(t / 36e5) % 24, Math.floor(t / 6e4) % 60, Math.floor(t / 1e3) % 60], lab = ["days", "hours", "mins", "secs"];
  if (!el.dataset.built) { el.dataset.built = 1; el.innerHTML = lab.map(l => `<div><b></b><span>${l}</span></div>`).join("") + `<p class="cdnote">until wheels-down at Mopa · Thu 24 Dec, 7:00 PM</p>`; }
  el.querySelectorAll("b").forEach((b, k) => { const s = String(v[k]).padStart(2, "0"); if (b.textContent !== s) { b.textContent = s; b.classList.remove("flip"); void b.offsetWidth; b.classList.add("flip"); } });
}
tick(); setInterval(tick, 1000);

/* ---------- food card ---------- */
let fPure = false, fNI = false, fBar = false, fMax = 1e9, fQ = "";
function passes(p, useQ) {
  if (fPure && p.veg !== "pure") return false;
  if (fNI && !p.north_indian) return false;
  if (fBar && !p.alcohol) return false;
  if (p.for_two && p.for_two > fMax) return false;
  if (useQ && fQ) { const b = (p.name + " " + p.area + " " + p.menu + " " + p.why + " " + p.kind + " " + (p.tags || []).join(" ")).toLowerCase(); if (!b.includes(fQ)) return false; }
  return true;
}
function tags(p) {
  return (p.veg === "pure" ? `<span class="tag t-pure">🟢 100% veg</span>` : `<span class="tag t-veg">🥗 Good veg options</span>`)
    + (p.north_indian ? `<span class="tag t-ni">🫓 North Indian</span>` : "")
    + (p.alcohol ? `<span class="tag t-bar">🍺 Alcohol</span>` : "")
    + ((p.tags || []).includes("late") ? `<span class="tag t-late">🌙 Late</span>` : "")
    + ((p.tags || []).includes("confirmed") ? `<span class="tag t-conf">✅ Booked</span>` : "");
}
function fcard(k, target) {
  const p = T.F[k], e = est3(p);
  return `<article class="fc"><div class="top"><div>${tags(p)}</div><div class="kind">${esc(p.kind)} · ${esc(p.area)}</div><h4>${esc(p.name)}</h4>
  <div class="row">📍 ~${km(p.lat, p.lon)} km from stay · 🕒 ${esc(p.hours)}</div></div>
  <div class="body">
   <div class="price">${p.for_two ? fmt(p.for_two) + " for two" : "Price not listed"}${e ? ` <small>· ≈ ${fmt(e[0])}–${fmt(e[1])} for 3 at peak</small>` : ""}</div>
   <div class="row">⭐ ${esc(p.rating)} · 📅 ${esc(p.book)}</div>
   <div class="why">${esc(p.why)}</div>
   <div class="menu">🍴 <b>Menu highlights:</b> ${esc(p.menu)}</div>
   <div class="acts">
    <button class="drv" data-drive="${p.lat},${p.lon}" data-title="${esc(p.name)}">🚗 Drive</button>
    <button class="g" data-map="${enc(fq(p))}" data-title="${esc(p.name)}" data-target="${target || "modal"}">🗺️ Show on map</button>
    <a href="${gmSearch(fq(p))}" target="_blank" rel="noopener">📸 Photos &amp; menu</a>
    <a href="${dirLink([T.STAY, fq(p)])}" target="_blank" rel="noopener">🧭 Directions</a>
    <a href="${gsearch(p.name + " " + p.area + " Goa zomato menu")}" target="_blank" rel="noopener">🧾 Zomato</a>
    ${p.site ? `<a href="${p.site}" target="_blank" rel="noopener">🌐 Website</a>` : `<a href="${gsearch(p.name + " " + p.area + " Goa reviews")}" target="_blank" rel="noopener">💬 Reviews</a>`}
   </div></div></article>`;
}

/* ---------- map loading (day iframe / modal) ---------- */
// the Google Maps iframe is heavy: only load it once the planner is close to the screen
let dmNear = false, dmPending = null;
function dayMapSrc(u) { if (dmNear) $("#daymap").src = u; else dmPending = u; }
new IntersectionObserver((es, o) => { if (es[0].isIntersecting) { dmNear = true; if (dmPending) $("#daymap").src = dmPending; o.disconnect(); } }, { rootMargin: "80% 0px" }).observe($("#daymap"));
let curRoute = null;
function showOnDayMap(q, title) { dayMapSrc(gmEmbed(q)); $("#maptitle").textContent = "📍 " + title; $("#maplink").href = gmSearch(q); if (window.innerWidth < 900) $(".mapcard").scrollIntoView({ behavior: "smooth", block: "center" }); }
function openModal(q, title) {
  $("#modaltitle").textContent = title; $("#modalmap").src = gmEmbed(q);
  $("#modalft").innerHTML = `<div class="acts"><a class="g" href="${gmSearch(q)}" target="_blank" rel="noopener">Open in Google Maps ↗</a><a href="${dirLink([T.STAY, q])}" target="_blank" rel="noopener">🧭 Directions from stay</a></div>`;
  $("#modal").hidden = false;
}
$("#modalx").onclick = () => { $("#modal").hidden = true; $("#modalmap").src = "about:blank"; };
$("#modal").onclick = e => { if (e.target.id === "modal") $("#modalx").click(); };
document.addEventListener("click", e => {
  const b = e.target.closest("[data-map]"); if (!b) return;
  const q = decodeURIComponent(b.dataset.map), t = b.dataset.title;
  if (b.dataset.target === "day") showOnDayMap(q, t); else openModal(q, t);
});
$("#backroute").onclick = () => { if (curRoute) setRoute(curRoute); };
function setRoute(fd) { curRoute = fd; dayMapSrc(routeEmbed(fd.route)); $("#maplink").href = dirLink(fd.route); $("#maptitle").textContent = `Today's route · ${fd.route.length} stops`; }

/* ---------- day planner ---------- */
let cur = 0;
try { const s = +localStorage.getItem("goa-day"); if (T.D[s]) cur = s; } catch (e) {}
{ const now = new Date(), ist = new Date(now.getTime() + (330 + now.getTimezoneOffset()) * 6e4); if (ist.getFullYear() === 2026 && ist.getMonth() === 11) { const di = T.D.findIndex(d => +d.d === ist.getDate()); if (di >= 0) cur = di; } }
const dayType = d => d.type === "party" ? ["party", "🎧 Club night"] : d.type === "late" ? ["late", "🍸 Late drinking night"] : ["chill", "🌊 Chill day"];
function dayTabs() {
  $("#daytabs").innerHTML = T.D.map((d, i) => { const [c, l] = dayType(d); const col = c === "party" ? "#c2185b" : c === "late" ? "#6a3fb5" : "#0f8f9b";
    return `<button class="daytab ${i === cur ? "on" : ""}" data-i="${i}"><b>${d.lab}<span class="dot" style="background:${col}"></span></b><small>${l.replace(/^\S+ /, "")}</small></button>`; }).join("");
  document.querySelectorAll(".daytab").forEach(b => b.onclick = () => { cur = +b.dataset.i; try { localStorage.setItem("goa-day", cur); } catch (e) {} renderDay(); });
}
function renderDay() {
  dayTabs();
  const d = T.D[cur], fd = T.FD[d.d], [cls, lbl] = dayType(d);
  let lo = 0, hi = 0; d.items.forEach(it => { if (it.c) { lo += it.c[0]; hi += it.c[1]; } });
  $("#dayhead").innerHTML = `<div class="dayhero ${cls}"><span class="badge">${lbl}</span><h3>${d.lab} Dec · ${esc(d.title)}</h3>
   <p>${esc(d.why)}</p>${d.carry ? `<p>↩ ${esc(d.carry)}</p>` : ""}<div class="sunline">🌅 ${esc(d.sunset).replace(/^🌅\s*/, "")}</div>
   <div class="daycost">Day estimate for 3 (plan items): ${fmt(lo)}–${fmt(hi)}</div></div>`;
  $("#timeline").innerHTML = d.items.map((it, j) => {
    const pl = T.PP[it.p] || {}; const tp = pl.tP;
    const dist = pl.km ? `🚗 ~${pl.km} km · ${pl.tN} min normal · ${tp}${typeof tp === "number" ? " min" : ""} Dec peak` : "🏠 At your base";
    const alt = it.alt ? `<details class="alts"><summary>Plan B options (${it.alt.length})</summary><ul>${it.alt.map(a => `<li><b>${esc(a[0])}</b>: ${esc(a[1])}<span class="ease">${esc(a[2])}</span></li>`).join("")}</ul></details>` : "";
    return `<li class="ti ${it.k || ""}"><div class="tm">${it.t}${it.nx ? "<small>next day</small>" : ""}</div><span class="nb">${j + 1}</span>
     <div class="bx"><h4>${it.h}${it.b ? `<span class="book">BOOK</span>` : ""}</h4><p>${it.x}</p>
     <div class="meta"><span class="pill">📍 ${esc(pl.n || "")}</span><span class="pill">${dist}</span>${it.c ? `<span class="pill cost">💸 ${fmt(it.c[0])}–${fmt(it.c[1])} for 3 · ${esc(it.cs)}</span>` : ""}</div>
     ${alt}<div class="acts">${pl.lat && pl.km ? `<button class="drv" data-drive="${pl.lat},${pl.lon}" data-title="${esc(pl.n)}">🚗 Drive</button>` : ""}<button class="g" data-map="${enc(ppq(pl.n || T.STAY))}" data-title="${esc(pl.n || "Stay")}" data-target="day">🗺️ Show on map</button><a href="${gmSearch(ppq(pl.n || T.STAY))}" target="_blank" rel="noopener">Google Maps ↗</a></div></div></li>`;
  }).join("");
  if (fd) setRoute(fd);
  let h = "";
  if (fd) for (const [slot, keys] of Object.entries(fd.meals)) {
    const ok = keys.filter(k => passes(T.F[k], false));
    h += `<div class="mealslot"><h3>${slot}</h3><p class="sub">${ok.length} options near ${esc(fd.anchor)}: budget, North Indian and treat picks. Tap “Show on map” to load one on the map above.</p>
     ${ok.length ? `<div class="grid3">${ok.map(k => fcard(k, "day")).join("")}</div>` : `<div class="card">Nothing matches your filters. Clear them in Food finder.</div>`}</div>`;
  }
  $("#daymeals").innerHTML = h ? `<div class="filters" id="dayfilters"></div>` + h : "";
  if (h) filterBar("#dayfilters");
}

/* ---------- finder ---------- */
function filterBar(sel) {
  const el = $(sel); if (!el) return;
  const opts = [["pure", "🟢 100% veg", fPure], ["ni", "🫓 North Indian", fNI], ["bar", "🍺 Serves alcohol", fBar]];
  el.innerHTML = opts.map(o => `<button data-f="${o[0]}" class="${o[2] ? "on" : ""}">${o[1]}</button>`).join("")
    + [600, 1000, 1500, 2500, 1e9].map(v => `<button data-m="${v}" class="${fMax === v ? "on" : ""}">${v === 1e9 ? "Any price" : "≤ " + fmt(v) + " for two"}</button>`).join("");
  el.querySelectorAll("button").forEach(b => b.onclick = () => {
    if (b.dataset.f === "pure") fPure = !fPure; else if (b.dataset.f === "ni") fNI = !fNI; else if (b.dataset.f === "bar") fBar = !fBar; else fMax = +b.dataset.m;
    renderFinder(); renderDay();
  });
}
function renderFinder() {
  fQ = ($("#fq").value || "").toLowerCase().trim();
  const ks = Object.keys(T.F).filter(k => passes(T.F[k], true)).sort((a, b) => km(T.F[a].lat, T.F[a].lon) - km(T.F[b].lat, T.F[b].lon));
  $("#fcount").textContent = `${ks.length} of ${Object.keys(T.F).length} places · nearest to your stay first`;
  $("#flist").innerHTML = ks.map(k => fcard(k, "modal")).join("") || `<div class="card">No matches. Try another word or clear filters.</div>`;
  filterBar("#ffilters");
}
$("#fq").addEventListener("input", renderFinder);

/* ---------- leaflet overview ---------- */
let lmap = null, layer = null, mfilter = "all";
function pinIcon(color, label) { return L.divIcon({ className: "", html: `<div class="lpin" style="background:${color};width:${label ? 26 : 18}px;height:${label ? 26 : 18}px">${label || ""}</div>`, iconSize: [label ? 26 : 18, label ? 26 : 18], iconAnchor: [label ? 13 : 9, label ? 13 : 9] }); }
function renderMapFilters() {
  const opts = [["all", "Everything"], ["food", "🍽️ Food"], ["plan", "📍 Itinerary stops"]].concat(T.D.map(d => ["d" + d.d, d.lab]));
  $("#mapfilters").innerHTML = opts.map(o => `<button data-v="${o[0]}" class="${mfilter === o[0] ? "on" : ""}">${o[1]}</button>`).join("");
  document.querySelectorAll("#mapfilters button").forEach(b => b.onclick = () => { mfilter = b.dataset.v; renderMapFilters(); drawLeaf(); });
}
function drawLeaf() {
  if (!window.L) { $("#leaf").innerHTML = `<div class="card" style="margin:16px">Map couldn't load. Check your connection.</div>`; return; }
  if (!lmap) {
    lmap = L.map("leaf", { scrollWheelZoom: false }).setView([15.62, 73.76], 11);
    const street = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' });
    const sat = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", { maxZoom: 19, attribution: 'Imagery &copy; Esri' });
    const topo = L.tileLayer("https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png", { maxZoom: 17, attribution: '&copy; OpenStreetMap, SRTM | &copy; OpenTopoMap' });
    street.addTo(lmap);
    L.control.layers({ "🗺️ Street": street, "🛰️ Satellite": sat, "⛰️ Terrain": topo }, null, { position: "topright" }).addTo(lmap);
    let tileErr = 0; street.on("tileerror", () => { if (++tileErr === 6 && !lmap.hasLayer(sat)) { lmap.removeLayer(street); sat.addTo(lmap); } });
    lmap.on("click", () => lmap.scrollWheelZoom.enable());
  }
  if (layer) layer.remove(); layer = L.layerGroup().addTo(lmap);
  const pts = [];
  const add = (lat, lon, color, label, html) => { L.marker([lat, lon], { icon: pinIcon(color, label) }).bindPopup(html).addTo(layer); pts.push([lat, lon]); };
  add(STAY_LL[0], STAY_LL[1], "#c2185b", "🏠", `<b>Our Airbnb</b><br>Siolim–Shivoli<br><a href="${gmSearch(T.STAY)}" target="_blank">Google Maps ↗</a>`);
  let dayKey = mfilter.startsWith("d") ? mfilter.slice(1) : null;
  const showFood = mfilter === "all" || mfilter === "food" || dayKey;
  const showPlan = mfilter === "all" || mfilter === "plan" || dayKey;
  if (showPlan) {
    const seen = new Set();
    T.D.forEach(d => { if (dayKey && d.d !== dayKey) return; d.items.forEach((it, j) => { const pl = T.PP[it.p]; if (!pl || !pl.km || pl.hidden) return; const k = it.p + (dayKey ? j : ""); if (seen.has(k)) return; seen.add(k);
      const col = it.k === "party" ? "#c2185b" : it.k === "late" ? "#6a3fb5" : "#0b6e78";
      add(pl.lat, pl.lon, col, dayKey ? String(j + 1) : "", `<b>${esc(pl.n)}</b><br>${d.lab} ${it.t} · ${it.h}<br>🚗 ~${pl.km} km from stay<br><a href="${gmSearch(ppq(pl.n))}" target="_blank">Open in Google Maps ↗</a>`); }); });
  }
  if (showFood) {
    let keys = Object.keys(T.F);
    if (dayKey && T.FD[dayKey]) keys = [...new Set(Object.values(T.FD[dayKey].meals).flat())];
    keys.forEach(k => { const p = T.F[k]; add(p.lat, p.lon, p.veg === "pure" ? "#2e7d32" : "#f08a24", "", `<b>${esc(p.name)}</b><br>${esc(p.area)} · ${p.for_two ? fmt(p.for_two) + " for two" : ""}<br>${p.veg === "pure" ? "🟢 100% veg" : "🥗 veg options"}${p.north_indian ? " · 🫓 North Indian" : ""}<br><a href="${gmSearch(fq(p))}" target="_blank">Photos, menu &amp; directions ↗</a>`); });
  }
  if (pts.length) lmap.fitBounds(pts, { padding: [30, 30], maxZoom: 14 });
}

/* ---------- nightlife ---------- */
function renderNight() {
  $("#confirmed").innerHTML = T.CLUBS.filter(c => c.status.startsWith("✅")).map(c => `<div class="conf"><div class="st">${c.status}</div><b>${esc(c.name)}</b><p>${esc(c.date)} · ${esc(c.where)}</p><p>${esc(c.note)}</p><div class="acts"><a class="g" href="${gmSearch(c.name + " " + c.where + " Goa")}" target="_blank" rel="noopener">Google Maps ↗</a></div></div>`).join("");
  $("#clubs").innerHTML = T.CLUBS.filter(c => !c.status.startsWith("✅")).map(c => {
    const col = c.status.startsWith("❌") ? "#b00020" : c.status.startsWith("⚠") || c.status.startsWith("❔") ? "#b35b00" : "#0b6e78";
    return `<div class="club" style="${c.status.startsWith("❌") ? "opacity:.75" : ""}"><div class="st" style="color:${col}">${c.status}</div><h4>${esc(c.name)}</h4><p>🗓️ ${esc(c.date)} · 📍 ${esc(c.where)}</p><p>${esc(c.note)}</p>${c.status.startsWith("❌") ? "" : `<div class="acts"><a href="${gmSearch(c.name + " " + c.where + " Goa")}" target="_blank" rel="noopener">Google Maps ↗</a><a href="${gsearch(c.name + " Goa instagram")}" target="_blank" rel="noopener">Instagram</a></div>`}</div>`;
  }).join("");
  const rows = T.BOOK.map(r => `<tr><td class="when">${esc(r[0])}</td><td><b>${esc(r[1])}</b></td><td>${esc(r[2])}</td><td>${esc(r[3])}</td></tr>`);
  T.BOOK_BY.filter(b => /Leopard|Soro|Inaara/.test(b[1])).forEach(b => rows.push(`<tr><td class="when">${esc(b[0])}</td><td><b>${esc(b[1])}</b></td><td>${esc(b[2])}</td><td>—</td></tr>`));
  $("#booktbl").innerHTML = rows.join("");
}

/* ---------- master ---------- */
let mcat = "All", monly = false;
function renderMaster() {
  const cats = ["All", "Club", "Bar", "Restaurant", "Café", "Casino"];
  $("#mfilters").innerHTML = cats.map(c => `<button data-c="${c}" class="${mcat === c ? "on" : ""}">${c}</button>`).join("") + `<button data-c="__plan" class="${monly ? "on" : ""}">Only in our itinerary</button>`;
  document.querySelectorAll("#mfilters button").forEach(b => b.onclick = () => { if (b.dataset.c === "__plan") monly = !monly; else mcat = b.dataset.c; renderMaster(); });
  const stars = { 3: "★★★ Must", 2: "★★ Strong pick", 1: "★ Backup", 0: "✕ Skip" };
  $("#mlist").innerHTML = T.Z.map(([zone, arr]) => {
    const rows = arr.filter(r => (mcat === "All" || r[2] === mcat) && (!monly || /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d+$/.test(r[11]))).sort((a, b) => b[3] - a[3]);
    if (!rows.length) return "";
    return `<div class="zone"><h3>${esc(zone)}</h3><div class="grid3">${rows.map(r => `<div class="mc ${r[3] === 0 ? "skip" : ""}"><div><span class="stars">${stars[r[3]]}</span> · <span class="sm">${esc(r[2])}${r[11] && r[11] !== "✕" ? " · " + esc(r[11]) : ""}</span></div>
     <h4>${esc(r[0])}</h4><div class="sm">📍 ${esc(r[1])}${r[4] && r[4] !== "—" ? " · 🥗 " + esc(r[4]) : ""}</div><p>${esc(r[10])}</p>
     <div class="sm"><b>Normal:</b> ${esc(r[5])}${r[6] && r[6] !== "—" ? `<br><b>Peak for 3:</b> ${esc(r[6])}` : ""}</div>
     <div class="sm">📅 ${[r[7], r[8], r[9]].filter(x => x && x !== "—").map(esc).join(" · ")}</div>
     ${r[3] === 0 ? "" : `<div class="acts"><a href="${gmSearch(r[0].split("/")[0].trim() + ", " + r[1] + ", Goa")}" target="_blank" rel="noopener">Google Maps ↗</a></div>`}</div>`).join("")}</div></div>`;
  }).join("");
}

/* ---------- status, budget, sheet, videos, tips ---------- */
function renderStatus() { $("#statustbl").innerHTML = T.STATUS.map(r => `<tr><td><b>${esc(r[0])}</b></td><td style="white-space:nowrap">${esc(r[1])}</td><td>${esc(r[2])}</td></tr>`).join(""); }
function renderBudget() {
  let L0 = 0, H0 = 0; const days = T.D.map(d => { let lo = 0, hi = 0; d.items.forEach(it => { if (it.c) { lo += it.c[0]; hi += it.c[1]; } }); L0 += lo; H0 += hi; return [d.lab, lo, hi]; });
  const mx = Math.max(...days.map(x => x[2]));
  $("#bbars").innerHTML = days.map(([l, lo, hi]) => `<div class="bar"><div class="lb"><span>${l}</span><span>${fmt(lo)}–${fmt(hi)}</span></div><div class="tr"><div class="hi" style="width:${hi / mx * 100}%"></div><div class="lo" style="width:${lo / mx * 100}%"></div></div></div>`).join("");
  $("#bstats").innerHTML = `<div class="stat"><b>${fmt(L0)}–${fmt(H0)}</b><span>This plan, 24–29 Dec, for 3</span></div><div class="stat"><b>${fmt(Math.round(L0 / 300) * 100)}–${fmt(Math.round(H0 / 300) * 100)}</b><span>Per person (excl. stay, car, flights)</span></div><div class="stat"><b>₹48,855</b><span>Sheet total per person (9 days, excl. flights)</span></div><div class="stat"><b>₹3,500/day</b><span>Sheet food budget for the group</span></div>`;
  let rows = "", L = 0, H = 0;
  T.D.forEach(d => { const fd = T.FD[d.d]; if (!fd) return; let lo = 0, hi = 0; Object.values(fd.meals).forEach(ks => { const es = ks.map(k => est3(T.F[k])).filter(Boolean); if (es.length) { lo += Math.min(...es.map(e => e[0])); hi += Math.max(...es.map(e => e[1])); } }); L += lo; H += hi; rows += `<tr><td><b>${d.lab}</b></td><td>${fmt(lo)}</td><td>${fmt(hi)}</td></tr>`; });
  $("#foodbud").innerHTML = `<thead><tr><th>Day</th><th>Cheapest pick each meal</th><th>Priciest pick each meal</th></tr></thead><tbody>${rows}<tr class="tot"><td>6 days</td><td>${fmt(L)}</td><td>${fmt(H)}</td></tr><tr><td colspan="3">Sheet budget for these 6 days: <b>${fmt(21000)}</b>. Mix in Navtara, Paaji Anna, Udupi and Cafe Inaara to stay close; Hosa, Thalassa and Pincode are the treats.</td></tr></tbody>`;
}
function renderSheet() {
  $("#sheetedit").href = T.SHEET_URL;
  const load = () => { $("#sheetframe").src = `https://docs.google.com/spreadsheets/d/${T.SHEET_ID}/htmlview?widget=true&headers=false&t=` + Date.now(); };
  $("#sheetreload").onclick = load;   // sheet-live.js shows the live data; the raw Google view loads on demand
}
function renderVideos() { $("#yt").innerHTML = T.YT.map(id => `<div class="vid"><iframe src="https://www.youtube-nocookie.com/embed/${id}" title="YouTube video" loading="lazy" allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowfullscreen></iframe></div>`).join(""); }
function renderTips() {
  const extra = [
    "🚗 <b>Your base is a cheat code.</b> Siolim sits between the quiet Pernem beaches (Morjim, Ashwem, Mandrem) and the Vagator club belt. Skip Calangute/Baga: 60–75 min each way in this week.",
    "🍺 <b>Beer at the beach:</b> buy from a licensed shack and drink on its loungers. Drinking on open sand can get you a ₹2,000/person fine, and glass bottles are banned.",
    "🌅 <b>Sunset ~18:10.</b> Be seated by 17:15 at KiKi (25, walk-in ₹2,000 pp) and Thalassa (28); reach Eva by 16:45 (26), Arambol by 17:30 (27).",
    "🎟️ <b>Party nights:</b> Soro (Sat 26) and Thalassa (Mon 28) are both ~5 min from home. Call Soro on 18 Dec about cover and a table for 3 guys.",
    "🚖 <b>No cab?</b> Every night has a Siolim fallback ~1 km from home: Navtara for a pure-veg dinner, Boilermaker for drinks.",
    "📱 <b>22–23 Dec:</b> WhatsApp every booking to reconfirm. Peak-week no-show tables go fast."];
  $("#tiplist").innerHTML = T.TIPS.map(t => `<div class="tip">💡 ${esc(t)}</div>`).join("") + extra.map(t => `<div class="tip">${t}</div>`).join("");
}

/* ---------- nav highlight ---------- */
const links = [...document.querySelectorAll(".navin a")];
const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) links.forEach(a => a.classList.toggle("on", a.getAttribute("href") === "#" + ({status:"master",tips:"master"}[e.target.id] || e.target.id))); }), { rootMargin: "-45% 0px -50% 0px" });
document.querySelectorAll("main .sec").forEach(s => io.observe(s));

/* ---------- boot ---------- */
function renderGlance() {
  const el = $("#glance"); if (!el) return;
  el.innerHTML = T.D.map((d, i) => { const [c, l] = dayType(d);
    return `<button class="gl ${c}" data-i="${i}"><span class="gld">${d.lab}</span><b>${d.title || l}</b><small>${l}${d.sunset ? " · 🌅 " + d.sunset : ""}</small></button>`; }).join("");
  el.querySelectorAll(".gl").forEach(b => b.onclick = () => { cur = +b.dataset.i; try { localStorage.setItem("goa-day", cur); } catch (e) {} renderDay(); document.getElementById("plan").scrollIntoView(); });
}
let sayF = "all";
function renderSay() {
  const el = $("#saylist"); if (!el || !T.SAY) return;
  const tabs = [["all", "All"], ["+", "👍 Loved"], ["-", "👎 Warnings"], ["i", "💡 Tips"]];
  $("#sayf").innerHTML = tabs.map(t => `<button data-v="${t[0]}" class="${sayF === t[0] ? "on" : ""}">${t[1]}</button>`).join("");
  $("#sayf").querySelectorAll("button").forEach(b => b.onclick = () => { sayF = b.dataset.v; renderSay(); });
  el.innerHTML = T.SAY.filter(s => sayF === "all" || s.tone === sayF).map(s => `<figure class="say t${s.tone === "+" ? "p" : s.tone === "-" ? "n" : "i"}"><blockquote>“${s.q}”</blockquote><figcaption><b>${s.place}</b><a href="${s.url}" target="_blank" rel="noopener">${s.src} ↗</a></figcaption></figure>`).join("");
  const rq = ["vegetarian North Goa", "Siolim cafe", "Assagao cafe", "Vagator club December", "Thalassa Siolim", "Morjim Ashwem beach", "Goa New Year crowd", "Goa beer beach fine"];
  $("#reddit").innerHTML = rq.map(q => `<a class="qlink" target="_blank" rel="noopener" href="https://www.reddit.com/r/Goa/search/?q=${encodeURIComponent(q)}&sort=new">r/Goa · ${q} ↗</a>`).join("");
}
function renderVSearch() {
  const el = $("#ytq"); if (!el || !T.YTQ) return;
  el.innerHTML = T.YTQ.map(([l, q]) => `<a class="qlink yt" target="_blank" rel="noopener" href="https://www.youtube.com/results?search_query=${encodeURIComponent(q)}&sp=CAI%253D">▶ ${l}</a>`).join("");
}
window.GoaOpenDay = i => { if (!T.D[i]) return; cur = i; try { localStorage.setItem("goa-day", cur); } catch (e) {} renderDay(); document.getElementById("plan").scrollIntoView(); };
renderGlance(); renderSay(); renderVSearch();
renderDay(); renderFinder(); renderMapFilters(); renderNight(); renderMaster(); renderStatus(); renderBudget(); renderSheet(); renderVideos(); renderTips();
const mo = new IntersectionObserver(es => { if (es[0].isIntersecting) { drawLeaf(); mo.disconnect(); } }); mo.observe($("#leaf"));
})();
