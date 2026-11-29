# Goa '26: North Goa, susegad

Live site: https://yashmishra20.github.io/goa-trip/

Our North Goa trip (24–29 Dec 2026): day-by-day plan, 4–5 veg-friendly food options for every meal,
food finder, map, nightlife & bookings, reviews, master list, open/closed check, budget,
the live Google Sheet, a trip toolkit (next up, weather, packing list, expense splitter) and videos.

## Design
"Susegad" design system, designed in Figma (file: *Goa '26 — Redesign*): laterite, azulejo blue,
Fontainhas yellow, Arabian Sea teal, sand, sunset coral, night ink and neon.
Type: Instrument Serif + Bricolage Grotesque.

## How it works
- `world.js`: one WebGL shader draws the 3D Arabian Sea and sky. The time of day follows your scroll
  (golden hour → sunset → dusk → night with stars, moon and club searchlights).
- `cheers.js`: in Nightlife, two photoreal beer mugs (modelled and rendered in Blender) slide in from
  the screen edges and clink as you scroll, with a glass clink, haptic tap and beer splash.
- `app.js` + `data.js`: planner, food, map, nightlife, guide, budget. `tools.js`: trip toolkit.
  `sheet-live.js`: reads the published Google Sheet CSV. `ui.js`: motion + helpers. `drive.js`: Drive sheet.
- Performance: no background videos, no full-screen blur, maps and the Sheet load only when reached,
  the sea renders at reduced resolution and idles behind content panels.

## Credits (all free)
- Beer mugs: modelled and rendered in Blender, lit with the "Warm Bar" HDRI from Poly Haven (CC0)
- Weather and sea: Open-Meteo (CC BY 4.0) · Fonts: Google Fonts · Lenis (MIT) · Leaflet (BSD)
