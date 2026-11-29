/* Goa '26 — "Cheers" with REAL footage.
   A short filmed clip of two real hands clinking frosted beer mugs (Mixkit free licence,
   trimmed + colour graded for this site) plays as a cinematic card over a blurred
   backdrop. At the exact frame the glasses touch we fire a glass "clink", a haptic tap
   and beer droplets that splash onto the screen. Tap anywhere to skip.
   Falls back to the 3D / 2D versions (fx3d.js / fx.js) if video can't play. */
(function () {
  "use strict";
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const CLINK_AT = 0.78;            // seconds into the clip when the mugs touch
  const OUT_AT = 3.9;               // start fading out
  let el = null, vid = null, busy = false, failed = false, tapped = false, actx = null;
  addEventListener("pointerdown", () => { tapped = true; }, { once: true, capture: true });

  function build() {
    el = document.createElement("div");
    el.className = "cheersreal"; el.hidden = true; el.setAttribute("role", "dialog"); el.setAttribute("aria-label", "Cheers");
    el.innerHTML = `<div class="cr-bg" style="background-image:url(media/cheers-blur.jpg)"></div>
      <figure class="cr-card"><video muted playsinline preload="none" poster="media/cheers-wide.jpg" aria-hidden="true">
        <source src="media/cheers-wide.webm" type="video/webm"><source src="media/cheers-wide.mp4" type="video/mp4"></video>
        <figcaption><b>Cheers to Goa '26</b><span>Tap anywhere to continue</span></figcaption></figure>
      <div class="cr-flash"></div>`;
    document.body.append(el);
    vid = el.querySelector("video");
    el.addEventListener("click", close);
    addEventListener("keydown", e => { if (e.key === "Escape" && busy) close(); });
    vid.addEventListener("error", () => { failed = true; }, true);
  }

  function clink() {
    try { window.GoaHaptic && window.GoaHaptic([22, 40, 30]); } catch (e) {}
    el.classList.add("hit"); setTimeout(() => el && el.classList.remove("hit"), 380);
    if (tapped) try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      const now = actx.currentTime, out = actx.createGain(); out.gain.value = 0.16; out.connect(actx.destination);
      // thick glass mug: low "tunk" body + bright partials
      [[520, 0.9, 0.18], [1310, 0.5, 0.35], [2793, 0.35, 0.5], [4186, 0.18, 0.4]].forEach(([f, a, d]) => {
        const o = actx.createOscillator(), g = actx.createGain(); o.frequency.value = f * (1 + (Math.random() - 0.5) * 0.01);
        g.gain.setValueAtTime(0.0001, now); g.gain.exponentialRampToValueAtTime(a, now + 0.003); g.gain.exponentialRampToValueAtTime(0.0001, now + d);
        o.connect(g); g.connect(out); o.start(now); o.stop(now + d + 0.05);
      });
    } catch (e) {}
    // beer droplets hit the screen around where the mugs meet
    if (window.GoaSplat) {
      const r = el.querySelector(".cr-card").getBoundingClientRect(), cx = r.left + r.width * 0.48, cy = r.top + r.height * 0.22;
      for (let i = 0; i < 14; i++) setTimeout(() => window.GoaSplat(cx + (Math.random() - 0.5) * innerWidth * 0.8, cy + (Math.random() - 0.5) * innerHeight * 0.5, 8 + Math.random() * 22, Math.random() < 0.3), 60 + i * 28);
    }
  }

  function close() {
    if (!el || el.hidden) return;
    el.classList.remove("on");
    setTimeout(() => { el.hidden = true; try { vid.pause(); } catch (e) {} busy = false; document.documentElement.style.overflow = ""; }, 450);
  }

  function play() {
    if (reduce || failed) return false;
    if (busy) return true;
    if (!el) build();
    busy = true; let hit = false;
    el.hidden = false; requestAnimationFrame(() => el.classList.add("on"));
    vid.currentTime = 0;
    const p = vid.play();
    const watch = () => {
      if (!busy) return;
      const t = vid.currentTime;
      if (!hit && t >= CLINK_AT) { hit = true; clink(); }
      if (t >= OUT_AT || vid.ended) { close(); return; }
      requestAnimationFrame(watch);
    };
    if (p && p.then) p.then(() => requestAnimationFrame(watch)).catch(() => { failed = true; busy = false; el.hidden = true; el.classList.remove("on"); window.GoaCheers && window.GoaCheers(); });
    else requestAnimationFrame(watch);
    // safety: never leave the overlay up
    setTimeout(() => { if (busy) close(); }, 7000);
    return true;
  }
  window.GoaCheersReal = play;
  // warm the clip once the page is idle so the first cheers starts instantly
  (window.requestIdleCallback || (f => setTimeout(f, 3000)))(() => { if (!el) build(); if (!(navigator.connection && navigator.connection.saveData)) vid.preload = "auto"; }, { timeout: 8000 });
})();
