/* Goa '26 — interface motion and helpers (no libraries).
   Haptics, nav indicator, reveal-on-scroll, count-ups, headline split, headland parallax,
   "days to go" badge, install prompt. Everything is IntersectionObserver / rAF based and
   does no work while nothing is changing. */
(function () {
  "use strict";
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
  const root = document.documentElement;

  /* ---------- haptics (Android vibrate; iOS 18 switch trick inside a gesture) ---------- */
  let iosSwitch = null;
  window.GoaHaptic = pattern => {
    try { if (navigator.vibrate) { navigator.vibrate(pattern); return; } } catch (e) {}
    try { if (!iosSwitch) { const l = document.createElement("label"); l.style.cssText = "position:fixed;left:-99px;top:-99px;opacity:0;pointer-events:none"; const i = document.createElement("input"); i.type = "checkbox"; i.setAttribute("switch", ""); l.append(i); document.body.append(l); iosSwitch = l; } iosSwitch.click(); } catch (e) {}
  };
  document.addEventListener("click", e => { if (e.target.closest("button,.btn,.navin a,.daytab,.gl,[data-drive]")) window.GoaHaptic(8); }, { capture: true, passive: true });

  /* ---------- tools section joins the story (tools.js builds it) ---------- */
  const tk = $("#tools"); if (tk) { tk.dataset.tod = "0.48"; tk.removeAttribute("data-scene"); const h = tk.querySelector(".sechead"); if (h && !h.querySelector(".eyebrow")) { h.insertAdjacentHTML("afterbegin", `<p class="eyebrow">Before you go · trip toolkit</p>`); const t = h.querySelector("h2"); if (t) t.innerHTML = "What’s next, <em>sorted.</em>"; } }

  /* ---------- reveal on scroll ---------- */
  const SEL = ".sechead,.b,.gl,.fc,.club,.conf,.mc,.say,.stat,.tip,.card,.nx,.wx,.sl-day,.ti,.mealslot>h3,.il-in>*,.vid,.zone>h3";
  const rio = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add("in"); rio.unobserve(e.target); } }), { rootMargin: "0px 0px -8% 0px" });
  function tag(scope) {
    if (reduce) return;
    scope.querySelectorAll(SEL).forEach((el, i) => { if (el.classList.contains("rv")) return; el.classList.add("rv"); el.style.setProperty("--d", (i % 6) * 60 + "ms"); rio.observe(el); });
  }
  tag(document);
  let pend = false;
  new MutationObserver(() => { if (pend) return; pend = true; requestAnimationFrame(() => { pend = false; tag(document); }); }).observe($("main"), { childList: true, subtree: true });

  /* ---------- count-ups ---------- */
  const cio = new IntersectionObserver(es => es.forEach(e => { if (!e.isIntersecting) return; cio.unobserve(e.target); const el = e.target, to = +el.dataset.count; if (reduce) return; const t0 = performance.now(); const f = now => { const k = Math.min(1, (now - t0) / 1100); el.textContent = Math.round(to * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(f); }; requestAnimationFrame(f); }), { threshold: .6 });
  $$("[data-count]").forEach(el => cio.observe(el));

  /* ---------- nav indicator follows the active link ---------- */
  const nav = $(".navin"), ind = $(".navind");
  function placeInd() { const a = nav && nav.querySelector("a.on"); if (!a || !ind) { if (ind) ind.style.opacity = 0; return; } ind.style.opacity = 1; ind.style.width = a.offsetWidth + "px"; ind.style.transform = `translateX(${a.offsetLeft}px)`; if (nav.scrollWidth > nav.clientWidth) nav.scrollTo({ left: a.offsetLeft - nav.clientWidth / 2 + a.offsetWidth / 2, behavior: "smooth" }); }
  if (nav) { new MutationObserver(placeInd).observe(nav, { subtree: true, attributes: true, attributeFilter: ["class"] }); addEventListener("resize", placeInd); }

  /* ---------- scroll: progress, headland parallax, nav state, hero fade ---------- */
  let ticking = false; const land = $("#land"), hero = $(".hero-in");
  function onScroll() {
    if (ticking) return; ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      const y = scrollY, vh = innerHeight;
      const sy = Math.min(y / vh, 3);
      if (land) land.style.transform = `translate3d(0,${(sy * 14).toFixed(2)}vh,0)`;
      if (hero && sy < 1.4) { hero.style.transform = `translate3d(0,${(-sy * 60).toFixed(1)}px,0)`; hero.style.opacity = Math.max(0, 1 - sy * 1.1).toFixed(3); }
    });
  }
  addEventListener("scroll", onScroll, { passive: true }); onScroll();

  /* ---------- days-to-go badge in the nav ---------- */
  const nc = $("#navcount");
  if (nc) { const d = Math.ceil((new Date("2026-12-24T19:00:00+05:30") - Date.now()) / 864e5); nc.textContent = d > 0 ? d + (d === 1 ? " day" : " days") : "We’re here 🌴"; }

  /* ---------- install prompt ---------- */
  let deferred = null; const ib = $("#install");
  addEventListener("beforeinstallprompt", e => { e.preventDefault(); deferred = e; if (ib) ib.hidden = false; });
  if (ib) ib.onclick = () => { if (deferred) { deferred.prompt(); deferred = null; ib.hidden = true; } };

})();
