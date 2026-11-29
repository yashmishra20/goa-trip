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
  /* one-second real clips that flash over the page the first time you reach a section */
  const MOMENTS = { plan: 40034, food: 49231, night: 24839, videos: 4151 };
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


  /* ---- moments ---- */
  const mom = {}, played = {};
  function prepMoment(key) {
    if (!MOMENTS[key] || mom[key] || reduce || saveData) return;
    const v = document.createElement("video"); v.muted = true; v.playsInline = true; v.preload = "auto"; v.setAttribute("muted", ""); v.setAttribute("playsinline", "");
    (small ? ["720", "360"] : ["1080", "720", "360"]).forEach(q => { const so = document.createElement("source"); so.src = url(MOMENTS[key], q); so.type = "video/mp4"; v.append(so); });
    v.load(); mom[key] = v;
  }
  function fireMoment(key) {
    const v = mom[key]; if (!v || played[key] || v.readyState < 3) return;
    played[key] = 1;
    const box = document.createElement("div"); box.className = "moment"; box.append(v); document.body.append(box);
    try { v.currentTime = 0; } catch (e) {}
    const p = v.play(); if (p && p.catch) p.catch(() => {});
    setTimeout(() => box.classList.add("out"), 1250);
    setTimeout(() => { v.pause(); box.remove(); }, 1800);
  }
  const secs = [...document.querySelectorAll("main section[id]")];
  const mio = new IntersectionObserver(es => es.forEach(e => {
    const id = e.target.id, k = secs.indexOf(e.target);
    if (e.isIntersecting) { fireMoment(id); for (let n = 1; n <= 3; n++) if (secs[k + n]) prepMoment(secs[k + n].id); prepMoment(id); }
  }), { rootMargin: "-35% 0px -55% 0px" });
  secs.forEach(x => mio.observe(x)); prepMoment("plan");
  let mtry = setInterval(() => { secs.forEach(x => { const r = x.getBoundingClientRect(); if (r.top < innerHeight * 0.45 && r.bottom > innerHeight * 0.45) fireMoment(x.id); }); if (Object.keys(played).length >= Object.keys(MOMENTS).length) clearInterval(mtry); }, 700);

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
