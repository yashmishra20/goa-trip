/* Goa '26 — scroll-driven cheers.
   The Nightlife section opens with a pinned stage. As you scroll through it:
     0.00 → 0.52  two photoreal beer mugs (rendered in Blender) slide in from the left
                  and right edges of the screen, tilting toward each other
     0.52         they meet in the middle: glass clink, haptic tap, beer + foam splash
     0.52 → 0.80  they hold together and lift a little ("cheers!")
     0.80 → 1.00  they ease apart and the page carries on
   Scroll back up and it rewinds. No pop-up, no tap. One <canvas>, redrawn only when needed. */
(function () {
  "use strict";
  const pin = document.getElementById("cheers"); if (!pin) return;
  const stage = pin.querySelector(".ch-stage"), cv = pin.querySelector("canvas"), ctx = cv.getContext("2d");
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const ease = t => 1 - Math.pow(1 - t, 3), easeIO = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  const HIT = 0.52;
  let meta = null, imgs = [], ready = false, W = 0, H = 0, DPR = 1, p = 0, pShown = -1, hitArmed = true, parts = [], raf = 0, shake = 0, tapped = false, actx = null;
  addEventListener("pointerdown", () => { tapped = true; }, { once: true, capture: true });
  addEventListener("keydown", () => { tapped = true; }, { once: true, capture: true });

  /* ---------- load the rendered frames only when Nightlife is near ---------- */
  function load() {
    if (load.done) return; load.done = 1;
    fetch("media/mugs/meta.json").then(r => r.json()).then(m => {
      meta = m;
      return Promise.all(m.frames.map((f, i) => new Promise(res => { const im = new Image(); im.decoding = "async"; im.onload = () => res(im); im.onerror = () => res(null); im.src = "media/mugs/" + f.src; imgs[i] = im; })));
    }).then(list => { imgs = list; ready = imgs.every(Boolean); if (ready) { pin.classList.add("ready"); draw(true); } }).catch(() => {});
  }
  new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) load(); }, { rootMargin: "150% 0px" }).observe(pin);

  function size() {
    DPR = Math.min(devicePixelRatio || 1, innerWidth < 760 ? 2 : 1.5);
    W = stage.clientWidth; H = stage.clientHeight;
    cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR); cv.style.width = W + "px"; cv.style.height = H + "px";
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0); draw(true);
  }
  addEventListener("resize", size);

  /* ---------- progress through the pinned stage ---------- */
  function progress() {
    const r = pin.getBoundingClientRect(), span = r.height - innerHeight;
    return clamp(-r.top / Math.max(1, span), 0, 1);
  }
  function onScroll() { p = reduce ? 0.62 : progress(); if (!raf) raf = requestAnimationFrame(tick); }
  addEventListener("scroll", onScroll, { passive: true });

  /* ---------- the clink ---------- */
  function clink(x, y, s) {
    shake = 1;
    try { window.GoaHaptic && window.GoaHaptic([18, 30, 26]); } catch (e) {}
    if (tapped) try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      const now = actx.currentTime, out = actx.createGain(); out.gain.value = 0.16; out.connect(actx.destination);
      [[540, .8, .16], [1290, .55, .32], [2810, .38, .55], [4220, .2, .42], [6100, .1, .3]].forEach(([f, a, d]) => {
        const o = actx.createOscillator(), g = actx.createGain(); o.frequency.value = f * (1 + (Math.random() - .5) * .012);
        g.gain.setValueAtTime(.0001, now); g.gain.exponentialRampToValueAtTime(a, now + .003); g.gain.exponentialRampToValueAtTime(.0001, now + d);
        o.connect(g); g.connect(out); o.start(now); o.stop(now + d + .05);
      });
    } catch (e) {}
    // beer droplets + foam flecks burst from the rims
    for (let i = 0; i < 70; i++) {
      const foam = i % 3 === 0, a = -Math.PI / 2 + (Math.random() - .5) * 2.4, sp = (foam ? 260 : 420) * (0.4 + Math.random()) * s;
      parts.push({ x: x + (Math.random() - .5) * 24 * s, y: y + (Math.random() - .5) * 10 * s, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 120 * s, r: (foam ? 4 + Math.random() * 8 : 1.6 + Math.random() * 4.5) * s, foam, life: 1, rot: Math.random() * 6 });
    }
    pin.classList.add("hit"); setTimeout(() => pin.classList.remove("hit"), 420);
  }

  /* ---------- draw ---------- */
  function frameAt(k) { // k in [0,1] -> crossfaded frame pair
    const n = imgs.length - 1, f = clamp(k, 0, 1) * n, i = Math.floor(f); return [i, Math.min(n, i + 1), f - i];
  }
  function drawMug(k, cx, by, hgt, mirror, alpha) {
    const [a, b, t] = frameAt(k), im = imgs[a], wd = hgt * im.width / im.height;
    ctx.save(); ctx.globalAlpha = alpha; ctx.translate(cx, by); if (mirror) ctx.scale(-1, 1);
    const ox = -wd * meta.frames[a].cx, oy = -hgt * meta.frames[a].cy;      // anchor = rim contact point
    ctx.drawImage(im, ox, oy, wd, hgt);
    if (t > 0.02 && b !== a) { ctx.globalAlpha = alpha * t; const ox2 = -wd * meta.frames[b].cx, oy2 = -hgt * meta.frames[b].cy; ctx.drawImage(imgs[b], ox2, oy2, wd, hgt); }
    ctx.restore();
  }
  let lastT = 0;
  function tick(now) {
    raf = 0; const dt = Math.min(0.05, (now - (lastT || now)) / 1000); lastT = now;
    // particles + shake run in time; the mugs follow scroll
    if (parts.length) { parts.forEach(q => { q.vy += 900 * dt; q.vx *= 0.99; q.x += q.vx * dt; q.y += q.vy * dt; q.life -= dt * (q.foam ? 0.9 : 1.2); q.rot += dt * 3; }); parts = parts.filter(q => q.life > 0 && q.y < H + 40); }
    shake = Math.max(0, shake - dt * 3.2);
    draw(false);
    if (parts.length || shake > 0 || Math.abs(p - pShown) > 0.0005) raf = requestAnimationFrame(tick);
  }
  function draw(force) {
    if (!ready || !W) return;
    if (!force && Math.abs(p - pShown) < 0.0005 && !parts.length && shake <= 0) return;
    pShown = p;
    ctx.clearRect(0, 0, W, H);
    const phone = W < 760;
    const hgt = Math.min(H * (phone ? 0.34 : 0.5), phone ? W * 0.6 : 560);
    const cx = W / 2, rimY = H * (phone ? 0.5 : 0.56);
    // approach: from fully off-screen to touching at the centre
    const ap = ease(clamp(p / HIT, 0, 1));
    const wdEst = hgt * 0.78;
    const off = (W / 2 + wdEst * 0.9) * (1 - ap);                // distance of each rim from centre
    const after = clamp((p - HIT) / (0.8 - HIT), 0, 1), leave = clamp((p - 0.8) / 0.2, 0, 1);
    const lift = easeIO(after) * hgt * 0.08 - easeIO(leave) * hgt * 0.02;
    const apart = easeIO(leave) * W * 0.18;
    // tilt grows as they close in; slight "toast" tilt-back after the hit
    const tilt = clamp(0.15 + ap * 0.85 - easeIO(after) * 0.18, 0, 1);
    const sx = (shake > 0 ? Math.sin(shake * 40) * 6 * shake : 0);
    const alpha = 1 - leave * 0.15;
    const gap = 1.5;                                                 // px between rims at contact
    drawMug(tilt, cx - off - gap - apart + sx, rimY - lift, hgt, false, alpha);
    drawMug(tilt, cx + off + gap + apart - sx, rimY - lift, hgt, true, alpha);
    // clink when we pass the hit point going down; re-arm when scrolled back up
    if (p >= HIT && hitArmed && !reduce) { hitArmed = false; clink(cx, rimY - lift - hgt * 0.02, hgt / 560); }
    if (p < HIT - 0.06) hitArmed = true;
    // splash
    for (const q of parts) {
      ctx.globalAlpha = clamp(q.life, 0, 1);
      if (q.foam) { ctx.fillStyle = "rgba(255,250,238,.95)"; ctx.beginPath(); ctx.ellipse(q.x, q.y, q.r, q.r * .8, q.rot, 0, Math.PI * 2); ctx.fill(); }
      else { const g = ctx.createRadialGradient(q.x - q.r * .3, q.y - q.r * .3, 0, q.x, q.y, q.r); g.addColorStop(0, "rgba(255,236,170,.95)"); g.addColorStop(.6, "rgba(245,168,40,.9)"); g.addColorStop(1, "rgba(200,110,10,.85)");
        ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(q.x, q.y, q.r * .85, q.r * 1.15, Math.atan2(q.vy, q.vx) + Math.PI / 2, 0, Math.PI * 2); ctx.fill(); }
    }
    ctx.globalAlpha = 1;
    pin.style.setProperty("--chp", p.toFixed(3));
  }
  size(); onScroll();
})();
