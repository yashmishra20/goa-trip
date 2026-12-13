/* Goa '26 — Trip toolkit
   • Next up: what's happening now / next (IST), with one-tap Drive.
   • Weather: live Open-Meteo forecast for each trip day once it's in range (≈16 days out),
     sea temperature + waves, and exact sunset times calculated on the device.
   • Packing list and expense splitter: saved on this phone (localStorage), shareable on WhatsApp.
   No keys, no accounts, no cost. */
(function () {
  "use strict";
  const T = window.TRIP; if (!T) return;
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = n => "₹" + Math.round(n).toLocaleString("en-IN");
  const LAT = 15.605, LON = 73.75;                       // North Goa coast (Siolim–Vagator)
  const store = {
    get(k, d) { try { const v = localStorage.getItem("goa26-" + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem("goa26-" + k, JSON.stringify(v)); } catch (e) {} }
  };
  const share = text => {
    if (navigator.share) { navigator.share({ text }).catch(() => {}); return; }
    open("https://wa.me/?text=" + encodeURIComponent(text), "_blank", "noopener");
  };

  /* ---------------------------------------------------------- time in Goa (IST) */
  const istNow = () => { const n = new Date(); return new Date(n.getTime() + (330 + n.getTimezoneOffset()) * 6e4); };
  const dateOf = (dd, hhmm, nx) => { const [h, m] = hhmm.split(":").map(Number); const d = new Date(2026, 11, +dd, h, m); if (nx) d.setDate(d.getDate() + 1); return d; };

  /* ---------------------------------------------------------- sunset (NOAA) */
  function sunTimes(y, mo, d) {
    const rad = Math.PI / 180, J = Date.UTC(y, mo, d) / 864e5 + 2440587.5, n = Math.ceil(J - 2451545.0 + 0.0008);
    const Js = n - LON / 360, M = (357.5291 + 0.98560028 * Js) % 360;
    const C = 1.9148 * Math.sin(M * rad) + 0.02 * Math.sin(2 * M * rad) + 0.0003 * Math.sin(3 * M * rad);
    const lam = (M + C + 180 + 102.9372) % 360;
    const Jt = 2451545 + Js + 0.0053 * Math.sin(M * rad) - 0.0069 * Math.sin(2 * lam * rad);
    const dec = Math.asin(Math.sin(lam * rad) * Math.sin(23.4397 * rad));
    const w = Math.acos((Math.sin(-0.833 * rad) - Math.sin(LAT * rad) * Math.sin(dec)) / (Math.cos(LAT * rad) * Math.cos(dec)));
    const toIST = j => { const ms = (j - 2440587.5) * 864e5 + 330 * 6e4; const t = new Date(ms); return String(t.getUTCHours()).padStart(2, "0") + ":" + String(t.getUTCMinutes()).padStart(2, "0"); };
    return { rise: toIST(Jt - w / (2 * Math.PI)), set: toIST(Jt + w / (2 * Math.PI)) };
  }
  window.GoaSun = sunTimes;

  /* ---------------------------------------------------------- section shell */
  const sec = document.createElement("section");
  sec.id = "tools"; sec.className = "sec"; sec.setAttribute("data-scene", "lagoon");
  sec.innerHTML = `<div class="wrap">
    <div class="sechead"><h2>Trip toolkit</h2><p>The handy stuff: what's next, the weather, what to pack and who owes whom. Everything saves on your phone.</p></div>
    <div class="tk-next" id="tknext"></div>
    <div class="tk-grid">
      <div class="card tk-wx"><div class="tk-h"><h3>☀️ Weather &amp; sunsets</h3><span class="tk-src" id="wxsrc"></span></div><div class="wxrow" id="wxrow"></div><div class="tk-sea" id="wxsea"></div></div>
      <div class="card tk-pack"><div class="tk-h"><h3>🎒 Packing list</h3><span class="tk-src" id="packn"></span></div><div class="pbar"><i id="pbar"></i></div><div id="packlist"></div>
        <form class="tk-add" id="packadd"><input id="packin" placeholder="Add an item…" aria-label="Add a packing item"><button>Add</button></form></div>
    </div>
    <div class="card tk-split"><div class="tk-h"><h3>💸 Split expenses</h3><span class="tk-src">Saved on this phone</span></div>
      <div class="sp-names" id="spnames"></div>
      <form class="sp-form" id="spform">
        <input id="spwhat" placeholder="What? (e.g. Thalassa dinner)" aria-label="What was it for">
        <input id="spamt" type="number" inputmode="numeric" min="1" placeholder="₹ amount" aria-label="Amount">
        <select id="spwho" aria-label="Who paid"></select>
        <button>Add</button>
      </form>
      <div class="sp-out"><div id="splist"></div><div id="spsettle"></div></div>
    </div>
  </div>`;
  const anchor = document.getElementById("plan");
  const il = anchor && anchor.previousElementSibling;           // keep the "Day by day" interlude before the planner
  (il && il.classList.contains("interlude") ? il : anchor).before(sec);
  // nav links
  const navStart = document.querySelector('.navin a[href="#start"]');
  if (navStart) { const a = document.createElement("a"); a.href = "#tools"; a.textContent = "Toolkit"; navStart.after(a); }

  /* ---------------------------------------------------------- next up */
  function allStops() {
    const out = [];
    T.D.forEach((d, di) => d.items.forEach(it => out.push({ di, d, it, at: dateOf(d.d, it.t, it.nx) })));
    return out;
  }
  const STOPS = allStops();
  function renderNext() {
    const now = istNow(), el = $("#tknext");
    const first = STOPS[0], lastEnd = new Date(2026, 11, 29, 18, 0);
    let html;
    const card = (s, label, cls) => { const p = T.PP[s.it.p] || {}; const drive = p.lat && p.km ? `<button class="drv" data-drive="${p.lat},${p.lon}" data-title="${esc(p.n)}">🚗 Drive</button>` : "";
      return `<div class="nx ${cls || ""}"><span class="nx-k">${label}</span><b>${esc(s.it.h)}</b><small>${esc(s.d.lab)} · ${esc(s.it.t)}${p.n ? " · " + esc(p.n) : ""}</small><div class="nx-a">${drive}<button class="g" data-openday="${s.di}">Open ${esc(s.d.lab)}</button></div></div>`; };
    if (now < first.at) {
      const days = Math.ceil((first.at - now) / 864e5);
      html = `<div class="nx-intro"><span class="nx-big">${days}</span><span>day${days === 1 ? "" : "s"} to go</span></div>` + card(first, "First up") + card(STOPS.find(s => s.it.k === "party") || STOPS.find(s => s.d.type === "party"), "First club night", "party");
    } else if (now > lastEnd) {
      html = `<div class="nx-intro"><span class="nx-big">🌴</span><span>North Goa chapter done. South Goa and Leopard Valley next!</span></div>`;
    } else {
      let i = STOPS.findIndex(s => s.at > now); if (i < 0) i = STOPS.length - 1;
      const curS = STOPS[Math.max(0, i - 1)], nextS = STOPS[i], mins = Math.round((nextS.at - now) / 6e4);
      html = `<div class="nx-intro"><span class="nx-big">${mins < 60 ? mins + "m" : Math.floor(mins / 60) + "h " + (mins % 60) + "m"}</span><span>until the next stop</span></div>` + card(curS, "Now", "now") + card(nextS, "Next");
    }
    el.innerHTML = html;
  }
  document.addEventListener("click", e => { const b = e.target.closest("[data-openday]"); if (b && window.GoaOpenDay) window.GoaOpenDay(+b.dataset.openday); });
  renderNext(); setInterval(renderNext, 60000);

  /* ---------------------------------------------------------- weather */
  const WMO = c => c === 0 ? ["☀️", "Clear"] : c <= 2 ? ["🌤️", "Mostly sunny"] : c === 3 ? ["☁️", "Cloudy"] : c <= 48 ? ["🌫️", "Hazy"] : c <= 67 ? ["🌧️", "Rain"] : c <= 82 ? ["🌦️", "Showers"] : ["⛈️", "Storms"];
  const TYPICAL = { hi: 33, lo: 21, rain: 0 };              // late-December North Goa normals (dry season)
  function renderWx(fc) {
    const days = T.D.map(d => {
      const ds = `2026-12-${d.d}`, i = fc ? fc.daily.time.indexOf(ds) : -1, s = sunTimes(2026, 11, +d.d);
      if (i >= 0) { const [ic, txt] = WMO(fc.daily.weather_code[i]);
        return `<div class="wx is-live"><span class="wd">${d.lab}</span><span class="wi">${ic}</span><b>${Math.round(fc.daily.temperature_2m_max[i])}°<small>/${Math.round(fc.daily.temperature_2m_min[i])}°</small></b><span class="wt">${txt} · 💧${fc.daily.precipitation_probability_max[i] ?? 0}%</span><span class="ws">🌅 ${s.set}</span></div>`; }
      return `<div class="wx"><span class="wd">${d.lab}</span><span class="wi">☀️</span><b>${TYPICAL.hi}°<small>/${TYPICAL.lo}°</small></b><span class="wt">Typically dry</span><span class="ws">🌅 ${s.set}</span></div>`;
    });
    $("#wxrow").innerHTML = days.join("");
    const live = fc && T.D.some(d => fc.daily.time.includes(`2026-12-${d.d}`));
    $("#wxsrc").textContent = live ? "Live forecast · Open-Meteo" : "Typical for late Dec · live forecast from ~8 Dec";
  }
  renderWx(null);
  const wxCache = store.get("wx", null);
  if (wxCache && Date.now() - wxCache.t < 3 * 36e5) renderWx(wxCache.d);
  fetch(`https://api.open-meteo.com/v1/forecast?latitude=${LAT}&longitude=${LON}&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=Asia%2FKolkata&forecast_days=16`)
    .then(r => r.ok ? r.json() : null).then(d => { if (d && d.daily) { renderWx(d); store.set("wx", { t: Date.now(), d }); } }).catch(() => {});
  fetch(`https://marine-api.open-meteo.com/v1/marine?latitude=15.62&longitude=73.71&current=sea_surface_temperature,wave_height&timezone=Asia%2FKolkata`)
    .then(r => r.ok ? r.json() : null).then(d => {
      if (!d || !d.current) return; const c = d.current;
      $("#wxsea").innerHTML = `🌊 Sea right now off Morjim: <b>${c.sea_surface_temperature != null ? Math.round(c.sea_surface_temperature) + "°C" : "–"}</b> water · <b>${c.wave_height != null ? c.wave_height.toFixed(1) + " m" : "–"}</b> waves ${c.wave_height != null && c.wave_height < 1 ? "(calm, good for a swim)" : "(check the flags)"}`;
    }).catch(() => {});

  /* ---------------------------------------------------------- packing */
  const PACK = [
    ["Documents", ["Aadhaar / ID (needed for the casino and check-in)", "Driving licence (for the i20)", "Flight tickets + boarding passes", "Thalassa + Leopard Valley booking screenshots", "Cash ₹5–6k each (shacks, tips, cabs)"]],
    ["Clothes", ["Swim shorts", "2 club outfits (closed shoes for clubs)", "Collared shirt + trousers (casino dress code)", "Linen shirts / tees", "Flip-flops", "Light jacket (bike rides at night)"]],
    ["Beach & health", ["Sunscreen SPF 50", "Sunglasses + cap", "Mosquito repellent", "Hangover kit: ORS, Eno, Dolo", "Quick-dry towel"]],
    ["Tech", ["Power bank", "Phone charger + car charger", "Bluetooth speaker (Airbnb nights)", "Waterproof phone pouch"]]
  ];
  let packDone = store.get("pack", {}), packExtra = store.get("packx", []);
  function renderPack() {
    const groups = PACK.map(([g, items]) => [g, items]).concat(packExtra.length ? [["Added by you", packExtra]] : []);
    let total = 0, done = 0;
    $("#packlist").innerHTML = groups.map(([g, items]) => `<div class="pk-g"><b>${esc(g)}</b>${items.map(it => { total++; if (packDone[it]) done++;
      return `<label class="pk ${packDone[it] ? "on" : ""}"><input type="checkbox" data-pk="${esc(it)}" ${packDone[it] ? "checked" : ""}><span>${esc(it)}</span>${g === "Added by you" ? `<button type="button" class="pk-x" data-pkx="${esc(it)}" aria-label="Remove">✕</button>` : ""}</label>`; }).join("")}</div>`).join("");
    $("#packn").textContent = `${done}/${total} packed`;
    $("#pbar").style.width = (total ? done / total * 100 : 0) + "%";
  }
  $("#packlist").addEventListener("change", e => { const k = e.target.dataset.pk; if (k == null) return; packDone[k] = e.target.checked; store.set("pack", packDone); renderPack(); if (e.target.checked && Object.values(packDone).filter(Boolean).length === PACK.reduce((a, g) => a + g[1].length, 0) + packExtra.length && window.GoaConfetti3D) window.GoaConfetti3D(innerWidth / 2, innerHeight / 2); });
  $("#packlist").addEventListener("click", e => { const k = e.target.dataset && e.target.dataset.pkx; if (!k) return; packExtra = packExtra.filter(x => x !== k); delete packDone[k]; store.set("packx", packExtra); store.set("pack", packDone); renderPack(); });
  $("#packadd").addEventListener("submit", e => { e.preventDefault(); const v = $("#packin").value.trim(); if (v && !packExtra.includes(v)) { packExtra.push(v); store.set("packx", packExtra); } $("#packin").value = ""; renderPack(); });
  renderPack();

  /* ---------------------------------------------------------- expense splitter */
  let names = store.get("names", ["Me", "Friend 2", "Friend 3"]), exp = store.get("exp", []);
  function renderNames() {
    $("#spnames").innerHTML = `<span>Group:</span>` + names.map((n, i) => `<input value="${esc(n)}" data-ni="${i}" aria-label="Name ${i + 1}" maxlength="14">`).join("");
    $("#spwho").innerHTML = names.map((n, i) => `<option value="${i}">${esc(n)} paid</option>`).join("");
  }
  $("#spnames").addEventListener("change", e => { const i = e.target.dataset.ni; if (i == null) return; names[+i] = e.target.value.trim() || "Person " + (+i + 1); store.set("names", names); renderNames(); renderSplit(); });
  function settle() {
    const bal = names.map(() => 0), tot = exp.reduce((a, x) => a + x.a, 0);
    exp.forEach(x => { bal[x.w] += x.a; names.forEach((_, i) => bal[i] -= x.a / names.length); });
    const cr = bal.map((b, i) => [i, b]).filter(x => x[1] > 0.5).sort((a, b) => b[1] - a[1]), db = bal.map((b, i) => [i, -b]).filter(x => x[1] > 0.5).sort((a, b) => b[1] - a[1]);
    const moves = []; let a = 0, b = 0;
    while (a < cr.length && b < db.length) { const m = Math.min(cr[a][1], db[b][1]); moves.push([db[b][0], cr[a][0], m]); cr[a][1] -= m; db[b][1] -= m; if (cr[a][1] < 0.5) a++; if (db[b][1] < 0.5) b++; }
    return { tot, moves };
  }
  function renderSplit() {
    $("#splist").innerHTML = exp.length ? `<ul class="sp-l">${exp.map((x, i) => `<li><span>${esc(x.d)}</span><b>${fmt(x.a)}</b><small>${esc(names[x.w])}</small><button type="button" data-spx="${i}" aria-label="Delete">✕</button></li>`).join("")}</ul>` : `<p class="mut sp-empty">No expenses yet. Add the first one above: dinner, cab, club entry…</p>`;
    const { tot, moves } = settle();
    $("#spsettle").innerHTML = exp.length ? `<div class="sp-tot"><b>${fmt(tot)}</b><span>total · ${fmt(tot / names.length)} each</span></div>` +
      (moves.length ? `<ul class="sp-m">${moves.map(([f, t, m]) => `<li><b>${esc(names[f])}</b> pays <b>${esc(names[t])}</b> <em>${fmt(m)}</em></li>`).join("")}</ul>` : `<p class="mut">All square 🤝</p>`) +
      `<div class="sp-acts"><button type="button" class="btn primary sm" id="spshare">Send to WhatsApp</button><button type="button" class="btn ghost sm" id="spclear">Clear all</button></div>` : "";
    const sh = $("#spshare"); if (sh) sh.onclick = () => share(`Goa '26 expenses: ${fmt(tot)} total (${fmt(tot / names.length)} each)\n` + exp.map(x => `• ${x.d}: ${fmt(x.a)} (${names[x.w]})`).join("\n") + "\n\nSettle up:\n" + (moves.map(([f, t, m]) => `${names[f]} → ${names[t]}: ${fmt(m)}`).join("\n") || "All square") + "\n\n" + location.href.split("#")[0]);
    const cl = $("#spclear"); if (cl) cl.onclick = () => { if (confirm("Delete all expenses on this phone?")) { exp = []; store.set("exp", exp); renderSplit(); } };
  }
  $("#splist").addEventListener("click", e => { const i = e.target.dataset && e.target.dataset.spx; if (i == null) return; exp.splice(+i, 1); store.set("exp", exp); renderSplit(); });
  $("#spform").addEventListener("submit", e => {
    e.preventDefault(); const a = +$("#spamt").value; if (!(a > 0)) { $("#spamt").focus(); return; }
    exp.push({ d: $("#spwhat").value.trim() || "Expense", a, w: +$("#spwho").value, t: Date.now() }); store.set("exp", exp);
    $("#spwhat").value = ""; $("#spamt").value = ""; renderSplit();
    if (window.GoaCoins3D) window.GoaCoins3D(10);
  });
  renderNames(); renderSplit();
})();
