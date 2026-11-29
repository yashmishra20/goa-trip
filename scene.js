/* Goa '26 — cinematic scroll-driven scene + UI motion.
   Sky moves sunrise → noon → sunset → neon club night as you scroll.
   Dancers switch choreography per section. Pure canvas, no libraries. */
(function () {
  "use strict";
  const cv = document.getElementById("stage");
  if (!cv) return;
  const ctx = cv.getContext("2d");
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let W = 0, H = 0, DPR = 1;

  /* ---------- helpers ---------- */
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const mix = (c1, c2, t) => [lerp(c1[0], c2[0], t), lerp(c1[1], c2[1], t), lerp(c1[2], c2[2], t)];
  const rgb = (c, a) => a == null ? `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})` : `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
  const rnd = (a, b) => a + Math.random() * (b - a);

  /* ---------- time-of-day palette keyframes ---------- */
  const K = [
    { p: 0.00, top: "#2a2f6b", mid: "#c86b98", bot: "#ffb88c", sea: "#3b4f8a", sand: "#e9b98c", leaf: "#1d3b3a" },
    { p: 0.14, top: "#3fa9f5", mid: "#8fd3f4", bot: "#ffe6b3", sea: "#0a9bb5", sand: "#f6d7a7", leaf: "#14704a" },
    { p: 0.34, top: "#0a84ff", mid: "#5ac8fa", bot: "#d9f6ff", sea: "#00a5c4", sand: "#f8dcae", leaf: "#138a4f" },
    { p: 0.50, top: "#2f95dc", mid: "#7cc8e8", bot: "#ffd9a0", sea: "#0f8fae", sand: "#f2cf9c", leaf: "#126b43" },
    { p: 0.62, top: "#ff7a59", mid: "#ff9f0a", bot: "#ffd27a", sea: "#d8644a", sand: "#e7ad78", leaf: "#3a2a28" },
    { p: 0.70, top: "#5e2a84", mid: "#ff375f", bot: "#ff9f0a", sea: "#7a2f5a", sand: "#b87562", leaf: "#1c1024" },
    { p: 0.80, top: "#1a0b3d", mid: "#5b1f6a", bot: "#c2410c", sea: "#2a1240", sand: "#4a2a3a", leaf: "#0b0614" },
    { p: 0.90, top: "#05010f", mid: "#1a0633", bot: "#3b0b4d", sea: "#0c0420", sand: "#1d0f26", leaf: "#020106" },
    { p: 1.00, top: "#020008", mid: "#12022a", bot: "#2b0640", sea: "#070214", sand: "#140a1c", leaf: "#010005" },
  ].map(k => ({ p: k.p, top: hex(k.top), mid: hex(k.mid), bot: hex(k.bot), sea: hex(k.sea), sand: hex(k.sand), leaf: hex(k.leaf) }));
  function pal(p) {
    let i = 0; while (i < K.length - 2 && p > K[i + 1].p) i++;
    const a = K[i], b = K[i + 1], t = clamp((p - a.p) / (b.p - a.p), 0, 1);
    const o = {}; for (const k of ["top", "mid", "bot", "sea", "sand", "leaf"]) o[k] = mix(a[k], b[k], t); return o;
  }

  /* ---------- scroll → phase & choreography ---------- */
  let markers = [];
  function measure() {
    markers = [...document.querySelectorAll("[data-phase]")].map(el => {
      const r = el.getBoundingClientRect();
      return { y: r.top + scrollY + r.height / 2, p: +el.dataset.phase, m: +(el.dataset.move || 0), el };
    }).sort((a, b) => a.y - b.y);
  }
  let phase = 0.1, phaseT = 0.1, move = 0, prevMove = 0, moveBlend = 1;
  function targetPhase() {
    if (!markers.length) return { p: 0.1, m: 0 };
    const c = scrollY + innerHeight / 2;
    if (c <= markers[0].y) return { p: markers[0].p, m: markers[0].m };
    for (let i = 0; i < markers.length - 1; i++) {
      const a = markers[i], b = markers[i + 1];
      if (c <= b.y) { const t = (c - a.y) / (b.y - a.y); return { p: lerp(a.p, b.p, t), m: t < 0.5 ? a.m : b.m }; }
    }
    const l = markers[markers.length - 1]; return { p: l.p, m: l.m };
  }

  /* ---------- world objects ---------- */
  let stars = [], clouds = [], birds = [], palms = [], dancers = [], sparks = [], confetti = [];
  function build() {
    stars = Array.from({ length: 220 }, () => ({ x: Math.random(), y: Math.random() * 0.62, r: rnd(0.4, 1.6), tw: rnd(0, 6.28), s: rnd(0.6, 2.2) }));
    clouds = Array.from({ length: 7 }, (_, i) => ({ x: Math.random(), y: rnd(0.08, 0.34), w: rnd(0.12, 0.26), v: rnd(0.004, 0.012), o: rnd(0.5, 0.9) }));
    birds = Array.from({ length: 6 }, () => ({ x: Math.random(), y: rnd(0.12, 0.3), v: rnd(0.02, 0.04), f: rnd(0, 6) }));
    const narrow = W < 760;
    palms = narrow
      ? [{ x: -0.06, h: 0.62, lean: 0.22, s: 1.0, z: 1 }, { x: 1.06, h: 0.56, lean: -0.25, s: 0.95, z: 1 }]
      : [{ x: 0.03, h: 0.74, lean: 0.18, s: 1.1, z: 1 }, { x: 0.13, h: 0.52, lean: 0.08, s: 0.8, z: 0.6 }, { x: 0.9, h: 0.62, lean: -0.12, s: 0.9, z: 0.7 }, { x: 0.99, h: 0.8, lean: -0.22, s: 1.15, z: 1 }];
    const n = narrow ? 3 : 6;
    const outfits = ["#ff375f", "#ff9f0a", "#30d158", "#64d2ff", "#bf5af2", "#ffd60a"];
    dancers = Array.from({ length: n }, (_, i) => ({
      x: narrow ? 0.28 + i * 0.22 : 0.3 + i * 0.08, off: i * 0.37, c: outfits[i % outfits.length],
      hair: i % 2 === 0, skirt: i % 3 !== 1, s: rnd(0.92, 1.06), flip: i % 2 ? -1 : 1
    }));
  }

  /* ---------- choreography ----------
     angles in radians, 0 = pointing straight down, +π = straight up, positive = towards viewer's right */
  const P = Math.PI;
  const MOVES = [
    // 0 groove sway
    (w) => ({ b: Math.abs(Math.sin(w)) * 3, lean: Math.sin(w) * 0.12, hx: Math.sin(w) * 5, uL: -0.45 + Math.sin(w) * 0.3, eL: -0.9, uR: 0.45 + Math.sin(w) * 0.3, eR: 0.9, tL: -0.12, kL: 0.1 + Math.max(0, Math.sin(w)) * 0.3, tR: 0.12, kR: -0.1 - Math.max(0, -Math.sin(w)) * 0.3, head: Math.sin(w) * 0.15 }),
    // 1 hands up jump
    (w) => ({ b: Math.abs(Math.sin(w)) * 14, lean: 0, hx: 0, uL: -P + 0.35 + Math.sin(w * 2) * 0.15, eL: 0.2, uR: P - 0.35 - Math.sin(w * 2) * 0.15, eR: -0.2, tL: -0.2 - Math.abs(Math.sin(w)) * 0.15, kL: 0.25, tR: 0.2 + Math.abs(Math.sin(w)) * 0.15, kR: -0.25, head: 0 }),
    // 2 wave the crowd
    (w) => ({ b: Math.abs(Math.sin(w)) * 4, lean: -0.08, hx: Math.sin(w) * 3, uL: -0.35, eL: -1.4, uR: P - 0.6 + Math.sin(w * 2) * 0.35, eR: Math.sin(w * 2) * 0.7, tL: -0.1, kL: 0.15, tR: 0.15, kR: -0.05, head: -0.1 }),
    // 3 disco point
    (w) => { const up = Math.sin(w) > 0; return { b: 3, lean: up ? -0.1 : 0.12, hx: up ? -4 : 4, uL: -0.7, eL: 1.9, uR: up ? P - 0.7 : -0.5, eR: up ? 0 : -0.3, tL: -0.25, kL: 0.5, tR: 0.18, kR: 0, head: up ? -0.2 : 0.1 }; },
    // 4 twist
    (w) => ({ b: 6 + Math.sin(w * 2) * 3, lean: Math.sin(w) * 0.2, hx: Math.sin(w) * 8, uL: -0.9, eL: -1.6 + Math.sin(w) * 0.3, uR: 0.9, eR: 1.6 + Math.sin(w) * 0.3, tL: -0.35 + Math.sin(w) * 0.25, kL: 0.7, tR: 0.35 + Math.sin(w) * 0.25, kR: -0.7, head: -Math.sin(w) * 0.2 }),
    // 5 clap & bounce
    (w) => { const c = (Math.sin(w * 2) + 1) / 2; return { b: Math.abs(Math.sin(w)) * 6, lean: 0, hx: 0, uL: -0.6 - c * 0.5, eL: -1.2 - c * 0.9, uR: 0.6 + c * 0.5, eR: 1.2 + c * 0.9, tL: -0.15, kL: 0.2, tR: 0.15, kR: -0.2, head: Math.sin(w) * 0.1 }; },
    // 6 spin (fake 3D using x-scale)
    (w) => ({ b: 4, lean: 0, hx: 0, uL: -P / 2 - 0.2, eL: -0.3, uR: P / 2 + 0.2, eR: 0.3, tL: -0.08, kL: 0, tR: 0.08, kR: 0, head: 0, spin: Math.cos(w * 0.5) })
  ];
  const keys = ["b", "lean", "hx", "uL", "eL", "uR", "eR", "tL", "kL", "tR", "kR", "head"];
  function poseAt(m, w) { return MOVES[((m % MOVES.length) + MOVES.length) % MOVES.length](w); }
  function blendPose(a, b, t) { const o = {}; for (const k of keys) o[k] = lerp(a[k] || 0, b[k] || 0, t); o.spin = lerp(a.spin == null ? 1 : a.spin, b.spin == null ? 1 : b.spin, t); return o; }

  const v = (a, len) => [Math.sin(a) * len, Math.cos(a) * len];
  function drawDancer(d, x, ground, sc, pose, night, neon) {
    const L = { torso: 34, ua: 15, fa: 14, th: 19, sh: 19, head: 7.5 };
    ctx.save();
    ctx.translate(x, ground);
    ctx.scale(sc * (pose.spin == null ? 1 : (Math.abs(pose.spin) < 0.15 ? 0.15 * Math.sign(pose.spin || 1) : pose.spin)) * d.flip, sc);
    // legs → find foot depth to keep feet on ground
    const thL = v(pose.tL, L.th), shL = v(pose.tL + pose.kL, L.sh), thR = v(pose.tR, L.th), shR = v(pose.tR + pose.kR, L.sh);
    const legY = Math.max(thL[1] + shL[1], thR[1] + shR[1]);
    const hip = [pose.hx, -legY - pose.b];
    const neck = [hip[0] + Math.sin(P + pose.lean) * L.torso, hip[1] + Math.cos(P + pose.lean) * L.torso];
    const sh = [lerp(hip[0], neck[0], 0.9), lerp(hip[1], neck[1], 0.9)];
    const body = night ? "#07020f" : "#2b1d3a";
    // ground shadow
    ctx.fillStyle = night ? "rgba(0,0,0,.45)" : "rgba(60,30,10,.18)";
    ctx.beginPath(); ctx.ellipse(0, 0, 16, 3.2, 0, 0, P * 2); ctx.fill();
    if (neon) { ctx.shadowColor = d.c; ctx.shadowBlur = 14; }
    ctx.strokeStyle = body; ctx.lineCap = "round"; ctx.lineJoin = "round";
    const limb = (o, a, b, w) => { ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(o[0], o[1]); const k = [o[0] + a[0], o[1] + a[1]]; ctx.lineTo(k[0], k[1]); ctx.lineTo(k[0] + b[0], k[1] + b[1]); ctx.stroke(); };
    // legs
    limb(hip, thL, shL, 6.2); limb(hip, thR, shR, 6.2);
    // torso
    ctx.lineWidth = 11; ctx.beginPath(); ctx.moveTo(hip[0], hip[1]); ctx.lineTo(neck[0], neck[1]); ctx.stroke();
    // outfit: top + shorts/skirt (coloured, modest)
    ctx.shadowBlur = neon ? 18 : 0;
    ctx.fillStyle = d.c; ctx.strokeStyle = d.c;
    ctx.lineWidth = 12; ctx.beginPath(); ctx.moveTo(lerp(hip[0], neck[0], 0.55), lerp(hip[1], neck[1], 0.55)); ctx.lineTo(lerp(hip[0], neck[0], 0.92), lerp(hip[1], neck[1], 0.92)); ctx.stroke();
    if (d.skirt) { ctx.beginPath(); ctx.moveTo(hip[0] - 5, hip[1] - 6); ctx.lineTo(hip[0] + 5, hip[1] - 6); ctx.lineTo(hip[0] + 11 + Math.sin(pose.lean * 6) * 2, hip[1] + 11); ctx.lineTo(hip[0] - 11 + Math.sin(pose.lean * 6) * 2, hip[1] + 11); ctx.closePath(); ctx.fill(); }
    else { ctx.lineWidth = 12; ctx.beginPath(); ctx.moveTo(hip[0], hip[1] - 5); ctx.lineTo(hip[0], hip[1] + 4); ctx.stroke(); }
    ctx.strokeStyle = body; ctx.fillStyle = body; ctx.shadowBlur = neon ? 14 : 0;
    // arms
    limb(sh, v(pose.uL, L.ua), v(pose.uL + pose.eL, L.fa), 5.2);
    limb(sh, v(pose.uR, L.ua), v(pose.uR + pose.eR, L.fa), 5.2);
    // head + hair
    const hc = [neck[0] + Math.sin(P + pose.lean + pose.head) * 9, neck[1] + Math.cos(P + pose.lean + pose.head) * 9];
    ctx.beginPath(); ctx.arc(hc[0], hc[1], L.head, 0, P * 2); ctx.fill();
    ctx.lineWidth = 4.5;
    if (d.hair) { ctx.beginPath(); ctx.moveTo(hc[0] + 4, hc[1] - 4); ctx.quadraticCurveTo(hc[0] + 14 - pose.hx, hc[1] + 2, hc[0] + 9 - pose.hx * 1.4, hc[1] + 16); ctx.stroke(); }
    else { ctx.beginPath(); ctx.arc(hc[0], hc[1] - 2, L.head + 1, P * 1.05, P * 1.95); ctx.stroke(); }
    ctx.restore();
  }

  function drawPalm(p, t, col, ground, wind, parallax) {
    const baseX = p.x * W + parallax * p.z, h = p.h * H * 0.62 * p.s;
    const sway = Math.sin(t * 0.9 + p.x * 9) * 0.05 * wind + wind * 0.02;
    const topX = baseX + (p.lean + sway) * h, topY = ground - h;
    ctx.strokeStyle = rgb(col); ctx.fillStyle = rgb(col); ctx.lineCap = "round";
    // segmented trunk
    const segs = 14;
    for (let i = 0; i < segs; i++) {
      const a = i / segs, b = (i + 1) / segs;
      const x1 = lerp(baseX, topX, a) + Math.sin(a * P) * h * 0.08 * Math.sign(p.lean || 1), y1 = lerp(ground + 4, topY, a);
      const x2 = lerp(baseX, topX, b) + Math.sin(b * P) * h * 0.08 * Math.sign(p.lean || 1), y2 = lerp(ground + 4, topY, b);
      ctx.lineWidth = lerp(16, 8, a) * p.s; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    }
    // fronds
    const n = 9;
    for (let i = 0; i < n; i++) {
      const base = -P * 0.95 + (i / (n - 1)) * P * 0.95 * 2 - P * 0.0;
      const ang = base + Math.sin(t * 1.4 + i + p.x * 5) * 0.08 * wind;
      const len = (0.55 + 0.45 * Math.sin((i / (n - 1)) * P)) * h * 0.42;
      const droop = 0.55;
      const ex = topX + Math.cos(ang) * len, ey = topY + Math.sin(ang) * len * 0.55 + len * droop * Math.abs(Math.cos(ang));
      const cx = topX + Math.cos(ang) * len * 0.5, cy = topY + Math.sin(ang) * len * 0.5 - len * 0.12;
      ctx.beginPath(); ctx.moveTo(topX, topY);
      ctx.quadraticCurveTo(cx, cy - len * 0.16, ex, ey);
      ctx.quadraticCurveTo(cx + len * 0.04, cy + len * 0.06, topX, topY + 4);
      ctx.fill();
    }
    ctx.beginPath(); ctx.arc(topX - 5, topY + 8, 6 * p.s, 0, P * 2); ctx.arc(topX + 6, topY + 9, 6 * p.s, 0, P * 2); ctx.fill();
  }

  /* ---------- frame ---------- */
  let last = performance.now(), T = 0, firewT = 0;
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now; T += dt;
    const tg = targetPhase(); phaseT = tg.p;
    phase += (phaseT - phase) * (reduce ? 1 : Math.min(1, dt * 3.2));
    if (tg.m !== move) { prevMove = move; move = tg.m; moveBlend = 0; }
    moveBlend = Math.min(1, moveBlend + dt * 1.8);
    document.documentElement.style.setProperty("--phase", phase.toFixed(3));
    document.documentElement.classList.toggle("is-night", phase > 0.74);

    const c = pal(phase);
    const night = sstep(0.72, 0.9, phase), club = sstep(0.84, 0.97, phase), dusk = sstep(0.55, 0.72, phase);
    const horizon = H * 0.64, beachY = H * 0.8;

    // sky
    const g = ctx.createLinearGradient(0, 0, 0, horizon);
    g.addColorStop(0, rgb(c.top)); g.addColorStop(0.6, rgb(c.mid)); g.addColorStop(1, rgb(c.bot));
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, horizon + 2);

    // stars
    if (night > 0.01) for (const s of stars) { ctx.fillStyle = `rgba(255,255,255,${night * (0.45 + 0.55 * Math.sin(T * s.s + s.tw))})`; ctx.fillRect(s.x * W, s.y * H, s.r, s.r); }

    // sun arc (rises at 0, sets ~0.72)
    const sp = clamp(phase / 0.72, 0, 1);
    const sunX = W * lerp(0.18, 0.78, sp), sunY = horizon - Math.sin(sp * P) * H * 0.48 + sstep(0.62, 0.74, phase) * H * 0.08;
    const sunR = Math.min(W, H) * lerp(0.07, 0.095, sstep(0.5, 0.7, phase));
    if (phase < 0.78) {
      const sunCol = mix(hex("#fff3c4"), hex("#ff5e3a"), sstep(0.5, 0.72, phase));
      const halo = ctx.createRadialGradient(sunX, sunY, sunR * 0.2, sunX, sunY, sunR * 6);
      halo.addColorStop(0, rgb(sunCol, 0.55)); halo.addColorStop(1, rgb(sunCol, 0));
      ctx.fillStyle = halo; ctx.fillRect(0, 0, W, horizon);
      ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, horizon); ctx.clip();
      const sg = ctx.createRadialGradient(sunX - sunR * 0.3, sunY - sunR * 0.3, sunR * 0.1, sunX, sunY, sunR);
      sg.addColorStop(0, "#fffbe6"); sg.addColorStop(1, rgb(sunCol));
      ctx.fillStyle = sg; ctx.beginPath(); ctx.arc(sunX, sunY, sunR, 0, P * 2); ctx.fill(); ctx.restore();
    }
    // moon
    if (night > 0.05) {
      const mx = W * 0.8, my = H * 0.16;
      ctx.fillStyle = `rgba(255,250,235,${night})`; ctx.beginPath(); ctx.arc(mx, my, 26, 0, P * 2); ctx.fill();
      ctx.fillStyle = rgb(c.top, night); ctx.beginPath(); ctx.arc(mx + 11, my - 6, 23, 0, P * 2); ctx.fill();
    }
    // clouds
    for (const cl of clouds) {
      cl.x += cl.v * dt; if (cl.x > 1.3) cl.x = -0.3;
      const a = cl.o * (1 - sstep(0.62, 0.8, phase)), col = mix(hex("#ffffff"), hex("#ffb38a"), dusk);
      ctx.fillStyle = rgb(col, a * 0.8);
      const x = cl.x * W, y = cl.y * H, w = cl.w * W;
      ctx.beginPath(); ctx.ellipse(x, y, w * 0.5, w * 0.12, 0, 0, P * 2); ctx.ellipse(x - w * 0.18, y - w * 0.07, w * 0.22, w * 0.12, 0, 0, P * 2); ctx.ellipse(x + w * 0.12, y - w * 0.09, w * 0.26, w * 0.15, 0, 0, P * 2); ctx.fill();
    }
    // birds
    if (night < 0.6) { ctx.strokeStyle = `rgba(30,30,50,${0.55 * (1 - night)})`; ctx.lineWidth = 1.6;
      for (const b of birds) { b.x += b.v * dt; if (b.x > 1.1) { b.x = -0.1; b.y = rnd(0.1, 0.3); }
        const x = b.x * W, y = b.y * H + Math.sin(T + b.f) * 6, f = Math.sin(T * 8 + b.f) * 4;
        ctx.beginPath(); ctx.moveTo(x - 8, y - f); ctx.quadraticCurveTo(x - 3, y - 2, x, y); ctx.quadraticCurveTo(x + 3, y - 2, x + 8, y - f); ctx.stroke(); } }

    // club beams behind the beach (night)
    if (club > 0.01) {
      ctx.save(); ctx.globalCompositeOperation = "lighter";
      const cols = ["#ff375f", "#64d2ff", "#bf5af2", "#30d158", "#ffd60a"];
      for (let i = 0; i < 6; i++) {
        const ox = W * (0.15 + i * 0.14), ang = Math.sin(T * (0.6 + i * 0.13) + i) * 0.55 - P / 2;
        const len = H * 0.9, spread = 0.07;
        const gr = ctx.createLinearGradient(ox, horizon, ox + Math.cos(ang) * len, horizon + Math.sin(ang) * len);
        gr.addColorStop(0, rgb(hex(cols[i % cols.length]), 0.38 * club)); gr.addColorStop(1, rgb(hex(cols[i % cols.length]), 0));
        ctx.fillStyle = gr; ctx.beginPath(); ctx.moveTo(ox, horizon);
        ctx.lineTo(ox + Math.cos(ang - spread) * len, horizon + Math.sin(ang - spread) * len);
        ctx.lineTo(ox + Math.cos(ang + spread) * len, horizon + Math.sin(ang + spread) * len); ctx.closePath(); ctx.fill();
      }
      // lasers from a top-centre rig
      const lx = W / 2, ly = -10;
      for (let i = 0; i < 14; i++) {
        const a = P / 2 + Math.sin(T * 1.3 + i * 0.45) * 0.9;
        ctx.strokeStyle = rgb(hex(i % 2 ? "#30d158" : "#ff375f"), 0.5 * club); ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(lx, ly); ctx.lineTo(lx + Math.cos(a) * H * 1.4, ly + Math.sin(a) * H * 1.4); ctx.stroke();
      }
      ctx.restore();
      // fireworks
      firewT -= dt;
      if (firewT <= 0 && club > 0.5) { firewT = rnd(0.7, 1.6); const fx = rnd(0.15, 0.85) * W, fy = rnd(0.1, 0.35) * H, col = cols[(Math.random() * cols.length) | 0];
        for (let i = 0; i < 70; i++) { const a = rnd(0, P * 2), s = rnd(40, 180); sparks.push({ x: fx, y: fy, vx: Math.cos(a) * s, vy: Math.sin(a) * s, l: rnd(1, 1.8), c: col }); } }
    }
    if (sparks.length) { ctx.save(); ctx.globalCompositeOperation = "lighter";
      sparks = sparks.filter(s => (s.l -= dt) > 0);
      for (const s of sparks) { s.vy += 60 * dt; s.vx *= 0.985; s.x += s.vx * dt; s.y += s.vy * dt; ctx.fillStyle = rgb(hex(s.c), Math.min(1, s.l)); ctx.fillRect(s.x, s.y, 2.2, 2.2); }
      ctx.restore(); }

    // sea
    const sg2 = ctx.createLinearGradient(0, horizon, 0, beachY);
    sg2.addColorStop(0, rgb(mix(c.sea, c.bot, 0.35))); sg2.addColorStop(1, rgb(c.sea));
    ctx.fillStyle = sg2; ctx.fillRect(0, horizon, W, beachY - horizon + 4);
    // sun / neon glitter on water
    const glX = phase < 0.78 ? sunX : W / 2, glA = phase < 0.78 ? 0.7 * (1 - night) : 0.5 * club;
    for (let i = 0; i < 46; i++) {
      const y = horizon + 3 + (i / 46) * (beachY - horizon - 8), wdt = (8 + i * 2.2) * (0.6 + 0.4 * Math.sin(T * 3 + i * 1.7));
      ctx.fillStyle = phase < 0.78 ? `rgba(255,240,200,${glA * (0.25 + 0.5 * Math.abs(Math.sin(T * 2 + i)))})` : rgb(hex(["#ff375f", "#64d2ff", "#bf5af2"][i % 3]), glA * 0.5 * Math.abs(Math.sin(T * 2 + i)));
      ctx.fillRect(glX - wdt / 2 + Math.sin(T + i) * 6, y, wdt, 1.6);
    }
    // wave lines
    for (let k = 0; k < 5; k++) {
      const y0 = horizon + (beachY - horizon) * (0.18 + k * 0.17);
      ctx.strokeStyle = `rgba(255,255,255,${0.12 + k * 0.04})`; ctx.lineWidth = 1 + k * 0.4; ctx.beginPath();
      for (let x = 0; x <= W; x += 16) { const y = y0 + Math.sin(x * 0.012 + T * (0.8 + k * 0.25) + k) * (1.5 + k); x ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
      ctx.stroke();
    }
    // sand + foam shoreline
    const shore = x => beachY + Math.sin(x * 0.008 + T * 0.9) * 6 + Math.sin(x * 0.021 - T * 1.3) * 3;
    const sandG = ctx.createLinearGradient(0, beachY, 0, H);
    sandG.addColorStop(0, rgb(mix(c.sand, c.sea, 0.25))); sandG.addColorStop(0.25, rgb(c.sand)); sandG.addColorStop(1, rgb(mix(c.sand, [0, 0, 0], 0.15)));
    ctx.fillStyle = sandG; ctx.beginPath(); ctx.moveTo(0, H);
    for (let x = 0; x <= W + 16; x += 16) ctx.lineTo(x, shore(x)); ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = `rgba(255,255,255,${0.75 - night * 0.4})`; ctx.lineWidth = 2.5; ctx.beginPath();
    for (let x = 0; x <= W + 16; x += 16) { const y = shore(x) + 1; x ? ctx.lineTo(x, y) : ctx.moveTo(x, y); } ctx.stroke();

    // palms (parallax with scroll)
    const wind = 1 + Math.sin(T * 0.3) * 0.5, par = -(scrollY * 0.04) % 60;
    for (const p of palms) drawPalm(p, T, c.leaf, H * 0.96, wind, par);

    // dancers
    const ground = H * 0.955, sc = clamp(H / 720, 0.8, 1.5) * (W < 760 ? 0.95 : 1);
    const bpm = club > 0.5 ? 128 : 104, w0 = T * P * 2 * (bpm / 60) / 2;
    for (const d of dancers) {
      const w = w0 + d.off * 2.2;
      const pose = blendPose(poseAt(prevMove + (d.off > 1 ? 1 : 0), w), poseAt(move + (d.off > 1 ? 1 : 0), w), sstep(0, 1, moveBlend));
      drawDancer(d, d.x * W, ground, sc * d.s, pose, night > 0.5, club > 0.3);
    }
    // confetti from CTA clicks
    if (confetti.length) { confetti = confetti.filter(q => (q.l -= dt) > 0);
      for (const q of confetti) { q.vy += 400 * dt; q.x += q.vx * dt; q.y += q.vy * dt; q.r += q.vr * dt;
        ctx.save(); ctx.translate(q.x, q.y); ctx.rotate(q.r); ctx.fillStyle = q.c; ctx.fillRect(-4, -2, 8, 4); ctx.restore(); } }

    if (!reduce || confetti.length) req = requestAnimationFrame(frame); else req = 0;
  }
  let req = 0;
  function kick() { if (!req) { last = performance.now(); req = requestAnimationFrame(frame); } }

  function resize() {
    DPR = Math.min(devicePixelRatio || 1, W < 760 ? 1.5 : 1.75);
    W = innerWidth; H = innerHeight;
    cv.width = W * DPR; cv.height = H * DPR; cv.style.width = W + "px"; cv.style.height = H + "px";
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    build(); measure(); kick();
  }
  addEventListener("resize", resize);
  addEventListener("scroll", () => { if (reduce) kick(); }, { passive: true });
  document.addEventListener("visibilitychange", () => { if (document.hidden) { cancelAnimationFrame(req); req = 0; } else kick(); });
  resize();
  setTimeout(measure, 800); setTimeout(measure, 2500);
  new ResizeObserver(() => measure()).observe(document.body);

  window.GoaConfetti = (x, y) => { const cols = ["#ff375f", "#ff9f0a", "#30d158", "#64d2ff", "#bf5af2", "#ffd60a"];
    for (let i = 0; i < 90; i++) confetti.push({ x, y, vx: rnd(-260, 260), vy: rnd(-520, -180), r: rnd(0, 6), vr: rnd(-10, 10), l: rnd(1.4, 2.4), c: cols[i % cols.length] }); kick(); };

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
  document.querySelectorAll("[data-confetti]").forEach(b => b.addEventListener("click", e => window.GoaConfetti(e.clientX, e.clientY)));

  // animated counters
  const cio = new IntersectionObserver(es => es.forEach(e => {
    if (!e.isIntersecting) return; cio.unobserve(e.target);
    const el = e.target, to = +el.dataset.count, pre = el.dataset.pre || "", suf = el.dataset.suf || "", t0 = performance.now();
    const step = n => { const k = clamp((n - t0) / 1400, 0, 1), e2 = 1 - Math.pow(1 - k, 3); el.textContent = pre + Math.round(to * e2).toLocaleString("en-IN") + suf; if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }));
  document.querySelectorAll("[data-count]").forEach(el => cio.observe(el));
})();
