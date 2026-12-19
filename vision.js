/* Goa '26 · on-device vision (runs on the phone/laptop, nothing is sent anywhere)
   - sort(canvas)  → "beach" | "sunset" | ... (MobileCLIP-S0 zero-shot, vendor/models)
   - faces(canvas) → [{b:[x,y,w,h] (0–1), s:score, e:Float32Array(512) unit vector}]
                     SCRFD-500M finds faces + 5 landmarks, ArcFace (MobileFaceNet) describes them.
   One ONNX runtime (WebAssembly) for all three models. */
const ORT = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/";
const HERE = new URL(".", import.meta.url).href;
let ortP, sessP = {};

function ort() {
  return ortP || (ortP = import(ORT + "ort.wasm.min.mjs").then(o => {
    o.env.wasm.wasmPaths = ORT; o.env.wasm.numThreads = 1; o.env.logLevel = "error";
    return o;
  }).catch(e => { ortP = null; throw e; }));
}
function session(path) {
  return sessP[path] || (sessP[path] = ort().then(o => o.InferenceSession.create(HERE + path, { executionProviders: ["wasm"], graphOptimizationLevel: "all" })).catch(e => { delete sessP[path]; throw e; }));
}
export const warm = () => Promise.all([session("vendor/faces/scrfd_500m.onnx"), session("vendor/faces/arcface_mbf.onnx"), session("vendor/models/mobileclip_s0/onnx/vision_model_fp16.onnx"), cats()]);

function canvas(w, h) { const c = document.createElement("canvas"); c.width = w; c.height = h; c.getContext("2d", { willReadFrequently: true }); return c; }
function pixels(c) { return c.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, c.width, c.height).data; }

/* ---------------- moments ---------------- */
let catsP;
function cats() {
  if (window.GOA_CATS) return Promise.resolve(window.GOA_CATS);
  return catsP || (catsP = new Promise((res, rej) => { const s = document.createElement("script"); s.src = HERE + "vendor/goa-cats.js"; s.onload = () => res(window.GOA_CATS); s.onerror = rej; document.head.appendChild(s); }));
}
export async function sort(src) {
  const [o, sess, C] = await Promise.all([ort(), session("vendor/models/mobileclip_s0/onnx/vision_model_fp16.onnx"), cats()]);
  // CLIP preprocessing: shortest edge 256, centre crop 256, scale to 0–1 (no mean/std)
  const W = src.width, H = src.height, k = 256 / Math.min(W, H), c = canvas(256, 256), x = c.getContext("2d");
  x.imageSmoothingQuality = "high";
  x.drawImage(src, (256 - W * k) / 2, (256 - H * k) / 2, W * k, H * k);
  const p = pixels(c), t = new Float32Array(3 * 256 * 256), n = 256 * 256;
  for (let i = 0; i < n; i++) { t[i] = p[i * 4] / 255; t[n + i] = p[i * 4 + 1] / 255; t[2 * n + i] = p[i * 4 + 2] / 255; }
  const out = await sess.run({ pixel_values: new o.Tensor("float32", t, [1, 3, 256, 256]) });
  const v = out.image_embeds.data; let nn = 0; for (const a of v) nn += a * a; nn = Math.sqrt(nn);
  let best = "", bs = -9;
  for (const [key, e] of Object.entries(C)) { let s = 0; for (let i = 0; i < e.length; i++) s += e[i] * v[i]; if (s / nn > bs) { bs = s / nn; best = key; } }
  return best;
}

/* ---------------- faces ---------------- */
const REF = [[38.2946, 51.6963], [73.5318, 51.5014], [56.0252, 71.7366], [41.5493, 92.3655], [70.7299, 92.2041]];
const S = 640;
function iou(a, b) {
  const x1 = Math.max(a[0], b[0]), y1 = Math.max(a[1], b[1]), x2 = Math.min(a[2], b[2]), y2 = Math.min(a[3], b[3]);
  const i = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  return i / ((a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - i);
}
async function detect(src, th) {
  const [o, sess] = await Promise.all([ort(), session("vendor/faces/scrfd_500m.onnx")]);
  const W = src.width, H = src.height, k = S / Math.max(W, H), c = canvas(S, S), x = c.getContext("2d");
  x.fillStyle = "#000"; x.fillRect(0, 0, S, S); x.drawImage(src, 0, 0, W * k, H * k);
  const p = pixels(c), t = new Float32Array(3 * S * S), n = S * S;
  for (let i = 0; i < n; i++) { t[i] = (p[i * 4] - 127.5) / 128; t[n + i] = (p[i * 4 + 1] - 127.5) / 128; t[2 * n + i] = (p[i * 4 + 2] - 127.5) / 128; }
  const out = await sess.run({ [sess.inputNames[0]]: new o.Tensor("float32", t, [1, 3, S, S]) });
  const r = sess.outputNames.map(nm => out[nm].data);
  const found = [];
  [8, 16, 32].forEach((st, l) => {
    const sc = r[l], bb = r[l + 3], kp = r[l + 6], g = S / st;
    for (let j = 0; j < sc.length; j++) {
      if (sc[j] < th) continue;
      const a = j >> 1, cx = (a % g) * st, cy = Math.floor(a / g) * st;
      const box = [cx - bb[j * 4] * st, cy - bb[j * 4 + 1] * st, cx + bb[j * 4 + 2] * st, cy + bb[j * 4 + 3] * st].map(v => v / k);
      const pts = []; for (let q = 0; q < 5; q++) pts.push([(cx + kp[j * 10 + q * 2] * st) / k, (cy + kp[j * 10 + q * 2 + 1] * st) / k]);
      found.push({ box, pts, s: sc[j] });
    }
  });
  found.sort((a, b) => b.s - a.s);
  const keep = [];
  for (const f of found) if (!keep.some(q => iou(q.box, f.box) > 0.4)) keep.push(f);
  return keep;
}
/* similarity transform (Umeyama) taking the 5 landmarks onto ArcFace's reference points */
function similarity(src, dst) {
  let mx = 0, my = 0, ux = 0, uy = 0; const n = src.length;
  for (let i = 0; i < n; i++) { mx += src[i][0]; my += src[i][1]; ux += dst[i][0]; uy += dst[i][1]; }
  mx /= n; my /= n; ux /= n; uy /= n;
  let a = 0, b = 0, v = 0;
  for (let i = 0; i < n; i++) {
    const sx = src[i][0] - mx, sy = src[i][1] - my, dx = dst[i][0] - ux, dy = dst[i][1] - uy;
    a += sx * dx + sy * dy; b += sx * dy - sy * dx; v += sx * sx + sy * sy;
  }
  const s = Math.hypot(a, b) / v, th = Math.atan2(b, a), ca = s * Math.cos(th), sa = s * Math.sin(th);
  return [ca, sa, -sa, ca, ux - (ca * mx - sa * my), uy - (sa * mx + ca * my)];
}
export async function faces(src, { minScore = 0.55 } = {}) {
  const [o, rec] = await Promise.all([ort(), session("vendor/faces/arcface_mbf.onnx")]);
  const W = src.width, H = src.height, list = await detect(src, minScore), out = [];
  const c = canvas(112, 112), x = c.getContext("2d");
  for (const f of list.slice(0, 40)) {
    x.setTransform(1, 0, 0, 1, 0, 0); x.fillStyle = "#000"; x.fillRect(0, 0, 112, 112);
    x.setTransform(...similarity(f.pts, REF)); x.drawImage(src, 0, 0);
    const p = pixels(c), t = new Float32Array(3 * 112 * 112), n = 112 * 112;
    for (let i = 0; i < n; i++) { t[i] = (p[i * 4] - 127.5) / 127.5; t[n + i] = (p[i * 4 + 1] - 127.5) / 127.5; t[2 * n + i] = (p[i * 4 + 2] - 127.5) / 127.5; }
    const r = await rec.run({ [rec.inputNames[0]]: new o.Tensor("float32", t, [1, 3, 112, 112]) });
    const e = Float32Array.from(r[rec.outputNames[0]].data); let nn = 0; for (const a of e) nn += a * a; nn = Math.sqrt(nn); for (let i = 0; i < e.length; i++) e[i] /= nn;
    const b = f.box.map(v => Math.max(0, v));
    out.push({ b: [b[0] / W, b[1] / H, (Math.min(W, b[2]) - b[0]) / W, (Math.min(H, b[3]) - b[1]) / H], s: f.s, e });
  }
  return out;
}
