/* Goa '26 — buttery scrolling (Lenis) on mouse/trackpad devices.
   Phones keep native scrolling (it's already smooth and feels right with touch).
   Maps, tables, sheets and pop-ups scroll on their own. */
(function () {
  "use strict";
  if (!window.Lenis || matchMedia("(prefers-reduced-motion: reduce)").matches || !matchMedia("(pointer: fine)").matches) return;
  const lenis = new Lenis({ duration: 1.1, easing: t => Math.min(1, 1.001 - Math.pow(2, -10 * t)), smoothWheel: true, anchors: { offset: -84 } });
  window.GoaLenis = lenis;
  const mark = () => document.querySelectorAll("#leaf,.leaflet-container,.tablewrap,.modal,.dsheet,.sl-raw,iframe,.navin,.daytabs,.sp-l,#packlist").forEach(el => el.setAttribute("data-lenis-prevent", ""));
  mark(); setTimeout(mark, 2500);
  const raf = t => { lenis.raf(t); requestAnimationFrame(raf); };
  requestAnimationFrame(raf);
  // stop page scrolling while an overlay is open
  const obs = new MutationObserver(() => { const lock = document.documentElement.style.overflow === "hidden" || document.querySelector(".modal:not([hidden]),.cheersreal:not([hidden])"); lock ? lenis.stop() : lenis.start(); });
  obs.observe(document.documentElement, { attributes: true, attributeFilter: ["style"] });
  obs.observe(document.body, { attributes: true, subtree: true, attributeFilter: ["hidden"] });
})();
