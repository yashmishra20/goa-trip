/* Goa '26 — real-footage scroll scenes + UI motion.
   A fixed stack of real video clips sits behind the page. The clip, its zoom,
   and its lighting change with the section you are reading. No libraries. */
(function () {
  "use strict";
  const stage = document.getElementById("stage");
  if (!stage) return;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const small = innerWidth < 760;
  const saveData = navigator.connection && navigator.connection.saveData;

  /* Free stock footage (Mixkit licence). g = colour fallback if a clip can't load. */
  const SCENES = {
    dawn:    { id: 1086,  night: 0, tint: "rgba(20,30,70,.30)",  g: "linear-gradient(#27306e,#c66a97 55%,#ffb88c)" },
    lagoon:  { id: 51500, night: 0, tint: "rgba(0,40,70,.24)",   g: "linear-gradient(#0a84ff,#40c8e0 60%,#bff3ea)" },
    road:    { id: 40030, night: 0, tint: "rgba(30,20,0,.30)",   g: "linear-gradient(#e8a04a,#f2c879 60%,#7fb6d9)" },
    palms:   { id: 4645,  night: 0, tint: "rgba(0,35,60,.26)",   g: "linear-gradient(#1b8fe6,#7fd4f2 60%,#f6e3b4)" },
    bowl:    { id: 43925, night: 0, tint: "rgba(30,15,0,.34)",   g: "linear-gradient(#f2b441,#f7d58a 60%,#e86f51)" },
    coffee:  { id: 43941, night: 0, tint: "rgba(30,15,0,.36)",   g: "linear-gradient(#4a2c1a,#a8683a 60%,#f0c98f)" },
    curves:  { id: 41537, night: 0, tint: "rgba(0,35,20,.30)",   g: "linear-gradient(#0f8f6e,#48c9a9 60%,#d9f2c4)" },
    sunset:  { id: 37008, night: 0, tint: "rgba(60,15,30,.30)",  g: "linear-gradient(#5e2a84,#ff375f 55%,#ff9f0a)" },
    club:    { id: 4344,  night: 1, tint: "rgba(10,0,30,.42)",   g: "linear-gradient(#0b0220,#3a0b5c 60%,#b3124f)" },
    jump:    { id: 14105, night: 1, tint: "rgba(10,0,30,.34)",   g: "linear-gradient(#070114,#2b0a66 55%,#ff375f)" },
    bar:     { id: 4043,  night: 1, tint: "rgba(15,5,0,.46)",    g: "linear-gradient(#1a0d05,#5a2f12 60%,#c98a3a)" },
    mixer:   { id: 4173,  night: 1, tint: "rgba(8,0,24,.46)",    g: "linear-gradient(#05010f,#221052 60%,#7a1fa2)" },
    campfire:{ id: 23495, night: 1, tint: "rgba(15,5,0,.44)",    g: "linear-gradient(#0a0502,#5a1f08 60%,#ff7a00)" },
    dj:      { id: 4187,  night: 1, tint: "rgba(8,0,24,.46)",    g: "linear-gradient(#030012,#0e2a66 60%,#5e5ce6)" },
    fire:    { id: 4157,  night: 1, tint: "rgba(5,0,20,.36)",    g: "linear-gradient(#020008,#1a0633 60%,#c2410c)" },
    crowd:   { id: 48506, night: 1, tint: "rgba(8,0,24,.46)",    g: "linear-gradient(#05010f,#221052 60%,#7a1fa2)" }
  };
  const url = (id, q) => `https://assets.mixkit.co/videos/${id}/${id}-${q}.mp4`;
  const layers = {};
  for (const k in SCENES) {
    const L = document.createElement("div"); L.className = "layer"; L.style.backgroundImage = SCENES[k].g;
    const v = document.createElement("video");
    v.muted = true; v.loop = true; v.playsInline = true; v.preload = "none"; v.setAttribute("muted", ""); v.setAttribute("playsinline", ""); v.setAttribute("aria-hidden", "true");
    v.addEventListener("playing", () => L.classList.add("ready"));
    const shade = document.createElement("i"); shade.className = "shade"; shade.style.background = `linear-gradient(180deg, ${SCENES[k].tint}, rgba(0,0,0,.12) 45%, ${SCENES[k].tint})`;
    L.append(v, shade); stage.append(L); layers[k] = { L, v, loaded: false };
  }
  function load(k) {
    const o = layers[k]; if (!o || o.loaded || saveData) return; o.loaded = true;
    const qs = small ? ["720", "360"] : ["1080", "720", "360"];
    qs.forEach(q => { const s = document.createElement("source"); s.src = url(SCENES[k].id, q); s.type = "video/mp4"; o.v.append(s); });
    o.v.load();
  }
  const marks = () => [...document.querySelectorAll("[data-scene]")];
  let active = null, order = [];
  function setScene(k, nextK) {
    if (k === active) return;
    active = k;
    for (const n in layers) {
      const on = n === k; layers[n].L.classList.toggle("on", on);
      if (on) { load(n); if (!reduce) { const p = layers[n].v.play(); if (p && p.catch) p.catch(() => {}); } }
      else setTimeout(() => { if (active !== n) layers[n].v.pause(); }, 1600);
    }
    if (nextK) load(nextK);
    document.documentElement.classList.toggle("is-night", !!SCENES[k].night);
  }
  let raf = 0;
  function update() {
    raf = 0;
    const els = order.length ? order : (order = marks());
    const c = innerHeight / 2; let best = null, bd = 1e9, bi = 0;
    els.forEach((el, i) => { const r = el.getBoundingClientRect(); const d = c < r.top ? r.top - c : c > r.bottom ? c - r.bottom : 0; if (d < bd) { bd = d; best = el; bi = i; } });
    if (!best) return;
    const nxt = els[bi + 1];
    setScene(best.dataset.scene, nxt && nxt.dataset.scene);
    // scroll-linked camera + lighting inside the current section
    const r = best.getBoundingClientRect(), p = clamp((c - r.top) / Math.max(1, r.height), 0, 1);
    const o = layers[active];
    if (o && !reduce) {
      o.v.style.transform = `scale(${(1.03 + p * 0.09).toFixed(3)}) translate3d(0, ${(-p * 3).toFixed(2)}%, 0)`;
      o.v.style.filter = `brightness(${(1.04 - p * 0.12).toFixed(3)}) saturate(${(1.1 + p * 0.2).toFixed(3)})`;
    }
  }
  const req = () => { if (!raf) raf = requestAnimationFrame(update); };
  addEventListener("scroll", req, { passive: true }); addEventListener("resize", () => { order = []; req(); });
  document.addEventListener("visibilitychange", () => { const o = layers[active]; if (!o) return; if (document.hidden) o.v.pause(); else if (!reduce) { const p = o.v.play(); if (p && p.catch) p.catch(() => {}); } });
  update(); setTimeout(() => { order = []; update(); }, 1200);


  /* ---- haptics (Android; silently ignored elsewhere) ---- */
  const buzz = p => { try { if (navigator.vibrate) navigator.vibrate(p); } catch (e) {} };
  document.addEventListener("click", e => { if (e.target.closest && e.target.closest("button,.btn,.daytab,.gl,.navin a")) buzz(8); }, { passive: true });

  /* ---- cheers: two beer mugs swing in from the sides over the live page, clink, splash, leave ---- */
  const MUG = `<svg viewBox="0 0 220 280" xmlns="http://www.w3.org/2000/svg"><defs>
    <linearGradient id="beer" x1="0" x2="1"><stop offset="0" stop-color="#f7b500"/><stop offset=".45" stop-color="#ffd24a"/><stop offset="1" stop-color="#d98a00"/></linearGradient>
    <linearGradient id="glass" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity=".55"/><stop offset=".2" stop-color="#fff" stop-opacity=".08"/><stop offset=".8" stop-color="#fff" stop-opacity=".05"/><stop offset="1" stop-color="#fff" stop-opacity=".4"/></linearGradient>
    <radialGradient id="foam" cx=".4" cy=".3"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#f1e6cf"/></radialGradient></defs>
    <path d="M150 95h28a30 30 0 0 1 30 30v55a30 30 0 0 1-30 30h-28v-24h22a10 10 0 0 0 10-10v-47a10 10 0 0 0-10-10h-22z" fill="#fff" fill-opacity=".35" stroke="#fff" stroke-opacity=".8" stroke-width="3"/>
    <rect x="28" y="62" width="128" height="200" rx="18" fill="url(#beer)"/>
    <g fill="#fff" fill-opacity=".55"><circle cx="60" cy="210" r="4"/><circle cx="84" cy="170" r="3"/><circle cx="110" cy="225" r="3.5"/><circle cx="70" cy="130" r="2.5"/><circle cx="126" cy="150" r="3"/><circle cx="98" cy="110" r="2.5"/><circle cx="134" cy="200" r="2.5"/></g>
    <g stroke="#b36f00" stroke-opacity=".35" stroke-width="5" stroke-linecap="round"><path d="M70 96v140"/><path d="M114 96v140"/></g>
    <rect x="28" y="62" width="128" height="200" rx="18" fill="url(#glass)" stroke="#fff" stroke-opacity=".85" stroke-width="3"/>
    <rect x="40" y="84" width="12" height="150" rx="6" fill="#fff" fill-opacity=".6"/>
    <g fill="url(#foam)"><circle cx="48" cy="58" r="26"/><circle cx="84" cy="44" r="32"/><circle cx="124" cy="50" r="28"/><circle cx="150" cy="66" r="18"/><rect x="26" y="56" width="134" height="26" rx="12"/><path d="M36 78q6 46 16 0zM128 78q8 34 16 0z"/></g></svg>`;
  let cheersBusy = false;
  function cheers() {
    if (cheersBusy) return; cheersBusy = true;
    const wrap = document.createElement("div"); wrap.className = "cheers"; wrap.setAttribute("aria-hidden", "true");
    wrap.innerHTML = `<div class="mug ml">${MUG}</div><div class="mug mr">${MUG.replace(/id="(\w+)"/g, 'id="$1b"').replace(/url\(#(\w+)\)/g, "url(#$1b)")}</div><canvas></canvas>`;
    document.body.append(wrap);
    const cv = wrap.querySelector("canvas"), ctx = cv.getContext("2d"); cv.width = innerWidth; cv.height = innerHeight;
    const D = reduce ? 900 : 2100, hit = 0.42, ez = "cubic-bezier(.22,1,.36,1)";
    const kf = side => { const s = side === "l" ? -1 : 1, base = side === "l" ? "-96%" : "-4%";
      return [
        { transform: `translate(calc(${base} + ${s * 70}vw), 35vh) rotate(${s * 40}deg)`, offset: 0, easing: ez },
        { transform: `translate(calc(${base} + ${s * 4}%), -2vh) rotate(${-s * 16}deg)`, offset: hit, easing: "ease-out" },
        { transform: `translate(calc(${base} + ${s * 12}%), -4vh) rotate(${-s * 6}deg)`, offset: hit + 0.1, easing: "ease-in-out" },
        { transform: `translate(calc(${base} + ${s * 10}%), -3vh) rotate(${-s * 9}deg)`, offset: 0.72, easing: "cubic-bezier(.6,0,.8,.3)" },
        { transform: `translate(calc(${base} + ${s * 70}vw), 35vh) rotate(${s * 40}deg)`, offset: 1 }
      ]; };
    const ok = !!wrap.animate;
    if (ok) { wrap.querySelector(".ml").animate(kf("l"), { duration: D, fill: "both" }); wrap.querySelector(".mr").animate(kf("r"), { duration: D, fill: "both" }); }
    // splash
    let ps = [], t0 = performance.now(), last = t0, fired = false;
    function splash() {
      const m = wrap.querySelector(".ml").getBoundingClientRect(), x = innerWidth / 2, y = m.top + m.height * 0.2, sc = Math.max(0.7, m.width / 240);
      for (let i = 0; i < 90; i++) { const a = -Math.PI / 2 + (Math.random() - .5) * 2.3, v = (220 + Math.random() * 520) * sc;
        ps.push({ x: x + (Math.random() - .5) * 30, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: (2 + Math.random() * 7) * sc, c: Math.random() < .6 ? "255,255,255" : "255,196,40", l: 1 }); }
      buzz([25, 40, 60]);
      const ring = document.createElement("i"); ring.className = "clink"; ring.style.left = x + "px"; ring.style.top = y + "px"; wrap.append(ring);
    }
    (function f(now) {
      const dt = Math.min(.05, (now - last) / 1000), k = (now - t0) / D; last = now;
      if (!fired && k >= hit) { fired = true; splash(); }
      ctx.clearRect(0, 0, cv.width, cv.height);
      for (const q of ps) { q.vy += 1300 * dt; q.vx *= .992; q.x += q.vx * dt; q.y += q.vy * dt; q.l -= dt * .75;
        if (q.l > 0) { ctx.fillStyle = `rgba(${q.c},${Math.min(1, q.l * 1.4)})`; ctx.beginPath(); ctx.arc(q.x, q.y, q.r, 0, 6.283); ctx.fill(); } }
      if (k < 1.25) requestAnimationFrame(f); else { wrap.remove(); cheersBusy = false; }
    })(t0);
  }
  window.GoaCheers = cheers;
  const nightSec = document.getElementById("night");
  if (nightSec) {
    let done = false;
    new IntersectionObserver((es, o) => { if (es[0].isIntersecting && !done) { done = true; o.disconnect(); cheers(); } }, { rootMargin: "-30% 0px -50% 0px" }).observe(nightSec);
    const hd = nightSec.querySelector(".sechead");
    if (hd) { const b = document.createElement("button"); b.className = "btn primary cheersbtn"; b.type = "button"; b.textContent = "🍻 Cheers"; b.onclick = cheers; hd.append(b); }
  }
  const vidSec = document.getElementById("videos");
  if (vidSec) new IntersectionObserver((es, o) => { if (es[0].isIntersecting) { o.disconnect(); confettiBurst(innerWidth * .3, innerHeight * .6); setTimeout(() => confettiBurst(innerWidth * .7, innerHeight * .55), 250); } }, { rootMargin: "-30% 0px -50% 0px" }).observe(vidSec);

  /* ---- Drive there: one tap to navigation (shows on CarPlay / Android Auto when the phone is connected) ---- */
  const GM = "https://www.google.com/maps/search/?api=1&query=";
  const STAY = (window.TRIP && window.TRIP.STAY) || "Siolim, Goa";
  function addDrive(root) {
    root.querySelectorAll('.acts a[href^="' + GM + '"]').forEach(a => {
      const acts = a.parentNode; if (acts.querySelector(".drive")) return;
      const b = document.createElement("button"); b.type = "button"; b.className = "drive"; b.textContent = "🚗 Drive there";
      b.dataset.q = decodeURIComponent(a.href.slice(GM.length).replace(/\+/g, " "));
      b.dataset.t = b.dataset.q.split(",")[0].trim();
      acts.insertBefore(b, acts.firstChild);
    });
  }
  addDrive(document);
  new MutationObserver(() => addDrive(document)).observe(document.body, { childList: true, subtree: true });
  const sheet = document.createElement("div"); sheet.className = "dsheet"; sheet.hidden = true;
  sheet.innerHTML = `<div class="dbox" role="dialog" aria-modal="true" aria-label="Drive there"><div class="dgrab"></div>
    <div class="dhd"><div><small>Drive to</small><b class="dname"></b><span class="dfrom"></span></div><button class="x dclose" aria-label="Close">✕</button></div>
    <iframe class="dmap" title="Route" loading="lazy" referrerpolicy="no-referrer-when-downgrade"></iframe>
    <div class="dbtns"><a class="btn dgo" target="_blank" rel="noopener">▶ Start in Google Maps</a><a class="btn dapple" target="_blank" rel="noopener"> Apple Maps</a></div>
    <div class="dbtns2"><button type="button" class="dloc">📍 From where I am now</button><button type="button" class="dshare">📤 Send to the driver</button></div>
    <p class="dnote">Phone connected to <b>Apple CarPlay</b> or <b>Android Auto</b>? Tap Start and the route, distance and arrival time appear on the car screen.</p></div>`;
  document.body.append(sheet);
  const E = encodeURIComponent; let cur = null;
  function paint(from) {
    const origin = from || STAY;
    sheet.querySelector(".dmap").src = "https://maps.google.com/maps?saddr=" + E(origin) + "&daddr=" + E(cur.q) + "&output=embed";
    sheet.querySelector(".dfrom").textContent = from ? "from your live location" : "route shown from our Airbnb";
    sheet.querySelector(".dgo").href = "https://www.google.com/maps/dir/?api=1&travelmode=driving&dir_action=navigate&destination=" + E(cur.q);
    sheet.querySelector(".dapple").href = "https://maps.apple.com/?dirflg=d&daddr=" + E(cur.q);
  }
  function closeSheet() { sheet.hidden = true; sheet.querySelector(".dmap").src = "about:blank"; }
  document.addEventListener("click", e => {
    const b = e.target.closest && e.target.closest(".drive");
    if (b) { cur = { q: b.dataset.q, t: b.dataset.t }; sheet.querySelector(".dname").textContent = cur.t; paint(); sheet.hidden = false; return; }
    if (e.target === sheet || (e.target.closest && e.target.closest(".dclose"))) closeSheet();
  });
  addEventListener("keydown", e => { if (e.key === "Escape" && !sheet.hidden) closeSheet(); });
  sheet.querySelector(".dloc").onclick = function () {
    const btn = this; if (!navigator.geolocation) { btn.textContent = "Location not available on this device"; return; }
    btn.textContent = "Finding you…";
    navigator.geolocation.getCurrentPosition(p => { paint(p.coords.latitude.toFixed(5) + "," + p.coords.longitude.toFixed(5)); btn.textContent = "📍 Using your live location"; },
      () => { btn.textContent = "Location blocked. Showing from the Airbnb"; }, { enableHighAccuracy: true, timeout: 9000 });
  };
  sheet.querySelector(".dshare").onclick = function () {
    const link = sheet.querySelector(".dgo").href, btn = this;
    if (navigator.share) navigator.share({ title: "Drive to " + cur.t, text: "Goa '26: drive to " + cur.t, url: link }).catch(() => {});
    else if (navigator.clipboard) navigator.clipboard.writeText(link).then(() => { btn.textContent = "Link copied ✓"; }, () => {});
    else prompt("Copy this link", link);
  };

  /* confetti on the main button */
  function confettiBurst(x, y) {
    if (reduce) return;
    const cv = document.createElement("canvas"); cv.width = innerWidth; cv.height = innerHeight;
    cv.style.cssText = "position:fixed;inset:0;z-index:200;pointer-events:none"; document.body.append(cv);
    const ctx = cv.getContext("2d"), cols = ["#ff375f", "#ff9f0a", "#30d158", "#64d2ff", "#bf5af2", "#ffd60a"];
    const ps = Array.from({ length: 110 }, (_, i) => ({ x, y, vx: (Math.random() - .5) * 560, vy: -180 - Math.random() * 380, r: Math.random() * 6, vr: (Math.random() - .5) * 20, c: cols[i % cols.length] }));
    let t0 = performance.now(), last = t0;
    (function f(now) { const dt = Math.min(.05, (now - last) / 1000); last = now; ctx.clearRect(0, 0, cv.width, cv.height);
      for (const q of ps) { q.vy += 520 * dt; q.x += q.vx * dt; q.y += q.vy * dt; q.r += q.vr * dt; ctx.save(); ctx.translate(q.x, q.y); ctx.rotate(q.r); ctx.fillStyle = q.c; ctx.fillRect(-4, -2, 8, 4); ctx.restore(); }
      if (now - t0 < 2400) requestAnimationFrame(f); else cv.remove(); })(t0);
  }

  /* =================== UI motion =================== */
  const root = document.documentElement;
  // scroll progress + hero parallax
  const bar = document.getElementById("progress"), hero = document.querySelector(".hero-in");
  function onScroll() {
    const max = document.documentElement.scrollHeight - innerHeight;
    if (bar) bar.style.transform = `scaleX(${max > 0 ? scrollY / max : 0})`;
    const hp = clamp(scrollY / (innerHeight * 0.9), 0, 1);
    root.style.setProperty("--hp", hp.toFixed(3));
    // interludes: reveal big lines based on position
    document.querySelectorAll(".interlude").forEach(il => {
      const r = il.getBoundingClientRect(), t = clamp(1 - Math.abs((r.top + r.height / 2) - innerHeight / 2) / (innerHeight * 0.7), 0, 1);
      il.style.setProperty("--il", t.toFixed(3));
    });
  }
  addEventListener("scroll", onScroll, { passive: true }); onScroll();

  // sliding nav indicator
  const nav = document.querySelector(".navin"), ind = document.querySelector(".navind");
  function placeInd() {
    if (!nav || !ind) return; const a = nav.querySelector("a.on");
    if (!a) { ind.style.opacity = 0; return; }
    ind.style.opacity = 1; ind.style.width = a.offsetWidth + "px"; ind.style.transform = `translateX(${a.offsetLeft - nav.scrollLeft}px)`;
  }
  if (nav) { new MutationObserver(() => { placeInd(); const a = nav.querySelector("a.on"); if (a && nav.scrollWidth > nav.clientWidth) nav.scrollTo({ left: a.offsetLeft - nav.clientWidth / 2 + a.offsetWidth / 2, behavior: "smooth" }); }).observe(nav, { subtree: true, attributes: true, attributeFilter: ["class"] });
    nav.addEventListener("scroll", placeInd, { passive: true }); addEventListener("resize", placeInd); }

  // reveal-on-scroll (also for content rendered later by filters)
  const SEL = ".sechead,.card,.fc,.club,.mc,.say,.gl,.tip,.stat,.ti,.vid,.conf,.howto>div,.tablewrap,.mapcard,.leaf,.qlink,.bento>*";
  const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } }), { rootMargin: "0px 0px -6% 0px" });
  function tag(rootEl) {
    rootEl.querySelectorAll(SEL).forEach((el, i) => {
      if (el.classList.contains("rv")) return;
      el.classList.add("rv"); el.style.setProperty("--d", ((i % 6) * 60) + "ms"); io.observe(el);
    });
  }
  if (!reduce) { tag(document); new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(n => { if (n.nodeType === 1) { if (n.matches && n.matches(SEL)) { n.classList.add("rv"); io.observe(n); } tag(n); } }))).observe(document.querySelector("main"), { childList: true, subtree: true }); }

  // 3D tilt + spotlight on cards (desktop)
  if (matchMedia("(hover: hover)").matches && !reduce) {
    document.addEventListener("pointermove", e => {
      const el = e.target.closest && e.target.closest(".gl,.fc,.say,.club,.mc,.stat,.bento>*");
      document.querySelectorAll(".tilt").forEach(x => { if (x !== el) { x.classList.remove("tilt"); x.style.removeProperty("--rx"); x.style.removeProperty("--ry"); } });
      if (!el) return;
      const r = el.getBoundingClientRect(), px = (e.clientX - r.left) / r.width, py = (e.clientY - r.top) / r.height;
      el.classList.add("tilt");
      el.style.setProperty("--mx", (px * 100).toFixed(1) + "%"); el.style.setProperty("--my", (py * 100).toFixed(1) + "%");
      el.style.setProperty("--rx", ((0.5 - py) * 6).toFixed(2) + "deg"); el.style.setProperty("--ry", ((px - 0.5) * 8).toFixed(2) + "deg");
    }, { passive: true });
    // magnetic buttons
    document.querySelectorAll(".btn").forEach(b => {
      b.addEventListener("pointermove", e => { const r = b.getBoundingClientRect(); b.style.transform = `translate(${(e.clientX - r.left - r.width / 2) * 0.18}px,${(e.clientY - r.top - r.height / 2) * 0.25}px)`; });
      b.addEventListener("pointerleave", () => b.style.transform = "");
    });
  }
  document.querySelectorAll("[data-confetti]").forEach(b => b.addEventListener("click", e => confettiBurst(e.clientX, e.clientY)));

  // animated counters
  const cio = new IntersectionObserver(es => es.forEach(e => {
    if (!e.isIntersecting) return; cio.unobserve(e.target);
    const el = e.target, to = +el.dataset.count, pre = el.dataset.pre || "", suf = el.dataset.suf || "", t0 = performance.now();
    const step = n => { const k = clamp((n - t0) / 1400, 0, 1), e2 = 1 - Math.pow(1 - k, 3); el.textContent = pre + Math.round(to * e2).toLocaleString("en-IN") + suf; if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }));
  document.querySelectorAll("[data-count]").forEach(el => cio.observe(el));
})();
