/* Goa '26 · Memories (v2)
   Photos + videos go from your phone/laptop straight into our Google Drive folder "Goa_2026"
   at full original quality (through our own Apps Script, see apps-script/Code.gs).
   Uploads come first; afterwards, on your device (vision.js):
   - each photo is sorted into a moment (beach, sunset, party, food, road trip...)
   - faces are found and grouped by person (ArcFace). Naming a group is optional.
   Website and Drive stay in sync both ways (delete here → Drive bin; add/delete in Drive → here).
   The passcode is never in this code: you type it, the script checks it, and it is kept only
   until the page is closed or reloaded (it is asked again every time). */

const API = "https://script.google.com/macros/s/AKfycbyIGe7E2uRRIo4_Q9rZVqnwXP5zpkMr82ioGO0jcp3sr_cbNQytbUjKDyb0u9KQfs1-/exec";
const HERE = new URL(".", import.meta.url).href;
const CATS = {
  beach: ["Beaches", "🏖️"], sunset: ["Sunsets", "🌅"], party: ["Nights out", "🪩"], food: ["Food & drinks", "🍽️"],
  car: ["Road trips", "🚗"], pool: ["Pool time", "🏊"], friends: ["The squad", "🤳"], places: ["Places", "⛪"], "": ["Unsorted", "🗂️"]
};
const VER = 2;              // analysis version: 2 = MobileCLIP moments + ArcFace faces
const JOIN = 0.38;          // a face joins a group when its average similarity to the group's faces is at least this
const SUGGEST = 0.27;       // "Same person?" suggestion between two groups
const MIN_W = 0.03, MIN_S = 0.6;   // ignore tiny / unclear faces (crowds in the background)
const Q = 500;              // face vector storage: int8, value × 500
const CHUNK = 32 * 1024 * 1024;    // big pieces = fewer pauses on long videos (multiple of 256 KB, Drive rule)
const PARALLEL = 4;

const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ls = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
  del(k) { try { localStorage.removeItem(k); } catch (e) {} }
};
const root = $("#mem");
ls.del("goa26pin"); ls.del("goa26ignore"); ls.del("goa26mem");   // leftovers from the first version

const DEV = ls.get("goa26dev", "") || (() => { const d = Math.random().toString(36).slice(2, 12); ls.set("goa26dev", d); return d; })();   // this device, so you don't get pinged about your own uploads
const S = {
  pin: "", who: ls.get("goa26who", ""), tab: ls.get("goa26tab", "moments"),
  items: [], meta: { names: {}, hidden: [], notSame: [] }, local: new Map(), tried: new Set(),
  showMore: false, showHidden: false
};
let V = null;
const vision = () => V || (V = import(HERE + "vision.js?v=29").catch(e => { V = null; throw e; }));

/* ================= server ================= */
async function api(action, body = {}) {
  let r;
  for (let t = 0; ; t++) {
    try { r = await fetch(API, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(Object.assign({}, body, { action, pin: S.pin })) }); break; }
    catch (e) { if (t >= 2) throw new Error("No connection to the photo server. Try again."); await sleep(1500 * (t + 1)); }
  }
  let j; try { j = await r.json(); } catch (e) { throw new Error("The photo server didn’t answer. Try again."); }
  if (!j.ok) { if (/passcode/i.test(j.error || "") && action !== "ping") lock(); throw new Error(j.error || "Something went wrong"); }
  return j;
}

/* ---- thumbnails: private Drive thumbnails, fetched in batches, cached in IndexedDB ---- */
const idb = (() => {
  let dbp;
  const db = () => dbp || (dbp = new Promise((res, rej) => { const o = indexedDB.open("goa26-mem", 1); o.onupgradeneeded = () => o.result.createObjectStore("t"); o.onsuccess = () => res(o.result); o.onerror = () => rej(o.error); }));
  const tx = (m, f) => db().then(d => new Promise((res, rej) => { const t = d.transaction("t", m), q = f(t.objectStore("t")); t.oncomplete = () => res(q && q.result); t.onerror = () => rej(t.error); }));
  return { get: k => tx("readonly", s => s.get(k)).catch(() => null), put: (k, v) => tx("readwrite", s => s.put(v, k)).catch(() => {}) };
})();
const thumbMem = new Map(), thumbWait = new Map(), thumbQ = { 400: [], 1600: [] };
let thumbBusy = 0, thumbTimer = 0;
function thumb(id, size = 400) {
  const k = id + "@" + size;
  if (thumbMem.has(k)) return Promise.resolve(thumbMem.get(k));
  if (thumbWait.has(k)) return thumbWait.get(k).p;
  let done; const p = new Promise(r => done = r);
  thumbWait.set(k, { p, done });
  idb.get(k).then(v => {
    if (v) { thumbMem.set(k, v); thumbWait.delete(k); done(v); return; }
    thumbQ[size].push(id); if (!thumbTimer) thumbTimer = setTimeout(pumpThumbs, 60);
  });
  return p;
}
async function pumpThumbs() {
  thumbTimer = 0;
  while (thumbBusy < 3) {
    const size = thumbQ[400].length ? 400 : thumbQ[1600].length ? 1600 : 0;
    if (!size) return;
    const ids = thumbQ[size].splice(0, size === 400 ? 12 : 3);
    thumbBusy++;
    api("thumbs", { ids, size }).then(r => r.data || {}, () => ({})).then(data => {
      ids.forEach(id => {
        const k = id + "@" + size, v = data[id] || null, w = thumbWait.get(k);
        if (v) { thumbMem.set(k, v); idb.put(k, v); }
        thumbWait.delete(k); w && w.done(v);
      });
    }).finally(() => { thumbBusy--; pumpThumbs(); });
  }
}
const loadImg = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });

/* ================= face vectors + groups ================= */
function enc(e) { let s = ""; for (let i = 0; i < e.length; i++) s += String.fromCharCode((Math.max(-127, Math.min(127, Math.round(e[i] * Q))) + 256) & 255); return btoa(s); }
const vecCache = new Map();
function vec(s) {
  let v = vecCache.get(s); if (v) return v;
  const b = atob(s); v = new Float32Array(b.length); let n = 0;
  for (let i = 0; i < b.length; i++) { const x = b.charCodeAt(i); v[i] = (x > 127 ? x - 256 : x) / Q; n += v[i] * v[i]; }
  n = Math.sqrt(n) || 1; for (let i = 0; i < v.length; i++) v[i] /= n;
  vecCache.set(s, v); return v;
}
const dot = (a, b) => { let t = 0; for (let i = 0; i < a.length; i++) t += a[i] * b[i]; return t; };
const okFace = f => f && f.e && f.g && f.b && f.b[2] >= MIN_W && (f.s == null || f.s >= MIN_S);
let G = new Map();          // group id → { id, sum, n, faces:[{it,i}], items:Set }
function newGroup(id) { const g = { id, sum: new Float32Array(512), n: 0, faces: [], items: new Set() }; G.set(id, g); return g; }
function addTo(g, it, i) { const v = vec(it.faces[i].e); for (let k = 0; k < 512; k++) g.sum[k] += v[k]; g.n++; g.faces.push({ it, i }); g.items.add(it.id); }
function buildGroups() {
  G = new Map();
  for (const it of S.items) (it.faces || []).forEach((f, i) => { if (okFace(f)) addTo(G.get(f.g) || newGroup(f.g), it, i); });
}
function assign(it) {   // give each good face in a fresh photo a group (existing person or a new one)
  const order = it.faces.map((f, i) => i).sort((a, b) => it.faces[b].b[2] - it.faces[a].b[2]);
  const used = new Set();
  for (const i of order) {
    const f = it.faces[i];
    if (!(f.b[2] >= MIN_W && f.s >= MIN_S)) { f.g = ""; continue; }
    const v = vec(f.e); let best = null, bs = -1;
    for (const g of G.values()) { if (used.has(g.id) || g.items.has(it.id)) continue; const s = dot(g.sum, v) / g.n; if (s > bs) { bs = s; best = g; } }
    const g = best && bs >= JOIN ? best : newGroup("g" + Math.random().toString(36).slice(2, 10));
    f.g = g.id; used.add(g.id); addTo(g, it, i);
  }
}
const nameOf = id => (S.meta.names || {})[id] || "";
const isHidden = id => (S.meta.hidden || []).includes(id);
function groupList() {
  return [...G.values()].filter(g => g.items.size).map(g => ({ g, name: nameOf(g.id), count: g.items.size, hidden: isHidden(g.id) }))
    .sort((a, b) => (b.name ? 1 : 0) - (a.name ? 1 : 0) || b.count - a.count);
}
function suggestion() {
  const list = groupList().filter(x => !x.hidden).slice(0, 80), ns = new Set((S.meta.notSame || []).map(p => p.slice().sort().join("|")));
  let best = null, bs = SUGGEST;
  for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) {
    const A = list[a], B = list[b];
    if (A.name && B.name) continue;
    if (ns.has([A.g.id, B.g.id].sort().join("|"))) continue;
    if ([...A.g.items].some(id => B.g.items.has(id))) continue;     // both in the same photo → two different people
    const s = dot(A.g.sum, B.g.sum) / (A.g.n * B.g.n);
    if (s > bs) { bs = s; best = [A, B]; }
  }
  return best;
}
async function saveMeta() { await api("saveGroups", { groups: S.meta }); }
function moveFaces(fromId, toId, opts = {}) {   // merge: every face of group `fromId` becomes `toId`
  const touched = new Set();
  for (const it of S.items) (it.faces || []).forEach(f => { if (f.g === fromId) { f.g = toId; touched.add(it); } });
  touched.forEach(it => queueSave({ id: it.id, faces: it.faces }));
  if (!opts.keepName) delete S.meta.names[fromId];
  S.meta.hidden = (S.meta.hidden || []).filter(x => x !== fromId);
  buildGroups();
}
async function merge(aId, bId) {
  const keep = nameOf(aId) ? aId : nameOf(bId) ? bId : aId, drop = keep === aId ? bId : aId;
  moveFaces(drop, keep);
  await flushSaves(); await saveMeta();
}

/* ================= saving index rows (batched) ================= */
const saves = new Map(); let saveTimer = 0, saving = null;
function queueSave(p) { saves.set(p.id, Object.assign(saves.get(p.id) || {}, p)); clearTimeout(saveTimer); saveTimer = setTimeout(flushSaves, saves.size >= 8 ? 50 : 2500); }
async function flushSaves() {
  clearTimeout(saveTimer);
  if (saving) { await saving; if (!saves.size) return; }
  if (!saves.size) return;
  const batch = [...saves.values()].slice(0, 40); batch.forEach(b => saves.delete(b.id));
  saving = api("saveMany", { items: batch, who: S.who, dev: DEV }).catch(e => { batch.forEach(b => saves.set(b.id, Object.assign(b, saves.get(b.id) || {}))); saveTimer = setTimeout(flushSaves, 8000); console.warn(e); });
  await saving; saving = null;
  if (saves.size) return flushSaves();
}

/* ================= files ================= */
function shrink(src, max) {
  const W = src.naturalWidth || src.videoWidth || src.width, H = src.naturalHeight || src.videoHeight || src.height, k = Math.min(1, max / Math.max(W, H));
  const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(W * k)); c.height = Math.max(1, Math.round(H * k));
  const x = c.getContext("2d"); x.imageSmoothingQuality = "high"; x.drawImage(src, 0, 0, c.width, c.height); return c;
}
async function imageCanvas(blob, max) {
  if (window.createImageBitmap) { try { const b = await createImageBitmap(blob, { imageOrientation: "from-image" }); const c = shrink(b, max), r = [c, b.width, b.height]; b.close && b.close(); return r; } catch (e) {} }
  const u = URL.createObjectURL(blob);
  try { const i = await loadImg(u); return [shrink(i, max), i.naturalWidth, i.naturalHeight]; } finally { URL.revokeObjectURL(u); }
}
function videoCanvas(blob, max) {
  return new Promise(res => {
    const v = document.createElement("video"), u = URL.createObjectURL(blob);
    let done = false; const end = r => { if (done) return; done = true; URL.revokeObjectURL(u); v.removeAttribute("src"); v.load(); res(r); };
    v.muted = true; v.playsInline = true; v.preload = "auto"; v.setAttribute("playsinline", "");
    v.onloadeddata = () => { v.currentTime = Math.min(1, (v.duration || 2) / 3); };
    v.onseeked = () => { try { end([shrink(v, max), v.videoWidth, v.videoHeight]); } catch (e) { end([null, 0, 0]); } };
    v.onerror = () => end([null, 0, 0]);
    setTimeout(() => end([null, 0, 0]), 9000);
    v.src = u; v.load();
  });
}
/* EXIF "DateTimeOriginal" as IST wall-clock, stored as a number so the sheet never shifts it */
async function takenAt(file) {
  try {
    const s = new TextDecoder("latin1").decode(new Uint8Array(await file.slice(0, 256 * 1024).arrayBuffer()));
    const m = s.match(/(20\d\d):([01]\d):([0-3]\d) ([0-2]\d):([0-5]\d):([0-5]\d)/);
    if (m) return Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
  } catch (e) {}
  return file.lastModified ? file.lastModified + 5.5 * 3600e3 : "";
}
const isHeic = f => /image\/hei[cf]/i.test(f.type) || /\.hei[cf]$/i.test(f.name);
const mimeOf = f => f.type || (/\.mov$/i.test(f.name) ? "video/quicktime" : /\.(mp4|m4v)$/i.test(f.name) ? "video/mp4" : /\.jpe?g$/i.test(f.name) ? "image/jpeg" : /\.png$/i.test(f.name) ? "image/png" : isHeic(f) ? "image/heic" : "");
let heicP;
const heic = () => heicP || (heicP = new Promise((res, rej) => { const s = document.createElement("script"); s.src = HERE + "vendor/heic/heic2any.min.js"; s.onload = () => res(window.heic2any); s.onerror = e => { heicP = null; rej(e); }; document.head.appendChild(s); }));

/* ================= uploads: 4 at a time, original files, nothing waits for sorting ================= */
const queue = []; let urlBusy = false, urlWait = 0, preparing = false, active = 0, wake = null;
let lastAdd = 0;
function addFiles(files) {
  picking(false); lastAdd = Date.now();
  files = [...files].filter(f => /^(image|video)\//.test(mimeOf(f)));
  if (!files.length) return;
  const big = files.length > 24;
  for (const f of files) queue.push({ f, key: Math.random().toString(36).slice(2), state: "Waiting", p: 0, size: f.size, noThumb: big });
  holdAwake(); drawQueue(); tick();
  const q = $("#memq"); if (q) q.scrollIntoView({ behavior: "smooth", block: "nearest" });
}
/* the phone can take a while to hand over hundreds of files / huge videos after you tap ✓ */
function picking(on) {
  const el = $("#mempicking"); if (!el) return;
  el.hidden = !on; clearTimeout(picking.t);
  if (on) picking.t = setTimeout(() => { el.hidden = true; }, 2 * 60e3);
}
const uploading = () => queue.some(r => !["Done", "Failed", "Gone"].includes(r.state));
function tick() {
  if (!preparing && queue.some(r => r.state === "Waiting")) prepareNext();
  const need = queue.filter(r => r.state === "Ready" && !r.url);
  const stillPreparing = queue.some(r => r.state === "Waiting" || r.state === "Preparing" || r.state === "Converting to JPEG");
  const idle = active < PARALLEL && !queue.some(r => r.url && r.state === "Ready");
  if (!urlBusy && need.length) {
    if (need.length >= 8 || !stillPreparing) getUrls(need.slice(0, 16));
    else if (idle && !urlWait) urlWait = setTimeout(() => { urlWait = 0; if (!urlBusy) { const n = queue.filter(r => r.state === "Ready" && !r.url); if (n.length) getUrls(n.slice(0, 16)); } }, 250);   // gather a few files per request
  }
  while (active < PARALLEL) { const r = queue.find(r => r.state === "Ready" && r.url); if (!r) break; send(r); }
  if (!uploading()) { releaseAwake(); flushSaves(); analyseSoon(); }
  drawStatus();
}
async function prepareNext() {
  preparing = true;
  const r = queue.find(r => r.state === "Waiting");
  try {
    r.state = "Preparing"; drawRow(r);
    const f = r.f; r.when = await takenAt(f);
    r.blob = f; r.name = f.name || "photo.jpg"; r.mime = mimeOf(f);
    if (r.mime.startsWith("image/") && isHeic(f)) {        // iPhone HEIC → JPEG at 97 % (looks identical)
      r.state = "Converting to JPEG"; drawRow(r);
      const out = await (await heic())({ blob: f, toType: "image/jpeg", quality: 0.97 });
      r.blob = Array.isArray(out) ? out[0] : out; r.name = r.name.replace(/\.hei[cf]$/i, "") + ".jpg"; r.mime = "image/jpeg";
    }
    if (!r.noThumb && r.mime.startsWith("image/") && window.createImageBitmap) {
      try { const b = await createImageBitmap(r.blob, { resizeWidth: 160, resizeQuality: "medium", imageOrientation: "from-image" }); const c = document.createElement("canvas"); c.width = b.width; c.height = b.height; c.getContext("2d").drawImage(b, 0, 0); r.thumb = c.toDataURL("image/jpeg", 0.7); } catch (e) {}
    }
    r.state = "Ready";
  } catch (e) { r.state = "Failed"; r.err = "Couldn’t read this file"; }
  preparing = false; drawQueueSoon(); tick();
}
async function getUrls(rows) {
  urlBusy = true;
  try {
    const { urls } = await api("startMany", { files: rows.map(r => ({ name: r.name, mime: r.mime, size: r.blob.size })) });
    rows.forEach((r, i) => { if (urls[i]) r.url = urls[i]; else { r.state = "Failed"; r.err = "Drive refused this file"; } });
  } catch (e) { rows.forEach(r => { r.state = "Failed"; r.err = e.message; }); }
  urlBusy = false; drawQueueSoon(); tick();
}
function put(url, blob, start, total, onp) {
  return new Promise((res, rej) => {
    const x = new XMLHttpRequest();
    x.open("PUT", url);
    x.setRequestHeader("Content-Range", "bytes " + start + "-" + (start + blob.size - 1) + "/" + total);
    x.upload.onprogress = e => onp(e.loaded);
    x.onload = () => res({ status: x.status, text: x.responseText });
    x.onerror = () => rej(new Error("network")); x.ontimeout = () => rej(new Error("timeout"));
    x.timeout = 10 * 60e3; x.send(blob);
  });
}
async function send(r) {
  active++; r.state = "Uploading"; drawRow(r);
  try {
    const blob = r.blob; let off = 0, id = null;
    while (off < blob.size && !id) {
      const end = Math.min(off + CHUNK, blob.size); let res, tries = 0;
      for (;;) {
        try { res = await put(r.url, blob.slice(off, end), off, blob.size, n => { r.p = (off + n) / blob.size; drawRow(r); }); if (res.status >= 500) throw new Error("server"); break; }
        catch (e) { if (++tries > 4) throw new Error("Upload kept failing. Check your connection and tap Retry."); await sleep(2000 * tries); }
      }
      if (res.status === 308) off = end;
      else if (res.status === 200 || res.status === 201) id = JSON.parse(res.text).id;
      else throw new Error("Drive said " + res.status);
    }
    r.state = "Done"; r.p = 1; r.id = id;
    S.local.set(id, r.blob);
    if (r.thumb) { thumbMem.set(id + "@400", r.thumb); }
    S.items = [{ id, name: r.name, mime: r.mime, size: r.blob.size, uploadedAt: new Date().toISOString(), uploader: S.who, category: "", faces: [], takenAt: r.when, ver: 0 }].concat(S.items.filter(x => x.id !== id));
    const vid = r.mime.startsWith("video/");
    if (vid) S.items[0].ver = VER;   // videos: no sorting or faces, they live in the Videos album / Drive folder
    queueSave({ id, uploader: S.who, takenAt: r.when, ver: vid ? VER : 0 });
    drawAlbumsSoon();
  } catch (e) { r.state = "Failed"; r.err = e.message; r.url = null; }
  active--; drawQueueSoon(); tick();
}
async function holdAwake() { try { if (!wake && navigator.wakeLock) wake = await navigator.wakeLock.request("screen"); } catch (e) {} }
function releaseAwake() { try { wake && wake.release(); } catch (e) {} wake = null; }
addEventListener("beforeunload", e => { if (uploading() || saves.size) { e.preventDefault(); e.returnValue = ""; } });

/* ================= sorting + faces, after uploads (any device can finish the job) ================= */
let analysing = false, analyseTimer = 0;
function analyseSoon() { clearTimeout(analyseTimer); analyseTimer = setTimeout(analyse, 400); }
const pending = () => S.items.filter(it => (Number(it.ver) || 0) < VER && !S.tried.has(it.id) && !isVid(it));   // own uploads first; leftovers too, so any open phone finishes the job (GitHub worker is the backup)
const waiting = () => S.items.filter(it => (Number(it.ver) || 0) < VER && !isVid(it)).length;
async function analyse() {
  if (analysing || uploading() || !S.pin) return;
  analysing = true; drawStatus();
  try {
    const Vm = await vision();
    for (;;) {
      if (uploading() || !S.pin) break;              // uploads always go first
      const list = pending(); if (!list.length) break;
      const it = list.find(x => S.local.has(x.id)) || list[0];
      S.tried.add(it.id); drawStatus();
      try {
        let c = null, W = 0, H = 0;
        const blob = S.local.get(it.id);
        if (blob) [c, W, H] = await imageCanvas(blob, 1600);
        if (!c) { const u = await thumb(it.id, 1600); if (u) { const img = await loadImg(u); c = shrink(img, 1600); } }
        if (!c) continue;                              // e.g. Drive hasn't made a video preview yet: try next visit
        const category = it.category || await Vm.sort(c);
        const found = await Vm.faces(c);
        it.faces = found.map(f => ({ b: f.b.map(v => Math.round(v * 1000) / 1000), s: Math.round(f.s * 100) / 100, e: enc(f.e), g: "" }));
        assign(it);
        it.category = category; it.ver = VER;
        if (W) { it.width = W; it.height = H; }
        if (!thumbMem.has(it.id + "@400")) { const t = shrink(c, 400).toDataURL("image/jpeg", 0.8); thumbMem.set(it.id + "@400", t); idb.put(it.id + "@400", t); }
        S.local.delete(it.id);
        queueSave({ id: it.id, category, faces: it.faces, width: it.width || "", height: it.height || "", ver: VER });
        drawAlbumsSoon();
      } catch (e) { console.warn("analysis skipped", it.name, e); }
      await sleep(150);                               // keep the phone responsive
    }
  } catch (e) { console.warn("vision unavailable", e); }
  analysing = false; await flushSaves(); drawStatus(); drawAlbums();
}

/* ================= UI ================= */
function init() { root.innerHTML = `<div class="mem-in" id="memin"></div>`; drawLock(); }
function drawLock(msg) {
  $("#memin").innerHTML = `
    <form class="mem-lock card" id="memlock" autocomplete="off">
      <div class="mem-lock-ic" aria-hidden="true">🔒</div>
      <h3>Enter the trip passcode</h3>
      <p class="mut">Photos stay private in our Google Drive. Only people with the passcode can see or add them.</p>
      <div class="mem-pinrow"><input id="mempin" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="12" placeholder="••••" aria-label="Trip passcode" required><button class="btn primary" type="submit">Unlock</button></div>
      <p class="mem-err" id="memerr" role="alert">${esc(msg || "")}</p>
    </form>`;
  $("#memlock").onsubmit = async e => {
    e.preventDefault();
    const b = $("#memlock button"); b.disabled = true; b.textContent = "Checking…";
    S.pin = $("#mempin").value.trim();
    try { const r = await api("ping"); if (!(r.v >= 2)) return drawUpdate(); unlocked(); }
    catch (err) { S.pin = ""; drawLock(/passcode/i.test(err.message) ? "That’s not the passcode." : err.message); }
  };
}
function drawUpdate() {
  $("#memin").innerHTML = `<div class="mem-lock card"><div class="mem-lock-ic" aria-hidden="true">🛠️</div><h3>The photo server needs a 2-minute update</h3>
    <p class="mut">Yash: open the setup page, copy the new script into Apps Script, then Deploy → Manage deployments → ✏️ → New version → Deploy. The link stays the same.</p>
    <p><a class="btn primary" href="setup.html#update">Open the update steps</a></p></div>`;
}
function lock() { S.pin = ""; stopLive(); drawLock("Enter the passcode again."); }

function unlocked() {
  $("#memin").innerHTML = `
    <div class="mem-grid">
      <div class="mem-drop" id="memdrop">
        <label class="mem-pick">
          <input type="file" id="memfile" multiple accept="image/*,video/*,.heic,.heif">
          <span class="mem-pick-ic" aria-hidden="true">＋</span>
          <span class="mem-pick-t">Add photos &amp; videos</span>
          <span class="mem-pick-s">Pick as many as you like<span class="mem-desk"> · or drop files here</span></span>
        </label>
        <div class="mem-who-row"><label for="memname">Uploading as</label><input id="memname" maxlength="30" placeholder="Your name" value="${esc(S.who)}" autocomplete="given-name"></div>
        <p class="mem-note">Originals go to Drive at full quality, 4 at a time; videos go to the Videos folder. Keep this screen open only until the uploads finish. Sorting and face groups happen after that, on this phone or the next one that opens Photos.</p>
      </div>
      <div class="mem-q" id="memq" hidden></div>
      <p class="mem-picking" id="mempicking" hidden><span class="mem-spin"></span>Getting your files from the gallery… with hundreds of photos or big videos the phone can take a minute before uploads start.</p>
    </div>
    <div class="mem-bar">
      <div class="mem-tabs" role="tablist">
        <button role="tab" data-tab="moments">Moments</button><button role="tab" data-tab="people">People</button><button role="tab" data-tab="all">All</button>
      </div>
      <div class="mem-tools"><button class="mem-link" id="memrefresh">↻ Refresh</button><button class="mem-link" id="memlockbtn">Lock</button></div>
    </div>
    <p class="mem-status" id="memstatus" hidden></p>
    <div class="mem-feed" id="memfeed" hidden></div>
    <div id="memalbums" class="mem-albums"><p class="mut">Loading…</p></div>`;
  const inp = $("#memfile"), drop = $("#memdrop"), nm = $("#memname");
  nm.oninput = () => { S.who = nm.value.trim(); ls.set("goa26who", S.who); nm.classList.remove("need"); };
  inp.onclick = e => { if (!S.who) { e.preventDefault(); nm.classList.add("need"); nm.focus(); nm.placeholder = "Type your name first"; return; } inp._open = Date.now(); };
  const back = () => { if (inp._open && Date.now() - inp._open > 300) { inp._open = 0; setTimeout(() => { if (Date.now() - lastAdd > 3000 && (!inp.files || !inp.files.length)) picking(true); }, 350); } };
  addEventListener("focus", back); document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") back(); });
  inp.addEventListener("cancel", () => { inp._open = 0; picking(false); });
  inp.onchange = () => { addFiles(inp.files); inp.value = ""; };
  drop.ondragover = e => { e.preventDefault(); drop.classList.add("over"); };
  drop.ondragleave = () => drop.classList.remove("over");
  drop.ondrop = e => { e.preventDefault(); drop.classList.remove("over"); if (!S.who) { nm.classList.add("need"); nm.focus(); return; } addFiles(e.dataTransfer.files); };
  root.querySelectorAll("[data-tab]").forEach(b => b.onclick = () => { S.tab = b.dataset.tab; ls.set("goa26tab", S.tab); drawAlbums(); });
  $("#memrefresh").onclick = refresh;
  $("#memlockbtn").onclick = () => { if (!uploading()) lock(); };
  drawQueue(); refresh(); startLive();
}
async function refresh(silent) {
  const b = $("#memrefresh"); if (b && !silent) b.textContent = "↻ Loading…";
  try {
    await flushSaves();
    const l = await api("list");
    if (silent && busyUI()) { setTimeout(() => refresh(true), 5000); return; }   // don't redraw under your fingers
    const local = new Map(S.items.map(x => [x.id, x]));
    S.items = l.items.map(x => { const m = local.get(x.id); return m && (Number(m.ver) || 0) > (Number(x.ver) || 0) ? m : x; })
      .sort((a, c) => when(c) - when(a));
    S.meta = Object.assign({ names: {}, hidden: [], notSame: [] }, l.groups || {});
    S.lastList = Date.now();
    S.tried.clear(); buildGroups(); drawAlbums(); drawFeed(); analyseSoon();
  } catch (e) { if (!silent) { const a = $("#memalbums"); if (a) a.innerHTML = `<p class="mem-err">${esc(e.message)}</p>`; } }
  if (b && !silent) b.textContent = "↻ Refresh";
}
// someone is selecting photos or typing a name: wait before redrawing
const busyUI = () => !!(root.querySelector(".selecting") || (document.activeElement && root.contains(document.activeElement) && document.activeElement.matches("input")));

/* ================= live sync across phones + activity feed ================= */
let liveTimer = 0, polling = false;
S.rev = null; S.feed = []; S.seen = ls.get("goa26seen", 0); S.oldServer = false;
function startLive() {
  stopLive();
  const loop = async () => { await pollNow(); liveTimer = setTimeout(loop, document.visibilityState === "visible" ? (S.oldServer ? 30000 : 15000) : 60000); };
  liveTimer = setTimeout(loop, 1500);
}
function stopLive() { clearTimeout(liveTimer); liveTimer = 0; }
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && S.pin && liveTimer) pollNow(); });
async function pollNow() {
  if (polling || !S.pin || document.visibilityState !== "visible") return;
  polling = true;
  try {
    if (S.oldServer) { if (!uploading()) await refresh(true); return; }      // server not updated yet: just re-list
    const r = await api("poll", { rev: S.rev, feed: S.rev == null });
    const changed = S.rev != null && r.rev !== S.rev;
    if (r.feed) onFeed(r.feed, S.rev == null);
    S.rev = r.rev;
    if ((changed || Date.now() - (S.lastList || 0) > 120000) && !uploading()) await refresh(true);   // + a full check every 2 min for changes made straight in Drive
  } catch (e) { if (/Unknown action/i.test(e.message)) S.oldServer = true; }
  finally { polling = false; }
}
function onFeed(feed, first) {
  S.feed = feed;
  const fresh = feed.filter(ev => ev.t > S.seen && ev.dev !== DEV && (ev.k === "add" || ev.k === "drive"));
  if (!first && fresh.length) toast(fresh[0]);
  const newest = feed.reduce((m, ev) => Math.max(m, ev.t), S.seen);
  if (newest > S.seen) { S.seen = newest; ls.set("goa26seen", newest); }
  drawFeed();
}
const plural = (n, w) => n + " " + w + (n === 1 ? "" : "s");
function evText(ev) {
  const who = ev.dev === DEV ? "You" : ev.who || "Someone";
  if (ev.k === "add") { const its = evItems(ev), v = its.filter(isVid).length; return `<b>${esc(who)}</b> added ${v && v === its.length && its.length === ev.n ? plural(v, "video") : v ? plural(ev.n - v, "photo") + " & " + plural(v, "video") : plural(ev.n, "photo")}`; }
  if (ev.k === "del") return `<b>${esc(who)}</b> deleted ${plural(ev.n, "photo")}`;
  if (ev.k === "drive") return `${plural(ev.n, "photo")} added straight in <b>Google Drive</b>`;
  if (ev.k === "drivedel") return `${plural(ev.n, "photo")} removed in <b>Google Drive</b>`;
  return "";
}
function ago(t) { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? "just now" : m < 60 ? m + " min ago" : m < 1440 ? Math.round(m / 60) + " h ago" : new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short" }); }
const evItems = ev => (ev.ids || []).map(id => S.items.find(x => x.id === id)).filter(Boolean);
function drawFeed() {
  const box = $("#memfeed"); if (!box) return;
  const list = (S.feed || []).filter(ev => evText(ev)).slice(0, 4);
  box.hidden = !list.length; if (!list.length) return;
  box.innerHTML = `<p class="mem-feedhd">Recent activity</p>` + list.map((ev, i) => {
    const its = evItems(ev);
    return `<button class="mem-ev" data-ev="${i}" ${its.length ? "" : "disabled"}><span class="mem-evtx">${ev.k === "add" || ev.k === "drive" ? "📸" : "🗑"} ${evText(ev)}</span><span class="mem-evthumbs">${its.slice(0, 3).map(x => `<i data-id="${esc(x.id)}"></i>`).join("")}</span><small>${ago(ev.t)}</small></button>`;
  }).join("");
  box.querySelectorAll(".mem-evthumbs i").forEach(el => thumb(el.dataset.id).then(u => setBg(el, u)));
  box.querySelectorAll("[data-ev]").forEach(b => b.onclick = () => { const ev = list[+b.dataset.ev], its = evItems(ev); if (its.length) openAlbum(ev.k === "drive" ? "Added in Google Drive" : `${ev.dev === DEV ? "You" : ev.who} · ${ago(ev.t)}`, its); });
}
function toast(ev) {
  document.querySelectorAll(".mem-toast").forEach(t => t.remove());
  const t = document.createElement("div"); t.className = "mem-toast"; t.setAttribute("role", "status");
  t.innerHTML = `<span>📸 ${evText(ev)}</span><button class="mem-link" data-t="view">View</button><button class="mem-tx" aria-label="Dismiss">✕</button>`;
  document.body.appendChild(t);
  const close = () => { t.classList.add("out"); setTimeout(() => t.remove(), 300); };
  t.querySelector(".mem-tx").onclick = close;
  t.querySelector('[data-t="view"]').onclick = () => {
    close();
    const its = evItems(ev);
    if (its.length) openAlbum(`${ev.who} · ${ago(ev.t)}`, its); else document.getElementById("memories").scrollIntoView({ behavior: "smooth" });
  };
  setTimeout(close, 9000);
}

function drawStatus() {
  const el = $("#memstatus"); if (!el) return;
  const up = queue.filter(r => ["Waiting", "Preparing", "Converting to JPEG", "Ready", "Uploading"].includes(r.state)).length;
  const left = pending().length + (analysing ? 1 : 0);
  const bg = waiting();
  const t = up ? `⬆️ Uploading ${up} ${up > 1 ? "files" : "file"}… keep this screen open until it’s done.` : analysing && left ? `🔎 Sorting and finding faces · ${left} to go (if you close the site, the next phone that opens Photos finishes it)` : bg ? `✓ All uploaded. ${bg} ${bg > 1 ? "photos are" : "photo is"} waiting to be sorted; it finishes on any phone that opens Photos.` : "";
  el.hidden = !t; el.textContent = t;
}
let qTimer = 0;
function drawQueueSoon() { if (!qTimer) qTimer = setTimeout(() => { qTimer = 0; drawQueue(); }, 250); }
function drawQueue() {
  const q = $("#memq"); if (!q) return;
  clearTimeout(qTimer); qTimer = 0;
  const rows = queue.filter(r => r.state !== "Gone");
  q.hidden = !rows.length; drawStatus();
  if (!rows.length) return;
  if (Date.now() - lastAdd < 5000) picking(false);
  let done = 0, failed = 0, total = 0, sent = 0;
  for (const r of rows) { total += r.size || 0; sent += (r.state === "Done" ? 1 : r.p || 0) * (r.size || 0); if (r.state === "Done") done++; else if (r.state === "Failed") failed++; }
  const left = rows.length - done - failed, pct = total ? Math.floor(sent / total * 100) : 0;
  const show = rows.filter(r => r.state === "Failed").slice(0, 20)
    .concat(rows.filter(r => r.state === "Uploading"))
    .concat(rows.filter(r => ["Waiting", "Preparing", "Converting to JPEG", "Ready"].includes(r.state)).slice(0, 3))
    .concat(rows.filter(r => r.state === "Done").slice(-4).reverse());
  q.innerHTML = `<div class="mem-qhd"><b>${done} of ${rows.length} uploaded</b>${failed ? ` · <span class="bad">${failed} failed</span> <button class="mem-link" id="memretry">Retry</button>` : ""}${!left ? ` <button class="mem-link" id="memclear">Clear</button>` : ""}
      <div class="mem-qtotal"><div class="mem-bar2"><i id="memqpct" style="width:${pct}%"></i></div><span id="memqtx">${left ? `${pct}% · ${mb(total - sent)} to go` : "All done"}</span></div></div>` +
    show.map(r => `<div class="mem-qr" id="q${r.key}">
      <div class="mem-qt" ${r.thumb ? `style="background-image:url(${r.thumb})"` : ""}>${/^video/.test(mimeOf(r.f)) ? "<i>▶</i>" : r.thumb ? "" : "<i>🖼</i>"}</div>
      <div class="mem-qm"><b>${esc(r.f.name || "photo")}</b><span>${qText(r)}</span><div class="mem-bar2"><i style="width:${Math.round((r.state === "Done" ? 1 : r.p) * 100)}%"></i></div></div></div>`).join("") +
    (left > show.filter(r => r.state !== "Done" && r.state !== "Failed").length ? `<p class="mem-qmore">+ ${left - show.filter(r => r.state !== "Done" && r.state !== "Failed").length} more waiting</p>` : "");
  const rt = $("#memretry"); if (rt) rt.onclick = () => { queue.forEach(r => { if (r.state === "Failed") { r.state = r.blob ? "Ready" : "Waiting"; r.p = 0; r.err = ""; r.url = null; } }); holdAwake(); drawQueue(); tick(); };
  const cl = $("#memclear"); if (cl) cl.onclick = () => { queue.forEach(r => r.state = "Gone"); drawQueue(); };
}
const mb = n => n >= 1e9 ? (n / 1e9).toFixed(1) + " GB" : Math.max(0.1, n / 1e6).toFixed(n >= 1e8 ? 0 : 1) + " MB";
function qText(r) {
  if (r.state === "Uploading") return "Uploading " + Math.round(r.p * 100) + "%" + (r.size > 50e6 ? " of " + mb(r.size) : "");
  if (r.state === "Done") return "✓ Saved in Drive";
  if (r.state === "Failed") return `<span class="bad">✕ ${esc(r.err)}</span>`;
  if (r.state === "Ready") return "Queued";
  return r.state + "…";
}
function drawRow(r) {   // cheap: touch only this row if it's on screen; the summary refreshes a few times a second
  const el = document.getElementById("q" + r.key);
  if (el) { el.querySelector("span").innerHTML = qText(r); el.querySelector(".mem-bar2 i").style.width = Math.round((r.state === "Done" ? 1 : r.p) * 100) + "%"; }
  drawQueueSoon();
}

/* ---------- albums ---------- */
const when = it => Number(it.takenAt) || Date.parse(it.uploadedAt) || 0;
const isVid = it => /^video\//.test(it.mime);
const cover = list => list.find(x => !isVid(x)) || list[0];
let albumTimer = 0;
function drawAlbumsSoon() { clearTimeout(albumTimer); albumTimer = setTimeout(drawAlbums, uploading() ? 3000 : 700); }
function setBg(el, u) { if (el && u) { el.style.backgroundImage = `url(${u})`; el.classList.add("on"); } }
function drawAlbums() {
  const box = $("#memalbums"); if (!box) return;
  root.querySelectorAll("[data-tab]").forEach(b => b.setAttribute("aria-selected", b.dataset.tab === S.tab));
  drawStatus();
  if (!S.items.length) { box.innerHTML = `<div class="mem-empty"><b>No photos yet.</b><span>Add the first ones above. Albums appear as soon as they’re uploaded.</span></div>`; return; }
  if (S.tab === "all") {
    const wasSel = box.sel; if (box._bar) { box._bar.remove(); box._bar = null; } box.sel = null; box.classList.remove("selecting");
    box.innerHTML = `<div class="mem-allhd"><span>${S.items.length} ${S.items.length > 1 ? "photos & videos" : "item"}</span>${selBtn}</div>` + gridHTML(S.items);
    hookGrid(box, S.items, {}); hookSelectBtn(box, box); return;
  }
  if (box._bar) { box._bar.remove(); box._bar = null; box.sel = null; box.classList.remove("selecting"); }
  if (S.tab === "people") return drawPeople(box);
  const by = {}; S.items.forEach(it => { if (isVid(it)) return; const c = CATS[it.category] ? it.category : ""; (by[c] = by[c] || []).push(it); });
  const tiles = Object.keys(CATS).filter(c => by[c]).map(c => ({ key: "c:" + c, title: CATS[c][0], ic: CATS[c][1], list: by[c] }));
  const vids = S.items.filter(isVid); if (vids.length) tiles.push({ key: "v", title: "Videos", ic: "🎬", list: vids });
  box.innerHTML = `<div class="mem-tiles">${tiles.map(t => `<button class="mem-tile" data-k="${esc(t.key)}"><span class="mem-cov" data-id="${esc(cover(t.list).id)}"></span><span class="mem-cap"><b>${t.ic} ${esc(t.title)}</b><small>${t.list.length}</small></span></button>`).join("")}</div>`;
  box.querySelectorAll(".mem-cov").forEach(el => thumb(el.dataset.id).then(u => setBg(el, u)));
  box.querySelectorAll("[data-k]").forEach(b => b.onclick = () => { const t = tiles.find(t => t.key === b.dataset.k); if (t) openAlbum(t.title, t.list); });
}

/* ---------- people ---------- */
function faceTile(x) {   // photo circle opens the person; the name is edited right here, in place
  return `<div class="mem-person${x.name ? "" : " unnamed"}" data-gid="${esc(x.g.id)}">
    <button class="mem-pface" data-g="${esc(x.g.id)}" aria-label="See photos of ${esc(x.name || "this person")}"><span class="mem-face" data-face="${esc(x.g.id)}"></span></button>
    <button class="mem-pname" data-edit="${esc(x.g.id)}" title="${x.name ? "Rename" : "Add a name"}">${esc(x.name || "Add a name")}${x.name ? ' <i aria-hidden="true">✎</i>' : ""}</button>
    <small>${x.count} ${x.count > 1 ? "photos" : "photo"}</small></div>`;
}
/* name / rename a person; the same name as someone else = the same person, so they merge */
async function setName(gid, n) {
  n = (n || "").trim().replace(/\s+/g, " ").slice(0, 30);
  const same = n && Object.entries(S.meta.names || {}).find(([id, v]) => id !== gid && v.toLowerCase() === n.toLowerCase() && G.has(id));
  if (same) moveFaces(same[0], gid);
  if (n) S.meta.names[gid] = n; else delete S.meta.names[gid];
  await flushSaves(); await saveMeta();
}
function editName(btn) {
  const gid = btn.dataset.edit, cur = nameOf(gid);
  const f = document.createElement("form"); f.className = "mem-inl"; f.autocomplete = "off";
  f.innerHTML = `<input name="n" maxlength="30" placeholder="Name" value="${esc(cur)}" aria-label="Name" enterkeyhint="done"><button type="submit" aria-label="Save">✓</button>`;
  btn.replaceWith(f);
  const inp = f.n; inp.focus(); inp.select();
  let done = false;
  const finish = async save => {
    if (done) return; done = true;
    if (save && inp.value.trim() !== cur) {
      f.classList.add("saving"); inp.disabled = true;
      try { await setName(gid, inp.value); } catch (err) { alert(err.message); }
    }
    drawAlbums();
  };
  f.onsubmit = e => { e.preventDefault(); finish(true); };
  inp.onkeydown = e => { if (e.key === "Escape") { e.preventDefault(); finish(false); } };
  inp.onblur = () => setTimeout(() => { if (!f.contains(document.activeElement)) finish(true); }, 150);
}
function drawPeople(box) {
  const all = groupList(), vis = all.filter(x => !x.hidden), hid = all.filter(x => x.hidden);
  const main = vis.filter(x => x.name || x.count >= 2), more = vis.filter(x => !(x.name || x.count >= 2));
  const sug = suggestion(), work = waiting() || analysing;
  let h = "";
  if (sug) h += `<div class="mem-same"><div class="mem-faces"><span class="mem-face" data-face="${esc(sug[0].g.id)}"></span><span class="mem-face" data-face="${esc(sug[1].g.id)}"></span></div>
      <div class="mem-sametx"><b>Same person?</b><span>${esc(sug[0].name || "Unnamed")} · ${esc(sug[1].name || "Unnamed")}</span></div>
      <div class="mem-sameacts"><button class="btn primary" id="memyes">Yes, merge</button><button class="mem-link" id="memno">No</button></div></div>`;
  if (!all.length) h += `<div class="mem-empty"><b>${work ? "Finding faces…" : "No faces yet."}</b><span>${work ? "People appear here as photos get sorted." : "Faces in your photos are grouped by person here automatically. Naming them is up to you."}</span></div>`;
  else h += `<p class="mem-hint">Faces are grouped automatically. Tap a face to see their photos${main.some(x => !x.name) ? ", or tap “Add a name” to name them (optional)" : ""}.</p>
    <div class="mem-people">${main.map(faceTile).join("")}</div>
    ${more.length ? `<button class="mem-link mem-more-btn" id="memmore">${S.showMore ? "Hide" : "Show"} ${more.length} more ${more.length > 1 ? "people" : "person"} (1 photo each)</button>${S.showMore ? `<div class="mem-people">${more.map(faceTile).join("")}</div>` : ""}` : ""}
    ${hid.length ? `<button class="mem-link mem-more-btn" id="memhid">${S.showHidden ? "Close" : "Show"} hidden (${hid.length})</button>${S.showHidden ? `<div class="mem-people dim">${hid.map(faceTile).join("")}</div>` : ""}` : ""}`;
  box.innerHTML = h;
  box.querySelectorAll("[data-face]").forEach(el => groupFace(el.dataset.face).then(u => setBg(el, u)));
  box.querySelectorAll("[data-g]").forEach(b => b.onclick = () => openPerson(b.dataset.g));
  box.querySelectorAll("[data-edit]").forEach(b => b.onclick = () => editName(b));
  const mo = $("#memmore"); if (mo) mo.onclick = () => { S.showMore = !S.showMore; drawAlbums(); };
  const hi = $("#memhid"); if (hi) hi.onclick = () => { S.showHidden = !S.showHidden; drawAlbums(); };
  if (sug) {
    $("#memyes").onclick = async e => { e.target.disabled = true; e.target.textContent = "Merging…"; try { await merge(sug[0].g.id, sug[1].g.id); } catch (err) { alert(err.message); } drawAlbums(); };
    $("#memno").onclick = async () => { (S.meta.notSame = S.meta.notSame || []).push([sug[0].g.id, sug[1].g.id]); drawAlbums(); saveMeta().catch(() => {}); };
  }
}
const crops = new Map();
async function groupFace(gid) {
  const g = G.get(gid); if (!g) return null;
  const best = g.faces.slice().sort((a, b) => b.it.faces[b.i].b[2] - a.it.faces[a.i].b[2])[0];
  return best ? faceCrop(best.it, best.i) : null;
}
async function faceCrop(it, i) {
  const k = it.id + ":" + i; if (crops.has(k)) return crops.get(k);
  const f = it.faces[i];
  const u = (f.b[2] < 0.12 && await thumb(it.id, 1600)) || await thumb(it.id, 400); if (!u) return null;
  const img = await loadImg(u), W = img.naturalWidth, H = img.naturalHeight, b = f.b;
  const s = Math.max(b[2] * W, b[3] * H) * 1.5, cx = (b[0] + b[2] / 2) * W, cy = (b[1] + b[3] / 2) * H;
  const c = document.createElement("canvas"); c.width = c.height = 160;
  c.getContext("2d").drawImage(img, cx - s / 2, cy - s / 2, s, s, 0, 0, 160, 160);
  const d = c.toDataURL("image/jpeg", 0.85); crops.set(k, d); return d;
}

/* ---------- grids + overlays ---------- */
function dayLabel(t) { if (!t) return "Undated"; return new Date(t).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }); }
function gridHTML(list) {
  let last = null, h = "";
  for (const it of list) {
    const d = dayLabel(when(it));
    if (d !== last) { if (last !== null) h += "</div>"; h += `<h4 class="mem-day">${esc(d)}</h4><div class="mem-photos">`; last = d; }
    h += `<button class="mem-ph" data-id="${esc(it.id)}" aria-label="${esc(it.name)}">${isVid(it) ? "<i>▶</i>" : ""}</button>`;
  }
  return h + (last !== null ? "</div>" : "");
}
function hookGrid(box, list, ctx = {}) {
  box._io && box._io.disconnect();
  const io = box._io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { io.unobserve(e.target); thumb(e.target.dataset.id).then(u => setBg(e.target, u)); } }), { rootMargin: "300px" });
  box._list = list; box._ctx = ctx;
  box.querySelectorAll(".mem-ph").forEach(el => {
    io.observe(el);
    if (box.sel && box.sel.has(el.dataset.id)) el.classList.add("sel");
    let t = 0, long = false;
    el.onpointerdown = () => { long = false; clearTimeout(t); t = setTimeout(() => { long = true; if (!box.sel) startSelect(box); toggleSel(box, el); if (navigator.vibrate) navigator.vibrate(15); }, 520); };
    el.onpointerup = el.onpointerleave = el.onpointercancel = () => clearTimeout(t);
    el.oncontextmenu = e => e.preventDefault();
    el.onclick = () => {
      if (long) { long = false; return; }
      if (box.sel) toggleSel(box, el);
      else openViewer(list, list.findIndex(x => x.id === el.dataset.id), ctx);
    };
  });
}

/* ---------- delete: instant on screen, then Drive in the background (many at once) ---------- */
let delPending = 0, delFailed = [];
async function deleteItems(ids) {
  const set = new Set(ids), gone = S.items.filter(x => set.has(x.id));
  S.items = S.items.filter(x => !set.has(x.id)); buildGroups(); drawAlbums();
  delPending += ids.length; delToast();
  const failed = [];
  for (let i = 0; i < ids.length; i += 50) {
    const chunk = ids.slice(i, i + 50);
    let ok = false;
    if (!S.noDeleteMany) {
      try { const r = await api("deleteMany", { ids: chunk, who: S.who, dev: DEV }); (r.failed || []).forEach(id => failed.push(id)); ok = true; }
      catch (e) { if (/Unknown action/i.test(e.message)) S.noDeleteMany = true; else { chunk.forEach(id => failed.push(id)); ok = true; } }
    }
    if (!ok) {                       // older server: one by one, 6 at a time
      const work = chunk.slice();
      await Promise.all([1, 2, 3, 4, 5, 6].map(async () => { while (work.length) { const id = work.shift(); try { await api("delete", { id, who: S.who, dev: DEV }); } catch (e) { failed.push(id); } } }));
    }
    delPending -= chunk.length; delToast();
  }
  if (failed.length) {               // put back what couldn't be deleted
    const back = new Set(failed);
    S.items = S.items.concat(gone.filter(x => back.has(x.id))).sort((a, c) => when(c) - when(a)); buildGroups(); drawAlbums();
    alert(`${failed.length} couldn’t be deleted. Check your connection and try again.`);
  }
}
function delToast() {
  let t = document.querySelector(".mem-deltoast");
  if (!delPending) { if (t) { t.textContent = "✓ Deleted · moved to the Google Drive bin"; setTimeout(() => t.remove(), 2500); } return; }
  if (!t) { t = document.createElement("div"); t.className = "mem-toast mem-deltoast"; t.setAttribute("role", "status"); document.body.appendChild(t); }
  t.textContent = `🗑 Deleting ${delPending}… you can keep browsing`;
}

/* ---------- select many photos → delete / "not this person" (stays on the same page) ---------- */
function startSelect(box) {
  box.sel = new Set(); box.classList.add("selecting");
  const ctx = box._ctx || {}, host = box.closest(".mem-ov") || document.body;
  const bar = document.createElement("div"); bar.className = "mem-selbar" + (host === document.body ? " page" : ""); box._bar = bar;
  bar.innerHTML = `<button class="mem-link" data-s="cancel">Cancel</button><b data-s="n">Tap photos to select</b>
    <button class="mem-link" data-s="all">Select all</button>
    ${ctx.gid ? `<button class="mem-link" data-s="notme" disabled>Not ${esc(nameOf(ctx.gid) || "this person")}</button>` : ""}
    <button class="btn mem-del" data-s="del" disabled>🗑 Delete</button>`;
  host.appendChild(bar);
  bar.onclick = async e => {
    const k = (e.target.closest("[data-s]") || {}).dataset?.s; if (!k) return;
    if (k === "cancel") return stopSelect(box);
    if (k === "all") { const all = box.sel.size < box._list.length; box.querySelectorAll(".mem-ph").forEach(el => { el.classList.toggle("sel", all); all ? box.sel.add(el.dataset.id) : box.sel.delete(el.dataset.id); }); return selCount(box); }
    const ids = [...box.sel]; if (!ids.length) return;
    if (k === "notme") {
      ids.forEach(id => { const it = S.items.find(x => x.id === id); if (!it) return; const fresh = "g" + Math.random().toString(36).slice(2, 10); it.faces.forEach(f => { if (f.g === ctx.gid) f.g = fresh; }); (S.meta.notSame = S.meta.notSame || []).push([ctx.gid, fresh]); queueSave({ id, faces: it.faces }); });
      buildGroups(); flushSaves(); saveMeta().catch(() => {});
      stopSelect(box); return after(box);
    }
    if (k === "del") {
      const n = ids.length;
      if (!confirm(`Delete ${n} ${n > 1 ? "items" : "item"}?\nThey’re removed from the website and moved to the Google Drive bin (you can restore them from there for 30 days).`)) return;
      stopSelect(box);
      deleteItems(ids);            // gone from the screen now; Drive catches up in the background
      after(box);
    }
  };
  selCount(box);
}
function toggleSel(box, el) { const id = el.dataset.id; if (box.sel.has(id)) { box.sel.delete(id); el.classList.remove("sel"); } else { box.sel.add(id); el.classList.add("sel"); } selCount(box); }
function selCount(box) {
  const n = box.sel.size, bar = box._bar; if (!bar) return;
  bar.querySelector('[data-s="n"]').textContent = n ? `${n} selected` : "Tap photos to select";
  bar.querySelectorAll('[data-s="del"],[data-s="notme"]').forEach(b => b.disabled = !n);
  bar.querySelector('[data-s="all"]').textContent = n < box._list.length ? "Select all" : "Clear";
}
function stopSelect(box) { box.sel = null; box.classList.remove("selecting"); box.querySelectorAll(".mem-ph.sel").forEach(el => el.classList.remove("sel")); box._bar && box._bar.remove(); box._bar = null; }
function after(box) { const c = box._ctx || {}; if (c.redraw) c.redraw(); drawAlbums(); }
const selBtn = `<button class="mem-link mem-selbtn" data-select>Select</button>`;
function hookSelectBtn(scope, box) { const b = scope.querySelector("[data-select]"); if (b) b.onclick = () => box.sel ? stopSelect(box) : startSelect(box); }
function overlay(cls) {
  const o = document.createElement("div"); o.className = "mem-ov " + cls; o.setAttribute("role", "dialog"); o.setAttribute("aria-modal", "true"); o.tabIndex = -1;
  document.body.appendChild(o); document.documentElement.classList.add("mem-noscroll");
  o.close = () => { o.remove(); if (!document.querySelector(".mem-ov")) document.documentElement.classList.remove("mem-noscroll"); };
  return o;
}
// keys go to the top-most overlay, wherever focus is
document.addEventListener("keydown", e => {
  const all = document.querySelectorAll(".mem-ov"), o = all[all.length - 1];
  if (!o || (e.target.closest && e.target.closest("input,select,textarea"))) return;
  const body = o.querySelector(".mem-ovbody");
  if (e.key === "Escape") { if (body && body.sel) stopSelect(body); else o.close(); }
  else if (o.onkey) o.onkey(e);
});
function openAlbum(title, list) {
  const o = overlay("mem-album");
  const draw = () => {
    list = list.filter(x => S.items.some(y => y.id === x.id));
    if (!list.length) { o.close(); return; }
    o.innerHTML = `<div class="mem-ovhd"><button class="x" aria-label="Back">←</button><b>${esc(title)}</b><span>${list.length}</span>${selBtn}</div><div class="mem-ovbody">${gridHTML(list)}</div>`;
    o.querySelector(".x").onclick = o.close;
    const body = o.querySelector(".mem-ovbody");
    hookGrid(body, list, { redraw: draw }); hookSelectBtn(o, body);
  };
  draw(); o.focus();
}
function openPerson(gid) {
  const o = overlay("mem-album");
  const draw = () => {
    const g = G.get(gid);
    if (!g) { o.close(); drawAlbums(); return; }
    const list = S.items.filter(it => g.items.has(it.id)), name = nameOf(gid), hidden = isHidden(gid);
    o.innerHTML = `<div class="mem-ovhd"><button class="x" aria-label="Back">←</button><span class="mem-face sm" data-face="${esc(gid)}"></span><b>${esc(name || "Unnamed person")}</b><span>${list.length}</span>${selBtn}</div>
      <div class="mem-pacts">
        <form class="mem-nameform" autocomplete="off"><input name="n" maxlength="30" placeholder="${name ? "Rename" : "Add a name (optional)"}" value="${esc(name)}" aria-label="Name"><button class="btn primary" type="submit">Save</button></form>
        <button class="mem-link" data-a="hide">${hidden ? "Unhide this person" : "Hide this person"}</button>
      </div>
      <div class="mem-ovbody">${gridHTML(list)}</div>`;
    o.querySelector(".x").onclick = () => { o.close(); drawAlbums(); };
    groupFace(gid).then(u => setBg(o.querySelector("[data-face]"), u));
    o.querySelector("form").onsubmit = async e => {
      e.preventDefault();
      const btn = e.target.querySelector("button"); btn.disabled = true; btn.textContent = "Saving…";
      try { await setName(gid, e.target.n.value); } catch (err) { alert(err.message); }
      draw();
    };
    o.querySelector('[data-a="hide"]').onclick = async () => {
      S.meta.hidden = hidden ? S.meta.hidden.filter(x => x !== gid) : (S.meta.hidden || []).concat(gid);
      saveMeta().catch(() => {}); o.close(); drawAlbums();
    };
    const body = o.querySelector(".mem-ovbody");
    hookGrid(body, list, { gid, redraw: draw }); hookSelectBtn(o, body);
  };
  draw(); o.focus();
}

/* ---------- viewer ---------- */
function openViewer(list, i, ctx) {
  const o = overlay("mem-view");
  let at = i, x0 = null;
  const show = async () => {
    const it = list[at]; if (!it) return o.close();
    const named = [...new Set((it.faces || []).filter(okFace).map(f => f.g))].filter(id => nameOf(id) && !isHidden(id));
    o.innerHTML = `
      <div class="mem-vhd"><button class="x" data-a="close" aria-label="Close">✕</button><span>${at + 1} / ${list.length}</span><span class="mem-vby">${esc(it.uploader ? "by " + it.uploader : "")} · ${esc(dayLabel(when(it)))}</span></div>
      <div class="mem-stage">${isVid(it) ? `<div class="mem-vload">Loading video…</div>` : `<img alt="${esc(it.name)}" class="mem-big">`}
        ${at > 0 ? `<button class="mem-nav prev" data-a="prev" aria-label="Previous">‹</button>` : ""}${at < list.length - 1 ? `<button class="mem-nav next" data-a="next" aria-label="Next">›</button>` : ""}</div>
      <div class="mem-vft">
        <label class="mem-sel">Album <select data-a="cat">${Object.keys(CATS).map(c => `<option value="${c}" ${(it.category || "") === c ? "selected" : ""}>${CATS[c][1]} ${CATS[c][0]}</option>`).join("")}</select></label>
        <div class="mem-tags">${named.map(id => `<button class="mem-tag" data-p="${esc(id)}">${esc(nameOf(id))}</button>`).join("")}</div>
        <div class="mem-acts">${ctx && ctx.gid ? `<button class="mem-link" data-a="notme">Not ${esc(nameOf(ctx.gid) || "this person")}</button>` : ""}<button class="mem-link" data-a="orig">⬇ Original</button><button class="mem-link bad" data-a="del">🗑 Delete</button></div>
      </div>`;
    const big = o.querySelector(".mem-big");
    if (big) {
      const lo = await thumb(it.id, 400); if (lo && list[at] === it) big.src = lo;
      const hi = await thumb(it.id, 1600); if (hi && list[at] === it) big.src = hi;
    } else {
      try { const r = await api("full", { id: it.id }); if (list[at] === it) o.querySelector(".mem-vload").outerHTML = `<iframe class="mem-vid" src="${esc(r.videoUrl)}" allow="autoplay; fullscreen" title="Video"></iframe>`; }
      catch (e) { const v = o.querySelector(".mem-vload"); if (v) v.textContent = e.message; }
    }
  };
  const go = d => { const n = at + d; if (n >= 0 && n < list.length) { at = n; show(); } };
  o.onclick = async e => {
    const p = e.target.closest("[data-p]"); if (p) { o.close(); openPerson(p.dataset.p); return; }
    const a = e.target.closest("[data-a]"); if (!a) return;
    const k = a.dataset.a, it = list[at];
    if (k === "close") o.close();
    if (k === "prev") go(-1);
    if (k === "next") go(1);
    if (k === "orig") {
      a.textContent = "Preparing…";
      try {
        const r = await api("full", { id: it.id });
        if (r.videoUrl) open(r.videoUrl.replace("/preview", "/view"), "_blank", "noopener");
        else { const l = document.createElement("a"); l.href = r.data; l.download = r.name || it.name; document.body.appendChild(l); l.click(); l.remove(); }
        a.textContent = "⬇ Original";
      } catch (err) { a.textContent = err.message; }
    }
    if (k === "notme") {               // this photo isn't that person: its face becomes its own group
      const fresh = "g" + Math.random().toString(36).slice(2, 10);
      it.faces.forEach(f => { if (f.g === ctx.gid) f.g = fresh; });
      (S.meta.notSame = S.meta.notSame || []).push([ctx.gid, fresh]);
      buildGroups(); queueSave({ id: it.id, faces: it.faces }); flushSaves(); saveMeta().catch(() => {});
      list.splice(at, 1); ctx.redraw && ctx.redraw(); drawAlbumsSoon();
      if (!list.length) o.close(); else { at = Math.min(at, list.length - 1); show(); }
    }
    if (k === "del" && confirm("Delete this " + (isVid(it) ? "video" : "photo") + "?\nIt’s removed from the website and moved to the Google Drive bin (you can restore it from there for 30 days).")) {
      deleteItems([it.id]);
      list.splice(at, 1); ctx && ctx.redraw && ctx.redraw(); drawAlbums();
      if (!list.length) o.close(); else { at = Math.min(at, list.length - 1); show(); }
    }
  };
  o.onchange = e => {
    if (e.target.dataset.a !== "cat") return;
    const it = list[at]; it.category = e.target.value; drawAlbumsSoon();
    queueSave({ id: it.id, category: it.category }); flushSaves();
  };
  o.onkey = e => { if (e.key === "ArrowLeft") go(-1); if (e.key === "ArrowRight") go(1); };
  o.addEventListener("touchstart", e => { x0 = e.touches[0].clientX; }, { passive: true });
  o.addEventListener("touchend", e => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; x0 = null; if (Math.abs(dx) > 60) go(dx < 0 ? 1 : -1); });
  show(); o.focus();
}

setInterval(() => { if (S.pin) drawFeed(); }, 60000);
if (root) init();   // last, so everything above is defined
