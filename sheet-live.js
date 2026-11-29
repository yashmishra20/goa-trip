/* Goa '26 — our Google Sheet, LIVE.
   Reads the sheet's "Publish to web" CSV every time the page opens (and on ↻ Refresh),
   turns it into the itinerary, budget and nightlife tables, and keeps the last good copy
   on the phone so it still works offline. If anything fails, the built-in snapshot stays. */
(function () {
  "use strict";
  const CSV = "https://docs.google.com/spreadsheets/d/e/2PACX-1vRhyHisVqy7gc0hCGN61pKLcRG7bD6UjqNQk1y5jD7IdbFpgFXXlGRqWBCzA1QmFxLS8NFr1rk1-Jo3/pub?output=csv";
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const num = s => { const n = parseFloat(String(s || "").replace(/[₹,\s]/g, "")); return isFinite(n) ? n : null; };
  const fmt = n => n == null ? "" : "₹" + Math.round(n).toLocaleString("en-IN");
  const clean = s => String(s || "").replace(/\s+/g, " ").trim();

  // RFC-4180 CSV parser (quotes, commas and newlines inside cells)
  function parse(text) {
    const rows = []; let row = [], f = "", q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
      else if (c === '"') q = true; else if (c === ",") { row.push(f); f = ""; }
      else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(f); rows.push(row); row = []; f = ""; }
      else f += c;
    }
    if (f || row.length) { row.push(f); rows.push(row); }
    return rows;
  }

  // Find the three blocks by their labels so it keeps working if rows move around.
  function read(rows) {
    const cell = (r, c) => clean((rows[r] || [])[c]);
    const find = re => rows.findIndex(r => r.some(c => re.test(clean(c))));
    const out = { days: [], budget: [], totals: null, per: null, clubs: [] };
    // itinerary: rows whose first cell is a day number and second a weekday
    rows.forEach(r => { if (/^\d{1,2}$/.test(clean(r[0])) && /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)/i.test(clean(r[1]))) {
      out.days.push({ d: clean(r[0]), dow: clean(r[1]), crowd: clean(r[2]), region: clean(r[3]), stay: clean(r[4]), party: /^party/i.test(clean(r[5])), clubs: clean(r[7]), food: clean(r[8]) }); } });
    // budget block
    const b = find(/^budget$/i);
    if (b >= 0) {
      const head = rows[b + 1] || [];
      const cols = []; head.forEach((h, i) => { if (clean(h) && !/^amount$/i.test(clean(h))) cols.push({ i, name: clean(h) }); });
      for (let r = b + 2; r < rows.length; r++) {
        const label = cell(r, 2);
        if (/^total$/i.test(label)) { out.totals = cols.map(c => ({ name: c.name, v: num(rows[r][c.i + 1]) ?? num(rows[r][c.i]) })); out.grand = rows[r].map(num).filter(v => v != null); continue; }
        if (/^per person$/i.test(label)) { out.per = rows[r].map(num).filter(v => v != null); break; }
        cols.forEach(c => { const name = cell(r, c.i), v = num(rows[r][c.i + 1]); if (name && !/^(Flight)$/i.test(c.name)) out.budget.push({ bucket: c.name, line: name, v }); });
      }
      // flights sit in their own column with the value directly under the header
      const fl = head.findIndex(h => /^flight/i.test(clean(h)));
      if (fl >= 0) out.flight = num((rows.find((r, i) => i > b && /^total$/i.test(clean(r[2]))) || [])[fl]);
    }
    // nightlife block
    const n = find(/clubs\s*\/\s*nightlife/i);
    if (n >= 0) for (let r = n + 2; r < rows.length; r++) { const loc = cell(r, 1); if (!loc) continue; out.clubs.push({ loc, places: cell(r, 2) }); }
    return out;
  }

  function render(data, when) {
    const host = $("#sheetlive"); if (!host) return;
    const bud = {}; data.budget.forEach(x => { (bud[x.bucket] = bud[x.bucket] || []).push(x); });
    const tot = data.totals ? Object.fromEntries(data.totals.map(t => [t.name, t.v])) : {};
    const grand = Object.values(bud).flat().reduce((a, x) => a + (x.v || 0), 0);
    const stays = [...new Set(data.days.map(d => d.stay).filter(Boolean))];
    host.innerHTML = `
      <div class="sl-top"><span class="sl-live"><i></i>Live from Google Sheets</span><span class="mut">${when}</span></div>
      ${stays.length ? `<div class="sl-note">🏠 Stay in the sheet: <b>${stays.map(esc).join(" → ")}</b></div>` : ""}
      <div class="sl-days">${data.days.map(d => `<div class="sl-day ${d.party ? "party" : ""}">
        <div class="sl-dh"><b>${esc(d.dow)} ${esc(d.d)}</b>${d.party ? `<span class="pill party">Party</span>` : ""}</div>
        <div class="sl-crowd">👥 ${esc(d.crowd || "–")}</div>
        ${d.region || d.stay ? `<div>📍 ${esc([d.region, d.stay].filter(Boolean).join(" · "))}</div>` : ""}
        ${d.clubs ? `<div>🎧 ${esc(d.clubs)}</div>` : ""}
        ${d.food ? `<div>🍽️ ${esc(d.food)}</div>` : ""}</div>`).join("")}</div>
      <h3>Budget (group of 3)</h3>
      <div class="sl-bud">${Object.entries(bud).map(([k, xs]) => `<div class="card sl-b"><small>${esc(k)}</small><b>${fmt(tot[k] ?? xs.reduce((a, x) => a + (x.v || 0), 0))}</b>
        <ul>${xs.map(x => `<li><span>${esc(x.line)}</span><em>${x.v != null ? fmt(x.v) : "—"}</em></li>`).join("")}</ul></div>`).join("")}</div>
      <div class="stats sl-stats"><div class="stat"><b>${fmt(grand)}</b><span>Total without flights</span></div><div class="stat"><b>${fmt(grand / 3)}</b><span>Per person without flights</span></div>${data.flight ? `<div class="stat"><b>${fmt(data.flight)}</b><span>Flights (as in the sheet)</span></div>` : ""}</div>
      ${data.clubs.length ? `<h3>Nightlife list</h3><div class="sl-clubs">${data.clubs.map(c => `<div><b>${esc(c.loc)}</b><span>${c.places ? esc(c.places) : `<i class="mut">nothing yet</i>`}</span></div>`).join("")}</div>` : ""}`;
    // keep the Budget section's "sheet budget" table in sync too
    const bt = document.querySelector("#budget .card:last-child tbody");
    if (bt && Object.keys(bud).length) {
      bt.innerHTML = Object.entries(bud).map(([k, xs]) => { const t = tot[k] ?? xs.reduce((a, x) => a + (x.v || 0), 0);
        return `<tr><td>${esc(k)}</td><td>${xs.map(x => `${esc(x.line)} ${x.v != null ? fmt(x.v) : "(blank)"}`).join(" · ")}</td><td>${fmt(t)}</td><td>${fmt(t / 3)}</td></tr>`; }).join("") +
        `<tr class="tot"><td>Total (excl. flights${data.flight ? " " + fmt(data.flight) : ""})</td><td><span class="sl-live sm"><i></i>live</span></td><td>${fmt(grand)}</td><td>${fmt(grand / 3)}</td></tr>`;
    }
  }

  function load(force) {
    const host = $("#sheetlive"); if (!host) return;
    let cached = null; try { cached = JSON.parse(localStorage.getItem("goa26-sheet") || "null"); } catch (e) {}
    if (cached && !force) render(read(parse(cached.csv)), "Saved copy · " + new Date(cached.t).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }));
    else if (!cached) host.innerHTML = `<div class="sl-top"><span class="sl-live"><i></i>Loading the sheet…</span></div>`;
    fetch(CSV + "&t=" + Date.now(), { cache: "no-store" }).then(r => { if (!r.ok) throw 0; return r.text(); }).then(csv => {
      const data = read(parse(csv)); if (!data.days.length && !data.budget.length) throw 0;
      try { localStorage.setItem("goa26-sheet", JSON.stringify({ t: Date.now(), csv })); } catch (e) {}
      render(data, "Updated just now");
    }).catch(() => { if (!cached) host.innerHTML = `<div class="sl-top"><span class="sl-live off"><i></i>Couldn't reach Google Sheets</span><span class="mut">Showing the snapshot below. Check your connection and tap ↻ Refresh.</span></div>`; });
  }

  function boot() {
    const sec = $("#sheet .wrap"); if (!sec) return;
    const div = document.createElement("div"); div.id = "sheetlive"; div.className = "sheetlive";
    $("#sheet .sheetbar").after(div);
    // the raw Google view becomes optional (it's slow and fiddly on phones)
    const fr = $("#sheetframe");
    if (fr) { const det = document.createElement("details"); det.className = "sl-raw"; det.innerHTML = "<summary>Show the raw Google Sheet</summary>"; fr.before(det); det.append(fr);
      fr.removeAttribute("src"); det.addEventListener("toggle", () => { if (det.open && !fr.src) fr.src = `https://docs.google.com/spreadsheets/d/${window.TRIP.SHEET_ID}/htmlview?widget=true&headers=false`; }); }
    const h = $("#sheet .sechead p"); if (h) h.textContent = "Pulled live from our Google Sheet every time you open the site. Edit the sheet, tap ↻ Refresh, and it's here.";
    const rb = $("#sheetreload"); if (rb) rb.onclick = () => load(true);
    load(false);
  }
  // app.js sets the iframe src on boot; run after it
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
})();
