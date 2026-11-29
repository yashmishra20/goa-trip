/* Goa '26 — overlay FX that play ON TOP of the page without hiding it.
   Cheers: two hands with pints slide in from the sides, clink, beer sloshes,
   splashes and drips down the screen, hands leave. Fireworks: transparent bursts.
   Everything is drawn on a transparent, click-through canvas. */
(function () {
  "use strict";
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const P = Math.PI;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const easeOut = t => 1 - Math.pow(1 - t, 3);
  const easeIn = t => t * t * t;
  const easeOutBack = t => { const c = 1.6; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };
  const rnd = (a, b) => a + Math.random() * (b - a);

  /* ---------- haptics (Android vibrate; iOS 18 switch-tap trick inside gestures) ---------- */
  let iosSwitch = null;
  function haptic(pattern) {
    try { if (navigator.vibrate) { navigator.vibrate(pattern); return; } } catch (e) {}
    try {
      if (!iosSwitch) {
        const l = document.createElement("label"); l.style.cssText = "position:fixed;left:-99px;top:-99px;opacity:0;pointer-events:none";
        const i = document.createElement("input"); i.type = "checkbox"; i.setAttribute("switch", ""); l.append(i); document.body.append(l); iosSwitch = l;
      }
      iosSwitch.click();
    } catch (e) {}
  }
  window.GoaHaptic = haptic;
  document.addEventListener("click", e => { if (e.target.closest("button,.btn,.navin a,.daytab,.gl,[data-drive]")) haptic(8); }, { capture: true, passive: true });

  /* ---------- canvas ---------- */
  let cv = null, ctx = null, W = 0, H = 0, DPR = 1, raf = 0, busy = false;
  function ensure() {
    if (cv) return;
    cv = document.createElement("canvas"); cv.className = "fx"; cv.setAttribute("aria-hidden", "true");
    document.body.append(cv); ctx = cv.getContext("2d"); size();
    addEventListener("resize", size);
  }
  function size() {
    if (!cv) return; DPR = Math.min(devicePixelRatio || 1, 2); W = innerWidth; H = innerHeight;
    cv.width = W * DPR; cv.height = H * DPR; cv.style.width = W + "px"; cv.style.height = H + "px"; ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  }

  /* ---------- shared particles ---------- */
  let drops = [], splats = [], sparks = [], bubbles = [];
  const BEER = ["#f2a81d", "#e8961a", "#f6b93b", "#d9850f"];

  /* ---------- drawing: pint glass with beer ---------- */
  // local coords: origin at glass centre-bottom, y up is negative.
  function glassPath(g, inset) {
    const { h, wt, wb } = g, i = inset || 0;
    ctx.beginPath();
    ctx.moveTo(-wb / 2 + i, -i * 1.6);
    ctx.lineTo(-wt / 2 + i, -h);
    ctx.lineTo(wt / 2 - i, -h);
    ctx.lineTo(wb / 2 - i, -i * 1.6);
    ctx.closePath();
  }
  function drawGlass(g, tilt, slosh, t) {
    const { h, wt, wb } = g;
    // beer body, clipped to interior
    ctx.save(); glassPath(g, 4); ctx.clip();
    const level = -h * g.fill;
    const ang = -tilt + slosh;                    // liquid stays level with world, plus wobble
    const k = Math.tan(clamp(ang, -0.9, 0.9));
    const surf = x => level + k * x;
    const bg = ctx.createLinearGradient(-wt / 2, 0, wt / 2, 0);
    bg.addColorStop(0, "#b8650a"); bg.addColorStop(0.18, "#e89414"); bg.addColorStop(0.45, "#f8c04a"); bg.addColorStop(0.62, "#f3a92a"); bg.addColorStop(1, "#a95806");
    ctx.fillStyle = bg; ctx.beginPath(); ctx.moveTo(-wt, 10); ctx.lineTo(-wt, surf(-wt)); ctx.lineTo(wt, surf(wt)); ctx.lineTo(wt, 10); ctx.closePath(); ctx.fill();
    // depth shading
    const dg = ctx.createLinearGradient(0, 0, 0, -h); dg.addColorStop(0, "rgba(90,40,0,.45)"); dg.addColorStop(0.5, "rgba(90,40,0,0)"); ctx.fillStyle = dg; ctx.fillRect(-wt, -h, wt * 2, h + 10);
    // rising bubbles
    ctx.fillStyle = "rgba(255,240,200,.75)";
    for (let i = 0; i < 26; i++) {
      const seed = i * 97.13 + g.seed, bx = ((Math.sin(seed) * 0.5) * (wb - 18)), sp = 0.35 + (i % 5) * 0.12;
      const by = -((t * sp * h + (seed * 13) % h) % (h * g.fill - 8)) - 6;
      if (by > surf(bx) + 6) { ctx.beginPath(); ctx.arc(bx + Math.sin(t * 3 + i) * 1.5, by, 0.9 + (i % 3) * 0.6, 0, P * 2); ctx.fill(); }
    }
    // foam head
    const fh = h * 0.13;
    const fg = ctx.createLinearGradient(0, level - fh, 0, level + 6); fg.addColorStop(0, "#fffaf0"); fg.addColorStop(0.7, "#f7ebd3"); fg.addColorStop(1, "#e9cf9c");
    ctx.fillStyle = fg; ctx.beginPath(); ctx.moveTo(-wt, surf(-wt) + 4);
    for (let x = -wt; x <= wt; x += 6) ctx.lineTo(x, surf(x) - fh + Math.sin(x * 0.35 + t * 5) * 2.2 + Math.cos(x * 0.8) * 1.5);
    ctx.lineTo(wt, surf(wt) + 4); ctx.closePath(); ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,.9)";
    for (let i = 0; i < 14; i++) { const x = -wt / 2 + (i + 0.5) * (wt / 14); ctx.beginPath(); ctx.arc(x, surf(x) - fh + 2 + Math.sin(i * 3.3) * 3, 2 + (i % 3), 0, P * 2); ctx.fill(); }
    ctx.restore();
    // glass walls
    ctx.lineJoin = "round";
    glassPath(g, 0); ctx.strokeStyle = "rgba(255,255,255,.75)"; ctx.lineWidth = 2.4; ctx.stroke();
    glassPath(g, 0); ctx.fillStyle = "rgba(220,240,255,.08)"; ctx.fill();
    // thick base
    ctx.fillStyle = "rgba(235,248,255,.55)"; ctx.beginPath(); ctx.moveTo(-wb / 2, 0); ctx.lineTo(wb / 2, 0); ctx.lineTo(wb / 2 - 2, -h * 0.06); ctx.lineTo(-wb / 2 + 2, -h * 0.06); ctx.closePath(); ctx.fill();
    // specular highlights
    ctx.save(); glassPath(g, 0); ctx.clip();
    const hl = ctx.createLinearGradient(-wt / 2, 0, -wt / 2 + wt * 0.25, 0); hl.addColorStop(0, "rgba(255,255,255,0)"); hl.addColorStop(0.5, "rgba(255,255,255,.55)"); hl.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = hl; ctx.fillRect(-wt / 2 + wt * 0.08, -h, wt * 0.16, h);
    ctx.fillStyle = "rgba(255,255,255,.28)"; ctx.fillRect(wt * 0.28, -h, wt * 0.05, h);
    ctx.restore();
    // rim
    ctx.strokeStyle = "rgba(255,255,255,.9)"; ctx.lineWidth = 3; ctx.beginPath(); ctx.ellipse(0, -h, wt / 2, 3.5, 0, 0, P * 2); ctx.stroke();
    // condensation beads
    ctx.fillStyle = "rgba(255,255,255,.5)";
    for (let i = 0; i < 18; i++) { const yy = -h * (0.15 + ((i * 37) % 60) / 100), half = lerp(wb, wt, -yy / h) / 2, xx = (((i * 53) % 100) / 100 - 0.5) * half * 1.7; ctx.beginPath(); ctx.ellipse(xx, yy, 1.4, 2, 0, 0, P * 2); ctx.fill(); }
  }

  /* ---------- drawing: hand + forearm (side = -1 left hand, +1 right hand) ---------- */
  const SKIN = { base: "#c68a62", hi: "#e3ad86", lo: "#8a5636", nail: "#f0cdb6" };
  function skinGrad(x0, y0, x1, y1) { const g = ctx.createLinearGradient(x0, y0, x1, y1); g.addColorStop(0, SKIN.lo); g.addColorStop(0.35, SKIN.base); g.addColorStop(0.6, SKIN.hi); g.addColorStop(1, SKIN.base); return g; }
  function drawArmBehind(g, side, sleeve) {
    const { h, wt, wb } = g, midW = lerp(wb, wt, 0.45);
    // forearm runs from palm (behind glass) out to the screen edge, downwards
    const px = side * (midW * 0.18), py = -h * 0.42;
    const ex = side * 900, ey = 620;               // far off-screen
    const nx = -(ey - py), ny = (ex - px); const nl = Math.hypot(nx, ny); const ux = nx / nl, uy = ny / nl;
    const w0 = h * 0.2, w1 = h * 0.3;
    ctx.fillStyle = skinGrad(px + ux * w0, py + uy * w0, px - ux * w0, py - uy * w0);
    ctx.beginPath(); ctx.moveTo(px + ux * w0, py + uy * w0); ctx.lineTo(ex + ux * w1, ey + uy * w1); ctx.lineTo(ex - ux * w1, ey - uy * w1); ctx.lineTo(px - ux * w0, py - uy * w0); ctx.closePath(); ctx.fill();
    // palm (mostly hidden behind glass)
    ctx.beginPath(); ctx.ellipse(px, py, midW * 0.55, h * 0.24, side * 0.25, 0, P * 2); ctx.fill();
    // shirt sleeve
    const sx = lerp(px, ex, 0.42), sy = lerp(py, ey, 0.42);
    const sg = ctx.createLinearGradient(sx + ux * w1 * 1.5, sy + uy * w1 * 1.5, sx - ux * w1 * 1.5, sy - uy * w1 * 1.5);
    sg.addColorStop(0, sleeve[1]); sg.addColorStop(0.5, sleeve[0]); sg.addColorStop(1, sleeve[1]);
    ctx.fillStyle = sg; const sw = w1 * 1.45;
    ctx.beginPath(); ctx.moveTo(sx + ux * sw, sy + uy * sw); ctx.lineTo(ex + ux * sw * 1.2, ey + uy * sw * 1.2); ctx.lineTo(ex - ux * sw * 1.2, ey - uy * sw * 1.2); ctx.lineTo(sx - ux * sw, sy - uy * sw); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = "rgba(0,0,0,.18)"; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(sx + ux * sw, sy + uy * sw); ctx.lineTo(sx - ux * sw, sy - uy * sw); ctx.stroke();
    // watch on one wrist
    if (sleeve[2]) { const wx = lerp(px, ex, 0.22), wy = lerp(py, ey, 0.22); ctx.fillStyle = "#1d1d1f"; ctx.beginPath(); ctx.moveTo(wx + ux * w0 * 1.15, wy + uy * w0 * 1.15); ctx.lineTo(wx + ux * w0 * 1.15 - uy * 10, wy + uy * w0 * 1.15 + ux * 10); ctx.lineTo(wx - ux * w0 * 1.15 - uy * 10, wy - uy * w0 * 1.15 + ux * 10); ctx.lineTo(wx - ux * w0 * 1.15, wy - uy * w0 * 1.15); ctx.closePath(); ctx.fill(); }
  }
  function drawFingers(g, side) {
    const { h, wt, wb } = g;
    // four fingers wrap across the front of the glass, from the hand side towards the far side
    for (let i = 0; i < 4; i++) {
      const y = -h * (0.56 - i * 0.105), half = lerp(wb, wt, -y / h) / 2;
      const fl = half * (1.55 - i * 0.08 - (i === 3 ? 0.25 : 0)), th = h * (0.085 - (i === 3 ? 0.012 : 0));
      const x0 = side * half * 1.12, x1 = x0 - side * fl;
      const fg = ctx.createLinearGradient(0, y - th / 2, 0, y + th / 2);
      fg.addColorStop(0, SKIN.hi); fg.addColorStop(0.45, SKIN.base); fg.addColorStop(1, SKIN.lo);
      ctx.fillStyle = fg; ctx.beginPath();
      const r = th / 2, a = Math.min(x0, x1), b = Math.max(x0, x1);
      ctx.moveTo(a + r, y - r); ctx.lineTo(b - r, y - r); ctx.arc(b - r, y, r, -P / 2, P / 2); ctx.lineTo(a + r, y + r); ctx.arc(a + r, y, r, P / 2, P * 1.5); ctx.closePath(); ctx.fill();
      // knuckle creases + nail
      ctx.strokeStyle = "rgba(90,50,25,.35)"; ctx.lineWidth = 1.2;
      [0.42, 0.72].forEach(f => { const cx = lerp(x0, x1, f); ctx.beginPath(); ctx.moveTo(cx, y - r * 0.7); ctx.quadraticCurveTo(cx - side * 2, y, cx, y + r * 0.7); ctx.stroke(); });
      ctx.fillStyle = SKIN.nail; const nx = x1 + side * r * 1.15; ctx.beginPath(); ctx.ellipse(nx, y - r * 0.05, r * 0.6, r * 0.5, 0, 0, P * 2); ctx.fill();
      ctx.fillStyle = "rgba(0,0,0,.12)"; ctx.fillRect(Math.min(x0, x1) + r, y + r - 1.5, Math.abs(x1 - x0) - r * 2, 1.5);
    }
    // thumb up the near side
    const ty = -h * 0.72, half = lerp(wb, wt, 0.72) / 2, tx = side * half * 1.02;
    const tg = ctx.createLinearGradient(tx - 10, 0, tx + 10, 0); tg.addColorStop(0, SKIN.lo); tg.addColorStop(0.5, SKIN.hi); tg.addColorStop(1, SKIN.base);
    ctx.fillStyle = tg; ctx.beginPath(); ctx.ellipse(tx, ty, h * 0.05, h * 0.13, side * 0.18, 0, P * 2); ctx.fill();
    ctx.fillStyle = SKIN.nail; ctx.beginPath(); ctx.ellipse(tx - side * 1, ty - h * 0.09, h * 0.03, h * 0.035, side * 0.18, 0, P * 2); ctx.fill();
  }

  /* ---------- cheers timeline ---------- */
  let cheers = null;
  function startCheers() {
    if (reduce) return;
    if (window.GoaCheersReal && window.GoaCheersReal()) return;
    if (window.GoaCheers3D && window.GoaCheers3D()) return;
    if (busy) return; ensure(); busy = true;
    const gh = clamp(Math.min(H * 0.42, W * 0.5), 170, 360);
    const mk = (side, seed) => ({ side, seed, g: { h: gh, wt: gh * 0.52, wb: gh * 0.38, fill: 0.8, seed }, slosh: 0, sv: 0 });
    cheers = { t0: performance.now(), L: mk(-1, 1.3), R: mk(1, 7.7), hit: false, sleeves: [["#3d5a80", "#22344d", true], ["#f4efe6", "#cfc6b6", false]] };
    loop();
  }
  window.GoaCheers = startCheers;
  window.GoaCheers2D = () => { const f = window.GoaCheers3D; window.GoaCheers3D = null; startCheers(); window.GoaCheers3D = f; };
  // wet splats from the 3D droplets that hit the "screen"
  window.GoaSplat = (x, y, r, foam) => { ensure(); splats.push({ x, y, r: r * 0.6, vy: 0, delay: 0, l: rnd(1.8, 2.8), trail: [], foam }); if (!raf) loop(); };

  function emitSplash(x, y, dir) {
    for (let i = 0; i < 70; i++) {
      const a = -P / 2 + rnd(-1.1, 1.1) + dir * 0.25, s = rnd(260, 820), foam = Math.random() < 0.3;
      drops.push({ x: x + rnd(-14, 14), y: y + rnd(-6, 6), vx: Math.cos(a) * s, vy: Math.sin(a) * s, r: foam ? rnd(2.5, 5.5) : rnd(1.2, 3.8), c: foam ? "#fff7e6" : BEER[i % 4], l: rnd(1.2, 2.2), foam });
    }
    // drops thrown "at the camera" land on the screen and run down
    for (let i = 0; i < 9; i++) splats.push({ x: x + rnd(-W * 0.32, W * 0.32), y: y + rnd(-H * 0.32, H * 0.05), r: rnd(5, 16), vy: 0, delay: rnd(0.04, 0.22), l: rnd(2.2, 3.2), trail: [] });
  }

  function drawCheers(now) {
    const c = cheers, t = (now - c.t0) / 1000;
    const IN = 0.62, HIT = IN, HOLD = 1.25, OUT = 1.85, END = 2.15;
    const cy = H * 0.86;                        // glasses sit low so content stays visible
    const meet = W * 0.5, TL = 0.22, gap = c.L.g.h * Math.sin(TL) + c.L.g.wt * 0.5 * Math.cos(TL) + 1;
    let pL, pR, tilt;
    if (t < IN) { const k = easeOutBack(t / IN); pL = lerp(-W * 0.18 - c.L.g.wt, meet - gap, k); pR = lerp(W * 1.18 + c.R.g.wt, meet + gap, k); tilt = lerp(0.02, TL, easeOut(t / IN)); }
    else if (t < HOLD) { const k = (t - IN) / (HOLD - IN), sh = Math.sin(k * P * 6) * (1 - k) * 6; pL = meet - gap - 6 * Math.sin(k * P) + sh; pR = meet + gap + 6 * Math.sin(k * P) - sh; tilt = TL + Math.sin(k * P) * 0.03; }
    else { const k = easeIn(clamp((t - HOLD) / (OUT - HOLD), 0, 1)); pL = lerp(meet - gap, -W * 0.25 - c.L.g.wt, k); pR = lerp(meet + gap, W * 1.25 + c.R.g.wt, k); tilt = lerp(TL, -0.05, k); }
    const yb = cy + (t < IN ? (1 - easeOut(t / IN)) * 120 : t > HOLD ? easeIn(clamp((t - HOLD) / (OUT - HOLD), 0, 1)) * 160 : 0);
    if (!c.hit && t >= HIT) {
      c.hit = true; haptic([22, 40, 30]);
      const top = yb - c.L.g.h * Math.cos(TL) - 4;
      emitSplash(meet, top, 0);
      c.L.sv += 3.2; c.R.sv -= 3.2;
      document.documentElement.classList.add("clink"); setTimeout(() => document.documentElement.classList.remove("clink"), 420);
    }
    // slosh spring
    const dt = 1 / 60;
    for (const s of [c.L, c.R]) { s.sv += (-s.slosh * 90 - s.sv * 6) * dt; s.slosh += s.sv * dt; }
    // pour-over trickle right after the hit
    if (t > HIT && t < HIT + 0.45 && Math.random() < 0.8) {
      [[pL, -1], [pR, 1]].forEach(([px, sd]) => drops.push({ x: px - sd * c.L.g.wt * 0.25, y: yb - c.L.g.h * 0.98, vx: -sd * rnd(30, 120), vy: rnd(-120, 10), r: rnd(1.5, 4), c: BEER[(Math.random() * 4) | 0], l: 1.4, foam: false }));
    }
    for (const [s, px, sleeve] of [[c.L, pL, c.sleeves[0]], [c.R, pR, c.sleeves[1]]]) {
      ctx.save(); ctx.translate(px, yb); ctx.rotate(s.side * -tilt);
      ctx.shadowColor = "rgba(0,0,0,.35)"; ctx.shadowBlur = 30; ctx.shadowOffsetY = 18;
      drawArmBehind(s.g, s.side, sleeve); ctx.shadowColor = "transparent";
      drawGlass(s.g, s.side * -tilt, s.slosh * 0.25, t);
      ctx.shadowColor = "rgba(0,0,0,.25)"; ctx.shadowBlur = 8; ctx.shadowOffsetY = 3;
      drawFingers(s.g, s.side); ctx.restore();
    }
    // clink flash
    if (t > HIT && t < HIT + 0.25) { const k = 1 - (t - HIT) / 0.25, top = yb - c.L.g.h * Math.cos(TL); const gr = ctx.createRadialGradient(meet, top, 0, meet, top, 120); gr.addColorStop(0, `rgba(255,255,255,${0.9 * k})`); gr.addColorStop(1, "rgba(255,255,255,0)"); ctx.fillStyle = gr; ctx.fillRect(meet - 130, top - 130, 260, 260);
      ctx.strokeStyle = `rgba(255,255,255,${k})`; ctx.lineWidth = 2; for (let i = 0; i < 8; i++) { const a = i / 8 * P * 2, r0 = 22 + (1 - k) * 30; ctx.beginPath(); ctx.moveTo(meet + Math.cos(a) * r0, top + Math.sin(a) * r0); ctx.lineTo(meet + Math.cos(a) * (r0 + 18), top + Math.sin(a) * (r0 + 18)); ctx.stroke(); } }
    if (t > END) cheers = null;
  }

  function stepParticles(dt) {
    // flying droplets
    drops = drops.filter(d => (d.l -= dt) > 0 && d.y < H + 40);
    for (const d of drops) {
      d.vy += 1700 * dt; d.vx *= 0.995; d.x += d.vx * dt; d.y += d.vy * dt;
      ctx.globalAlpha = clamp(d.l * 1.5, 0, 0.88);
      if (d.foam) { ctx.fillStyle = d.c; ctx.beginPath(); ctx.arc(d.x, d.y, d.r, 0, P * 2); ctx.fill(); }
      else {
        const sp = Math.hypot(d.vx, d.vy), a = Math.atan2(d.vy, d.vx), st = clamp(sp / 420, 1, 2.2);
        ctx.save(); ctx.translate(d.x, d.y); ctx.rotate(a);
        const g = ctx.createRadialGradient(-d.r * 0.3, -d.r * 0.3, 0, 0, 0, d.r * st); g.addColorStop(0, "rgba(255,245,210,.95)"); g.addColorStop(0.45, d.c); g.addColorStop(1, "rgba(200,110,10,.55)");
        ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(0, 0, d.r * st, d.r, 0, 0, P * 2); ctx.fill(); ctx.restore();
      }
    }
    ctx.globalAlpha = 1;
    // splats on the "screen", sliding down with a wet trail
    splats = splats.filter(s => (s.l -= dt) > 0);
    for (const s of splats) {
      if (s.delay > 0) { s.delay -= dt; continue; }
      if (!s.landed) { s.landed = true; s.age = 0; }
      s.age += dt; s.vy = Math.min(s.vy + 40 * dt, 70); s.y += s.vy * dt * (0.6 + Math.sin(s.age * 4 + s.x) * 0.4);
      if (s.trail.length === 0 || s.y - s.trail[s.trail.length - 1][1] > 3) s.trail.push([s.x + Math.sin(s.y * 0.05) * 1.5, s.y]);
      const a = clamp(s.l / 1.2, 0, 1) * 0.85;
      ctx.strokeStyle = `rgba(242,168,29,${a * 0.35})`; ctx.lineWidth = s.r * 0.55; ctx.lineCap = "round";
      ctx.beginPath(); s.trail.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.stroke();
      const pop = Math.min(1, s.age / 0.08), r = s.r * (0.6 + pop * 0.4);
      const g = ctx.createRadialGradient(s.x - r * 0.35, s.y - r * 0.4, 0, s.x, s.y, r * 1.2);
      g.addColorStop(0, `rgba(255,250,225,${a})`); g.addColorStop(0.35, `rgba(246,185,59,${a * 0.85})`); g.addColorStop(1, `rgba(170,90,5,${a * 0.2})`);
      ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(s.x, s.y, r, r * 1.12, 0, 0, P * 2); ctx.fill();
      ctx.fillStyle = `rgba(255,255,255,${a})`; ctx.beginPath(); ctx.arc(s.x - r * 0.35, s.y - r * 0.4, r * 0.22, 0, P * 2); ctx.fill();
    }
    // firework sparks
    if (sparks.length) {
      ctx.globalCompositeOperation = "lighter";
      sparks = sparks.filter(s => (s.l -= dt) > 0);
      for (const s of sparks) { s.vy += 90 * dt; s.vx *= 0.985; s.vy *= 0.985; s.px = s.x; s.py = s.y; s.x += s.vx * dt; s.y += s.vy * dt;
        ctx.strokeStyle = s.c; ctx.globalAlpha = clamp(s.l, 0, 1); ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(s.px, s.py); ctx.lineTo(s.x, s.y); ctx.stroke(); }
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over";
    }
  }

  let last = 0;
  function loop() {
    if (raf) return; last = performance.now();
    const f = now => {
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      ctx.clearRect(0, 0, W, H);
      if (cheers) drawCheers(now);
      stepParticles(dt);
      if (cheers || drops.length || splats.length || sparks.length) raf = requestAnimationFrame(f);
      else { raf = 0; busy = false; ctx.clearRect(0, 0, W, H); }
    };
    raf = requestAnimationFrame(f);
  }

  /* ---------- fireworks overlay ---------- */
  function fireworks(n) {
    if (reduce) return; ensure();
    const cols = ["#ff375f", "#ffd60a", "#64d2ff", "#30d158", "#bf5af2", "#ff9f0a"];
    for (let k = 0; k < (n || 4); k++) setTimeout(() => {
      const x = rnd(0.15, 0.85) * W, y = rnd(0.12, 0.4) * H, c = cols[(Math.random() * cols.length) | 0];
      for (let i = 0; i < 80; i++) { const a = rnd(0, P * 2), s = rnd(80, 340); sparks.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, l: rnd(0.9, 1.6), c }); }
      if (!raf) loop();
    }, k * 380);
  }
  window.GoaFireworks = fireworks;

  /* ---------- triggers ---------- */
  const once = {};
  const io = new IntersectionObserver(es => es.forEach(e => {
    if (!e.isIntersecting || window.__noAuto) return; const id = e.target.id;
    if (once[id]) return; once[id] = 1;
    if (id === "night") setTimeout(startCheers, 250);
    if (id === "videos") fireworks(5);
  }), { rootMargin: "-40% 0px -45% 0px" });
  ["night", "videos"].forEach(id => { const el = document.getElementById(id); if (el) io.observe(el); });
  document.addEventListener("click", e => { if (e.target.closest("[data-cheers]")) startCheers(); });
})();
