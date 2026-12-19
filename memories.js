/* Goa '26 · Memories
   Photos + videos go from your phone/laptop straight into our Google Drive folder "Goa_2026"
   (through our own Apps Script, see apps-script/Code.gs). Sorting happens on your device:
   - moments (beach, sunset, party, food, road trip...) with MobileCLIP-S0 (self-hosted, vendor/models)
   - faces with face-api (self-hosted, vendor/face): you name a face once, then it's recognised.
   The passcode is never in this code: you type it, the script checks it, and it is kept only
   until the page is closed or reloaded (it is asked again every time). */

const API = "https://script.google.com/macros/s/AKfycbyIGe7E2uRRIo4_Q9rZVqnwXP5zpkMr82ioGO0jcp3sr_cbNQytbUjKDyb0u9KQfs1-/exec";
const HERE = new URL(".", import.meta.url).href;
const TF_URL = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1";
const CATS = {
  beach: ["Beaches", "🏖️"], sunset: ["Sunsets", "🌅"], party: ["Nights out", "🪩"], food: ["Food & drinks", "🍽️"],
  car: ["Road trips", "🚗"], pool: ["Pool time", "🏊"], friends: ["The squad", "🤳"], places: ["Places", "⛪"], "": ["Unsorted", "🗂️"]
};
const MATCH = 0.45;      // same person (face-api euclidean distance)
const SUGGEST = 0.56;    // "is this …?" suggestion
const GROUP = 0.42;      // group unknown faces together
const MIN_FACE = 0.035;  // ignore tiny background faces (fraction of the photo width)
const CHUNK = 8 * 1024 * 1024; // multiple of 256 KB (Drive resumable upload rule)

const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ls = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
  del(k) { try { localStorage.removeItem(k); } catch (e) {} }
};

const S = {
  pin: "", who: ls.get("goa26who", ""), items: ls.get("goa26mem", []), people: [],
  ignore: new Set(ls.get("goa26ignore", [])), tab: ls.get("goa26tab", "moments"), busy: 0, crops: new Map(), skipped: new Set()
};
const root = $("#mem");
ls.del("goa26pin");   // forget a passcode saved by the older version of this page

/* ================= server ================= */
async function api(action, body = {}) {
  const r = await fetch(API, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(Object.assign({}, body, { action, pin: S.pin })) });
  let j; try { j = await r.json(); } catch (e) { throw new Error("The photo server didn’t answer. Try again."); }
  if (!j.ok) { if (/passcode/i.test(j.error || "") && action !== "ping") lock(); throw new Error(j.error || "Something went wrong"); }
  return j;
}

/* thumbnails: private Drive thumbnails via the script, cached in IndexedDB */
const idb = (() => {
  let dbp;
  const db = () => dbp || (dbp = new Promise((res, rej) => { const o = indexedDB.open("goa26-mem", 1); o.onupgradeneeded = () => o.result.createObjectStore("t"); o.onsuccess = () => res(o.result); o.onerror = () => rej(o.error); }));
  const tx = (m, f) => db().then(d => new Promise((res, rej) => { const t = d.transaction("t", m), q = f(t.objectStore("t")); t.oncomplete = () => res(q && q.result); t.onerror = () => rej(t.error); }));
  return { get: k => tx("readonly", s => s.get(k)).catch(() => null), put: (k, v) => tx("readwrite", s => s.put(v, k)).catch(() => {}) };
})();
const thumbMem = new Map(), thumbWait = new Map();
let active = 0; const waiting = [];
function slot() { return new Promise(r => { if (active < 4) { active++; r(); } else waiting.push(r); }); }
function free() { const n = waiting.shift(); if (n) n(); else active--; }
async function thumb(id, size = 400) {
  const k = id + "@" + size;
  if (thumbMem.has(k)) return thumbMem.get(k);
  if (thumbWait.has(k)) return thumbWait.get(k);
  const p = (async () => {
    let v = await idb.get(k);
    if (!v && size !== 400 && size <= 400) v = await idb.get(id + "@400");
    if (!v) {
      await slot();
      try { v = (await api("thumb", { id, size })).data; } catch (e) { v = null; } finally { free(); }
      if (v) idb.put(k, v);
    }
    if (v) thumbMem.set(k, v);
    thumbWait.delete(k);
    return v;
  })();
  thumbWait.set(k, p);
  return p;
}
const loadImg = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });

/* ================= faces: compact storage + matching ================= */
function enc8(d) { let s = ""; for (let i = 0; i < 128; i++) s += String.fromCharCode((Math.max(-127, Math.min(127, Math.round(d[i] * 300))) + 256) & 255); return btoa(s); }
function dec8(s) {
  if (Array.isArray(s)) return Float32Array.from(s);
  const b = atob(s), f = new Float32Array(128);
  for (let i = 0; i < 128; i++) { const v = b.charCodeAt(i); f[i] = (v > 127 ? v - 256 : v) / 300; }
  return f;
}
const decCache = new Map();
const vec = s => { if (typeof s !== "string") return dec8(s); let v = decCache.get(s); if (!v) { v = dec8(s); decCache.set(s, v); } return v; };
function dist(a, b) { let t = 0; for (let i = 0; i < 128; i++) { const x = a[i] - b[i]; t += x * x; } return Math.sqrt(t); }
function personDist(p, d) { let m = 9; for (const q of p.descriptors || []) m = Math.min(m, dist(vec(q), d)); return m; }
function closest(d, names) {
  let best = null, bd = 9;
  for (const p of S.people) { if (names && !names.includes(p.name)) continue; const x = personDist(p, d); if (x < bd) { bd = x; best = p.name; } }
  return [best, bd];
}
/* which face in a photo is which of its tagged people (greedy, one name per face) */
function faceNames(it) {
  const faces = it.faces || [], names = it.people || [], out = new Array(faces.length).fill(null);
  if (!faces.length || !names.length) return out;
  const pairs = [];
  faces.forEach((f, i) => { const d = vec(f.d); S.people.forEach(p => { if (names.includes(p.name)) { const x = personDist(p, d); if (x < 0.62) pairs.push([x, i, p.name]); } }); });
  pairs.sort((a, b) => a[0] - b[0]);
  const used = new Set();
  for (const [, i, n] of pairs) if (out[i] == null && !used.has(n)) { out[i] = n; used.add(n); }
  return out;
}
/* auto-tag a fresh photo with people we already know */
function autoNames(faces) {
  const pairs = [];
  faces.forEach((f, i) => { const d = vec(f.d); S.people.forEach(p => { const x = personDist(p, d); if (x < MATCH) pairs.push([x, i, p.name]); }); });
  pairs.sort((a, b) => a[0] - b[0]);
  const fi = new Set(), used = new Set(), names = [];
  for (const [, i, n] of pairs) if (!fi.has(i) && !used.has(n)) { fi.add(i); used.add(n); names.push(n); }
  return names;
}
/* faces nobody has named yet, grouped so you name a person once */
function unknownGroups() {
  const groups = [];
  for (const it of S.items) {
    const fn = faceNames(it);
    (it.faces || []).forEach((f, i) => {
      const key = it.id + ":" + i;
      if (fn[i] || S.ignore.has(key) || (f.b && f.b[2] < MIN_FACE)) return;
      const d = vec(f.d);
      let g = groups.find(g => g.ids.indexOf(it.id) < 0 && g.faces.some(x => dist(x.v, d) < GROUP));
      if (!g) { g = { faces: [], ids: [] }; groups.push(g); }
      g.faces.push({ it, i, key, f, v: d }); g.ids.push(it.id);
    });
  }
  groups.forEach(g => { const [n, x] = closest(g.faces[0].v); g.guess = x < SUGGEST ? n : null; });
  return groups.filter(g => !g.faces.every(x => S.skipped.has(x.key))).sort((a, b) => b.faces.length - a.faces.length);
}

/* ================= on-device models (loaded on first upload) ================= */
let clipP, faceP, heicP;
const loadScript = src => new Promise((res, rej) => { const s = document.createElement("script"); s.src = src; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
function clip() {
  return clipP || (clipP = (async () => {
    const T = await import(TF_URL);
    T.env.allowRemoteModels = false; T.env.allowLocalModels = true; T.env.localModelPath = HERE + "vendor/models/";
    if (!window.GOA_CATS) await loadScript(HERE + "vendor/goa-cats.js");
    const proc = await T.AutoProcessor.from_pretrained("mobileclip_s0");
    const vis = await T.CLIPVisionModelWithProjection.from_pretrained("mobileclip_s0", { dtype: "fp16", device: "wasm" });
    return { T, proc, vis };
  })().catch(e => { clipP = null; throw e; }));
}
function faceapi() {
  return faceP || (faceP = (async () => {
    const F = await import(HERE + "vendor/face/face-api.esm.js");
    try { await F.tf.setBackend("webgl"); } catch (e) { await F.tf.setBackend("cpu"); }
    await F.tf.ready();
    const u = HERE + "vendor/face";
    await Promise.all([F.nets.ssdMobilenetv1.loadFromUri(u), F.nets.faceLandmark68Net.loadFromUri(u), F.nets.faceRecognitionNet.loadFromUri(u)]);
    return F;
  })().catch(e => { faceP = null; throw e; }));
}
function heic() { return heicP || (heicP = loadScript(HERE + "vendor/heic/heic2any.min.js").then(() => window.heic2any).catch(e => { heicP = null; throw e; })); }

let mlChain = Promise.resolve();
function analyse(canvas) {   // one photo at a time, so phones don't run out of memory
  const run = mlChain.then(async () => {
    const out = { category: "", faces: [] };
    try {
      const { T, proc, vis } = await clip();
      const c = shrink(canvas, 320), x = c.getContext("2d").getImageData(0, 0, c.width, c.height);
      const { image_embeds } = await vis(await proc(new T.RawImage(x.data, x.width, x.height, 4)));
      const v = image_embeds.data; let n = 0; for (const a of v) n += a * a; n = Math.sqrt(n);
      let best = "", bs = -9;
      for (const [k, e] of Object.entries(window.GOA_CATS)) { let s = 0; for (let i = 0; i < e.length; i++) s += e[i] * v[i]; s /= n; if (s > bs) { bs = s; best = k; } }
      out.category = best;
    } catch (e) { console.warn("sorting skipped", e); }
    try {
      const F = await faceapi();
      const r = await F.detectAllFaces(canvas, new F.SsdMobilenetv1Options({ minConfidence: 0.55, maxResults: 30 })).withFaceLandmarks().withFaceDescriptors();
      const W = canvas.width, H = canvas.height, r3 = n => Math.round(n * 1000) / 1000;
      out.faces = r.map(f => { const b = f.detection.box; return { b: [r3(b.x / W), r3(b.y / H), r3(b.width / W), r3(b.height / H)], d: enc8(f.descriptor) }; });
    } catch (e) { console.warn("faces skipped", e); }
    return out;
  });
  mlChain = run.catch(() => {});
  return run;
}

/* ================= files ================= */
function shrink(src, max) {
  const W = src.naturalWidth || src.videoWidth || src.width, H = src.naturalHeight || src.videoHeight || src.height, k = Math.min(1, max / Math.max(W, H));
  const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(W * k)); c.height = Math.max(1, Math.round(H * k));
  c.getContext("2d").drawImage(src, 0, 0, c.width, c.height); return c;
}
async function imageCanvas(blob, max) {
  if (window.createImageBitmap) { try { const b = await createImageBitmap(blob, { imageOrientation: "from-image" }); const c = shrink(b, max); const r = [c, b.width, b.height]; b.close && b.close(); return r; } catch (e) {} }
  const u = URL.createObjectURL(blob);
  try { const i = await loadImg(u); return [shrink(i, max), i.naturalWidth, i.naturalHeight]; } finally { URL.revokeObjectURL(u); }
}
function videoCanvas(blob, max) {
  return new Promise(res => {
    const v = document.createElement("video"), u = URL.createObjectURL(blob);
    let done = false; const end = r => { if (done) return; done = true; URL.revokeObjectURL(u); v.removeAttribute("src"); v.load(); res(r); };
    v.muted = true; v.playsInline = true; v.preload = "auto"; v.setAttribute("playsinline", "");
    v.onloadeddata = () => { v.currentTime = Math.min(1, (v.duration || 2) / 3); };
    v.onseeked = () => { try { end([shrink(v, max), v.videoWidth, v.videoHeight, v.duration]); } catch (e) { end([null, 0, 0, 0]); } };
    v.onerror = () => end([null, 0, 0, 0]);
    setTimeout(() => end([null, 0, 0, 0]), 9000);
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
const guessMime = f => f.type || (/\.(mov)$/i.test(f.name) ? "video/quicktime" : /\.(mp4|m4v)$/i.test(f.name) ? "video/mp4" : /\.(jpe?g)$/i.test(f.name) ? "image/jpeg" : /\.png$/i.test(f.name) ? "image/png" : "");

function put(url, blob, start, total, onp) {
  return new Promise((res, rej) => {
    const x = new XMLHttpRequest();
    x.open("PUT", url);
    x.setRequestHeader("Content-Range", "bytes " + start + "-" + (start + blob.size - 1) + "/" + total);
    x.upload.onprogress = e => onp(e.loaded);
    x.onload = () => res({ status: x.status, text: x.responseText });
    x.onerror = () => rej(new Error("network"));
    x.ontimeout = () => rej(new Error("timeout"));
    x.timeout = 10 * 60e3;
    x.send(blob);
  });
}
async function upload(blob, name, mime, onp) {
  const { uploadUrl } = await api("start", { name, mime, size: blob.size });
  let off = 0;
  while (off < blob.size) {
    const end = Math.min(off + CHUNK, blob.size);
    let r, tries = 0;
    for (;;) {
      try { r = await put(uploadUrl, blob.slice(off, end), off, blob.size, n => onp((off + n) / blob.size)); if (r.status >= 500) throw new Error("server " + r.status); break; }
      catch (e) { if (++tries > 4) throw new Error("Upload kept failing. Check your connection."); await sleep(2000 * tries); }
    }
    if (r.status === 308) { off = end; continue; }
    if (r.status === 200 || r.status === 201) { onp(1); return JSON.parse(r.text).id; }
    throw new Error("Drive said " + r.status);
  }
  throw new Error("Upload didn’t finish");
}

/* ================= upload queue ================= */
const queue = []; let workers = 0, wake = null;
function addFiles(files) {
  files = [...files].filter(f => /^(image|video)\//.test(guessMime(f)) || isHeic(f));
  if (!files.length) return;
  clip().catch(() => {}); faceapi().catch(() => {});   // start downloading the models right away
  for (const f of files) {
    const row = { f, id: Math.random().toString(36).slice(2), state: "Waiting", p: 0, thumb: "", err: "" };
    queue.push(row);
  }
  drawQueue(); pump();
}
function pump() {
  while (workers < 2) {
    const row = queue.find(r => r.state === "Waiting");
    if (!row) break;
    workers++; S.busy++; holdAwake();
    row.state = "Preparing";
    handle(row).catch(e => { row.state = "Failed"; row.err = e.message || String(e); })
      .finally(() => { workers--; S.busy--; drawQueue(); if (!S.busy) releaseAwake(); pump(); });
  }
  drawQueue();
}
async function handle(row) {
  const f = row.f, video = /^video\//.test(guessMime(f));
  const shot = await takenAt(f);
  let blob = f, name = f.name || "photo.jpg", mime = guessMime(f) || "image/jpeg";
  if (!video && isHeic(f)) {
    row.state = "Converting to JPEG"; drawQueue();
    const h = await heic();
    const out = await h({ blob: f, toType: "image/jpeg", quality: 0.92 });
    blob = Array.isArray(out) ? out[0] : out; name = name.replace(/\.hei[cf]$/i, "") + ".jpg"; mime = "image/jpeg";
  }
  row.state = "Reading"; drawQueue();
  const [cv, W, H] = video ? await videoCanvas(blob, 1280) : await imageCanvas(blob, 1280);
  if (cv) { row.thumb = shrink(cv, 400).toDataURL("image/jpeg", 0.82); drawQueue(); }
  row.state = "Uploading"; drawQueue();
  const up = upload(blob, name, mime, p => { row.p = p; drawRow(row); });
  const ai = cv ? analyse(cv) : Promise.resolve({ category: "", faces: [] });
  const [id, a] = await Promise.all([up, ai]);
  row.state = "Saving"; drawQueue();
  const people = autoNames(a.faces);
  await api("meta", { id, category: a.category, people, faces: a.faces, uploader: S.who, width: W || "", height: H || "", takenAt: shot });
  if (row.thumb) { idb.put(id + "@400", row.thumb); thumbMem.set(id + "@400", row.thumb); }
  if (cv) a.faces.forEach((fc, i) => S.crops.set(id + ":" + i, cropFace(cv, fc.b, 160)));
  const it = { id, name, mime, size: blob.size, uploadedAt: new Date().toISOString(), uploader: S.who, category: a.category, people, faces: a.faces, width: W, height: H, takenAt: shot };
  S.items = [it].concat(S.items.filter(x => x.id !== id));
  saveList();
  row.state = "Done"; row.cat = a.category; row.n = a.faces.length;
  drawAlbums(); drawWho();
}
async function holdAwake() { try { if (!wake && navigator.wakeLock) wake = await navigator.wakeLock.request("screen"); } catch (e) {} }
function releaseAwake() { try { wake && wake.release(); } catch (e) {} wake = null; }
addEventListener("beforeunload", e => { if (S.busy) { e.preventDefault(); e.returnValue = ""; } });

/* ================= UI ================= */
function init() {
  root.innerHTML = `<div class="mem-in" id="memin"></div>`;
  S.pin ? unlocked() : drawLock();
}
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
    try { await api("ping"); unlocked(); }
    catch (err) { S.pin = ""; drawLock(/passcode/i.test(err.message) ? "That’s not the passcode." : err.message); }
  };
}
function lock() { S.pin = ""; drawLock("Enter the passcode again."); }

function unlocked() {
  $("#memin").innerHTML = `
    <div class="mem-grid">
      <div class="mem-drop" id="memdrop">
        <label class="mem-pick">
          <input type="file" id="memfile" multiple accept="image/*,video/*,.heic,.heif">
          <span class="mem-pick-ic" aria-hidden="true">＋</span>
          <span class="mem-pick-t">Add photos &amp; videos</span>
          <span class="mem-pick-s">From your gallery or computer<span class="mem-desk"> · or drop files here</span></span>
        </label>
        <div class="mem-who-row"><label for="memname">Uploading as</label><input id="memname" maxlength="30" placeholder="Your name" value="${esc(S.who)}" autocomplete="given-name"></div>
        <p class="mem-note">iPhone photos are saved as JPEG. Sorting runs on your phone; the first upload downloads the sorting models once (~45 MB). Keep this screen open while it uploads.</p>
      </div>
      <div class="mem-q" id="memq" hidden></div>
    </div>
    <div class="mem-whocard" id="memwho" hidden></div>
    <div class="mem-bar">
      <div class="mem-tabs" role="tablist">
        <button role="tab" data-tab="moments">Moments</button><button role="tab" data-tab="people">People</button><button role="tab" data-tab="all">All</button>
      </div>
      <div class="mem-tools"><button class="mem-link" id="memrefresh">↻ Refresh</button><button class="mem-link" id="memlockbtn">Lock</button></div>
    </div>
    <div id="memalbums" class="mem-albums"></div>`;
  const inp = $("#memfile"), drop = $("#memdrop"), nm = $("#memname");
  nm.oninput = () => { S.who = nm.value.trim(); ls.set("goa26who", S.who); nm.classList.remove("need"); };
  inp.onclick = e => { if (!S.who) { e.preventDefault(); nm.classList.add("need"); nm.focus(); nm.placeholder = "Type your name first"; } };
  inp.onchange = () => { addFiles(inp.files); inp.value = ""; };
  drop.ondragover = e => { e.preventDefault(); drop.classList.add("over"); };
  drop.ondragleave = () => drop.classList.remove("over");
  drop.ondrop = e => { e.preventDefault(); drop.classList.remove("over"); if (!S.who) { nm.classList.add("need"); nm.focus(); return; } addFiles(e.dataTransfer.files); };
  root.querySelectorAll("[data-tab]").forEach(b => b.onclick = () => { S.tab = b.dataset.tab; ls.set("goa26tab", S.tab); drawAlbums(); });
  $("#memrefresh").onclick = refresh;
  $("#memlockbtn").onclick = () => { if (!S.busy) lock(); };
  drawAlbums(); drawQueue();
  refresh();
}
async function refresh() {
  const b = $("#memrefresh"); if (b) b.textContent = "↻ Loading…";
  try {
    const [l, p] = await Promise.all([api("list"), api("people")]);
    S.items = l.items.sort((a, b) => (Number(b.takenAt) || Date.parse(b.uploadedAt) || 0) - (Number(a.takenAt) || Date.parse(a.uploadedAt) || 0));
    S.people = p.people || [];
    saveList(); drawAlbums(); drawWho();
  } catch (e) { const a = $("#memalbums"); if (a && !S.items.length) a.innerHTML = `<p class="mem-err">${esc(e.message)}</p>`; }
  if (b) b.textContent = "↻ Refresh";
}
function saveList() { ls.set("goa26mem", S.items.slice(0, 400)); }

function drawQueue() {
  const q = $("#memq"); if (!q) return;
  const rows = queue.filter(r => r.state !== "Gone");
  q.hidden = !rows.length;
  if (!rows.length) return;
  const done = rows.filter(r => r.state === "Done").length, failed = rows.filter(r => r.state === "Failed").length;
  q.innerHTML = `<div class="mem-qhd"><b>${done} of ${rows.length} uploaded</b>${failed ? ` · <span class="bad">${failed} failed</span> <button class="mem-link" id="memretry">Retry</button>` : ""}${done + failed === rows.length ? ` <button class="mem-link" id="memclear">Clear</button>` : ""}</div>` +
    rows.slice(-40).reverse().map(r => `<div class="mem-qr" id="q${r.id}">
      <div class="mem-qt" ${r.thumb ? `style="background-image:url(${r.thumb})"` : ""}>${/^video/.test(guessMime(r.f)) ? "<i>▶</i>" : ""}</div>
      <div class="mem-qm"><b>${esc(r.f.name || "photo")}</b><span>${qText(r)}</span><div class="mem-bar2"><i style="width:${Math.round((r.state === "Done" ? 1 : r.p) * 100)}%"></i></div></div></div>`).join("");
  const rt = $("#memretry"); if (rt) rt.onclick = () => { queue.forEach(r => { if (r.state === "Failed") { r.state = "Waiting"; r.p = 0; r.err = ""; } }); pump(); };
  const cl = $("#memclear"); if (cl) cl.onclick = () => { queue.forEach(r => r.state = "Gone"); drawQueue(); };
}
function qText(r) {
  if (r.state === "Uploading") return "Uploading " + Math.round(r.p * 100) + "%";
  if (r.state === "Done") return "✓ Saved" + (r.cat != null ? " · " + CATS[r.cat || ""][1] + " " + CATS[r.cat || ""][0] : "") + (r.n ? " · " + r.n + (r.n > 1 ? " faces" : " face") : "");
  if (r.state === "Failed") return `<span class="bad">✕ ${esc(r.err)}</span>`;
  return r.state + "…";
}
function drawRow(r) { const el = $("#q" + r.id); if (!el) return; el.querySelector("span").innerHTML = qText(r); el.querySelector(".mem-bar2 i").style.width = Math.round(r.p * 100) + "%"; }

/* ---------- albums ---------- */
const when = it => Number(it.takenAt) || Date.parse(it.uploadedAt) || 0;
const isVid = it => /^video\//.test(it.mime);
function cover(list) { return list.find(x => !isVid(x)) || list[0]; }
function drawAlbums() {
  const box = $("#memalbums"); if (!box) return;
  root.querySelectorAll("[data-tab]").forEach(b => b.setAttribute("aria-selected", b.dataset.tab === S.tab));
  if (!S.items.length) { box.innerHTML = `<div class="mem-empty"><b>No photos yet.</b><span>Add the first one above. Albums appear here as soon as it’s uploaded.</span></div>`; return; }
  if (S.tab === "all") { box.innerHTML = gridHTML(S.items); hookGrid(box, S.items); return; }
  let tiles = [];
  if (S.tab === "people") {
    const names = new Set(); S.people.forEach(p => names.add(p.name)); S.items.forEach(it => (it.people || []).forEach(n => names.add(n)));
    tiles = [...names].map(n => ({ key: "p:" + n, title: n, list: S.items.filter(it => (it.people || []).includes(n)), person: n })).filter(t => t.list.length).sort((a, b) => b.list.length - a.list.length);
    const unk = unknownGroups().reduce((a, g) => a + g.faces.length, 0);
    box.innerHTML = (tiles.length ? `<div class="mem-people">${tiles.map(t => `<button class="mem-person" data-k="${esc(t.key)}"><span class="mem-face" data-face="${esc(t.key)}"></span><b>${esc(t.title)}</b><small>${t.list.length} ${t.list.length > 1 ? "photos" : "photo"}</small></button>`).join("")}</div>` : `<div class="mem-empty"><b>No one named yet.</b><span>When a photo has faces, we’ll ask who they are, Google Photos style.</span></div>`) +
      (unk ? `<button class="btn ghost mem-namebtn" id="memnamebtn">Name ${unk} more ${unk > 1 ? "faces" : "face"}</button>` : "");
    const nb = $("#memnamebtn"); if (nb) nb.onclick = () => { S.skipped.clear(); drawWho(true); };
    tiles.forEach(t => personCover(t));
  } else {
    const order = Object.keys(CATS);
    const by = {}; S.items.forEach(it => { const c = CATS[it.category] ? it.category : ""; (by[c] = by[c] || []).push(it); });
    tiles = order.filter(c => by[c]).map(c => ({ key: "c:" + c, title: CATS[c][0], ic: CATS[c][1], list: by[c] }));
    const vids = S.items.filter(isVid); if (vids.length) tiles.push({ key: "v", title: "Videos", ic: "🎬", list: vids });
    box.innerHTML = `<div class="mem-tiles">${tiles.map(t => `<button class="mem-tile" data-k="${esc(t.key)}"><span class="mem-cov" data-id="${esc(cover(t.list).id)}"></span><span class="mem-cap"><b>${t.ic} ${esc(t.title)}</b><small>${t.list.length}</small></span></button>`).join("")}</div>`;
    box.querySelectorAll(".mem-cov").forEach(el => thumb(el.dataset.id).then(u => { if (u) { el.style.backgroundImage = `url(${u})`; el.classList.add("on"); } }));
  }
  box.querySelectorAll("[data-k]").forEach(b => b.onclick = () => { const t = tiles.find(t => t.key === b.dataset.k); if (t) openAlbum(t.title, t.list); });
}
async function personCover(t) {
  const el = root.querySelector(`[data-face="${CSS.escape(t.key)}"]`); if (!el) return;
  let best = null, bw = 0;
  for (const it of t.list) { const fn = faceNames(it); fn.forEach((n, i) => { if (n === t.person && it.faces[i].b[2] > bw) { bw = it.faces[i].b[2]; best = [it, i]; } }); }
  if (!best) { const u = await thumb(cover(t.list).id); if (u) el.style.backgroundImage = `url(${u})`; return; }
  const u = await faceCrop(best[0], best[1]); if (u) el.style.backgroundImage = `url(${u})`;
}
async function faceCrop(it, i) {
  const k = it.id + ":" + i; if (S.crops.has(k)) return S.crops.get(k);
  const f = it.faces[i]; const size = f.b[2] < 0.12 ? 800 : 400;
  const u = await thumb(it.id, size); if (!u) return null;
  const img = await loadImg(u); const c = cropFace(img, f.b, 160); S.crops.set(k, c); return c;
}
function cropFace(src, b, size) {
  const W = src.naturalWidth || src.width, H = src.naturalHeight || src.height;
  const s = Math.max(b[2] * W, b[3] * H) * 1.6, cx = (b[0] + b[2] / 2) * W, cy = (b[1] + b[3] / 2) * H;
  const c = document.createElement("canvas"); c.width = c.height = size;
  c.getContext("2d").drawImage(src, cx - s / 2, cy - s / 2, s, s, 0, 0, size, size);
  return c.toDataURL("image/jpeg", 0.85);
}

function dayLabel(t) { if (!t) return "Undated"; const d = new Date(t); return d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }); }
function gridHTML(list) {
  let last = null, h = "";
  for (const it of list) {
    const d = dayLabel(when(it));
    if (d !== last) { if (last !== null) h += "</div>"; h += `<h4 class="mem-day">${esc(d)}</h4><div class="mem-photos">`; last = d; }
    h += `<button class="mem-ph" data-id="${esc(it.id)}" aria-label="${esc(it.name)}">${isVid(it) ? "<i>▶</i>" : ""}</button>`;
  }
  return h + (last !== null ? "</div>" : "");
}
let io;
function hookGrid(box, list) {
  io && io.disconnect();
  io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { io.unobserve(e.target); const el = e.target; thumb(el.dataset.id).then(u => { if (u) { el.style.backgroundImage = `url(${u})`; el.classList.add("on"); } }); } }), { rootMargin: "300px" });
  box.querySelectorAll(".mem-ph").forEach(el => { io.observe(el); el.onclick = () => openViewer(list, list.findIndex(x => x.id === el.dataset.id)); });
}

/* ---------- album overlay ---------- */
function overlay(cls) {
  const o = document.createElement("div"); o.className = "mem-ov " + cls; o.setAttribute("role", "dialog"); o.setAttribute("aria-modal", "true");
  document.body.appendChild(o); document.documentElement.classList.add("mem-noscroll");
  o.close = () => { o.remove(); if (!document.querySelector(".mem-ov")) document.documentElement.classList.remove("mem-noscroll"); };
  return o;
}
function openAlbum(title, list) {
  const o = overlay("mem-album");
  o.innerHTML = `<div class="mem-ovhd"><button class="x" aria-label="Back">←</button><b>${esc(title)}</b><span>${list.length}</span></div><div class="mem-ovbody">${gridHTML(list)}</div>`;
  o.querySelector(".x").onclick = o.close;
  o.onkeydown = e => { if (e.key === "Escape") o.close(); };
  hookGrid(o.querySelector(".mem-ovbody"), list);
  o.querySelector(".x").focus();
}

/* ---------- viewer ---------- */
function openViewer(list, i) {
  const o = overlay("mem-view");
  let at = i, x0 = null;
  const show = async () => {
    const it = list[at];
    o.innerHTML = `
      <div class="mem-vhd"><button class="x" data-a="close" aria-label="Close">✕</button><span>${at + 1} / ${list.length}</span><span class="mem-vby">${esc(it.uploader ? "by " + it.uploader : "")} · ${esc(dayLabel(when(it)))}</span></div>
      <div class="mem-stage">${isVid(it) ? `<div class="mem-vload">Loading video…</div>` : `<img alt="${esc(it.name)}" class="mem-big">`}
        ${at > 0 ? `<button class="mem-nav prev" data-a="prev" aria-label="Previous">‹</button>` : ""}${at < list.length - 1 ? `<button class="mem-nav next" data-a="next" aria-label="Next">›</button>` : ""}</div>
      <div class="mem-vft">
        <label class="mem-sel">Album <select data-a="cat">${Object.keys(CATS).map(c => `<option value="${c}" ${(it.category || "") === c ? "selected" : ""}>${CATS[c][1]} ${CATS[c][0]}</option>`).join("")}</select></label>
        <div class="mem-tags">${(it.people || []).map(n => `<span class="mem-tag">${esc(n)}<button data-rm="${esc(n)}" aria-label="Remove ${esc(n)}">×</button></span>`).join("")}<button class="mem-tag add" data-a="tag">+ Tag</button></div>
        <div class="mem-acts"><button class="mem-link" data-a="orig">⬇ Original</button><button class="mem-link bad" data-a="hide">Hide from site</button></div>
      </div>`;
    const big = o.querySelector(".mem-big");
    if (big) {
      const lo = await thumb(it.id, 400); if (lo && list[at] === it) big.src = lo;
      const hi = await thumb(it.id, 1600); if (hi && list[at] === it) big.src = hi;
    } else {
      try { const r = await api("full", { id: it.id }); if (list[at] === it) o.querySelector(".mem-vload").outerHTML = `<iframe class="mem-vid" src="${esc(r.videoUrl)}" allow="autoplay; fullscreen" allowfullscreen title="Video"></iframe>`; }
      catch (e) { const v = o.querySelector(".mem-vload"); if (v) v.textContent = e.message; }
    }
  };
  const go = d => { const n = at + d; if (n >= 0 && n < list.length) { at = n; show(); } };
  o.onclick = async e => {
    const a = e.target.closest("[data-a]"), rm = e.target.closest("[data-rm]"), it = list[at];
    if (rm) { it.people = (it.people || []).filter(n => n !== rm.dataset.rm); await api("update", { id: it.id, people: it.people }).catch(() => {}); saveList(); show(); drawAlbums(); return; }
    if (!a) return;
    const k = a.dataset.a;
    if (k === "close") o.close();
    if (k === "prev") go(-1);
    if (k === "next") go(1);
    if (k === "tag") {
      const n = (prompt("Who’s in this photo?" + (S.people.length ? "\nKnown: " + S.people.map(p => p.name).join(", ") : "")) || "").trim().slice(0, 30);
      if (n) { it.people = [...new Set([...(it.people || []), n])]; await api("update", { id: it.id, people: it.people }).catch(() => {}); saveList(); show(); drawAlbums(); }
    }
    if (k === "orig") {
      a.textContent = "Preparing…";
      try {
        const r = await api("full", { id: it.id });
        if (r.videoUrl) open(r.videoUrl.replace("/preview", "/view"), "_blank", "noopener");
        else { const l = document.createElement("a"); l.href = r.data; l.download = r.name || it.name; document.body.appendChild(l); l.click(); l.remove(); }
        a.textContent = "⬇ Original";
      } catch (err) { a.textContent = err.message; }
    }
    if (k === "hide" && confirm("Hide this from the website? It stays in the Google Drive folder.")) {
      await api("update", { id: it.id, hidden: true }).catch(() => {});
      S.items = S.items.filter(x => x.id !== it.id); list.splice(at, 1); saveList(); drawAlbums();
      if (!list.length) o.close(); else { at = Math.min(at, list.length - 1); show(); }
    }
  };
  o.onchange = async e => {
    if (e.target.dataset.a !== "cat") return;
    const it = list[at]; it.category = e.target.value; saveList(); drawAlbums();
    await api("update", { id: it.id, category: it.category }).catch(() => {});
  };
  o.tabIndex = -1;
  o.onkeydown = e => { if (e.key === "Escape") o.close(); if (e.key === "ArrowLeft") go(-1); if (e.key === "ArrowRight") go(1); };
  o.addEventListener("touchstart", e => { x0 = e.touches[0].clientX; }, { passive: true });
  o.addEventListener("touchend", e => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; x0 = null; if (Math.abs(dx) > 60) go(dx < 0 ? 1 : -1); });
  show(); o.focus();
}

/* ---------- "Who is this?" ---------- */
async function drawWho(scroll) {
  const box = $("#memwho"); if (!box || !S.pin) return;
  const gs = unknownGroups();
  if (!gs.length) { box.hidden = true; box.innerHTML = ""; return; }
  const g = gs[0], known = S.people.map(p => p.name);
  box.hidden = false;
  box.innerHTML = `
    <div class="mem-whohd"><b>Who is this?</b><span>${gs.length > 1 ? gs.length + " people to name" : "Name them once, we’ll find them in every photo"}</span></div>
    <div class="mem-whobody">
      <div class="mem-faces">${g.faces.slice(0, 4).map((f, i) => `<span class="mem-face" data-w="${i}"></span>`).join("")}${g.faces.length > 4 ? `<span class="mem-more">+${g.faces.length - 4}</span>` : ""}</div>
      <form class="mem-whoform" autocomplete="off">
        <p class="mut">In ${g.ids.length} ${g.ids.length > 1 ? "photos" : "photo"}.${g.guess ? ` Looks like <b>${esc(g.guess)}</b>?` : ""}</p>
        <div class="mem-chips">${(g.guess ? [g.guess].concat(known.filter(n => n !== g.guess)) : known).slice(0, 8).map(n => `<button type="button" class="mem-chip" data-n="${esc(n)}">${esc(n)}</button>`).join("")}</div>
        <div class="mem-pinrow"><input name="n" maxlength="30" placeholder="Type a name" aria-label="Name"><button class="btn primary" type="submit">Save</button></div>
        <div class="mem-whoacts"><button type="button" class="mem-link" data-x="skip">Later</button><button type="button" class="mem-link" data-x="ign">Not one of us</button></div>
      </form>
    </div>`;
  g.faces.slice(0, 4).forEach((f, i) => faceCrop(f.it, f.i).then(u => { const el = box.querySelector(`[data-w="${i}"]`); if (el && u) el.style.backgroundImage = `url(${u})`; }));
  const form = box.querySelector("form");
  const save = async n => {
    n = n.trim().replace(/\s+/g, " ").slice(0, 30); if (!n) return;
    form.querySelectorAll("button,input").forEach(b => b.disabled = true);
    try { await nameGroup(g, n); } catch (e) { alert(e.message); }
    drawWho(); drawAlbums();
  };
  form.onsubmit = e => { e.preventDefault(); save(form.n.value); };
  box.querySelectorAll("[data-n]").forEach(b => b.onclick = () => save(b.dataset.n));
  box.querySelector('[data-x="skip"]').onclick = () => { g.faces.forEach(f => S.skipped.add(f.key)); drawWho(); };
  box.querySelector('[data-x="ign"]').onclick = () => { g.faces.forEach(f => S.ignore.add(f.key)); ls.set("goa26ignore", [...S.ignore]); drawWho(); drawAlbums(); };
  if (scroll) box.scrollIntoView({ behavior: "smooth", block: "center" });
}
async function nameGroup(g, name) {
  const { people } = await api("people");     // latest list, in case someone else named a person meanwhile
  let p = people.find(x => x.name.toLowerCase() === name.toLowerCase());
  if (!p) { p = { name, descriptors: [] }; people.push(p); }
  name = p.name;
  p.descriptors = (p.descriptors || []).concat(g.faces.slice(0, 3).map(f => f.f.d)).slice(-10);
  await api("savePeople", { people });
  S.people = people;
  // tag the group's photos + any other unnamed face that now clearly matches
  const touched = new Map();
  g.faces.forEach(f => touched.set(f.it.id, f.it));
  for (const it of S.items) {
    if (touched.has(it.id) || (it.people || []).includes(name)) continue;
    const fn = faceNames(it);
    if ((it.faces || []).some((f, i) => !fn[i] && personDist(p, vec(f.d)) < MATCH)) touched.set(it.id, it);
  }
  for (const it of touched.values()) {
    it.people = [...new Set([...(it.people || []), name])];
    try { await api("update", { id: it.id, people: it.people }); } catch (e) {}
  }
  saveList();
}

if (root) init();   // last, so everything above is defined
