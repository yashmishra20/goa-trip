"""Goa '26 background photo worker (runs on GitHub Actions every few minutes, free).

Finds photos in our Drive folder that haven't been sorted yet (uploaded and the site was
closed, or added straight in Drive), and does exactly what the website does on a phone:
  - moment (beach, sunset, party, ...) with MobileCLIP-S0      (vendor/models)
  - faces with SCRFD + ArcFace, grouped by person              (vendor/faces)
then saves the result through our Apps Script, so every phone picks it up.
Talks only to our Apps Script (same passcode as the site, from the TRIP_PIN secret).
Logs show counts only, never names or photos (GitHub Actions logs are public).
"""
import base64, json, os, random, re, string, sys, time
import numpy as np, cv2, requests, onnxruntime as ort
from PIL import Image
import io as _io

API = "https://script.google.com/macros/s/AKfycbyIGe7E2uRRIo4_Q9rZVqnwXP5zpkMr82ioGO0jcp3sr_cbNQytbUjKDyb0u9KQfs1-/exec"
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
PIN = os.environ.get("TRIP_PIN", "")
DRY = "--dry-run" in sys.argv
VER, JOIN, MIN_W, MIN_S, Q = 2, 0.38, 0.03, 0.6, 500          # same numbers as memories.js
BUDGET = float(os.environ.get("WORKER_SECONDS", "720"))
REF = np.array([[38.2946, 51.6963], [73.5318, 51.5014], [56.0252, 71.7366], [41.5493, 92.3655], [70.7299, 92.2041]], np.float32)


def call(action, **kw):
    for t in range(4):
        try:
            r = requests.post(API, data=json.dumps(dict(kw, action=action, pin=PIN)), headers={"Content-Type": "text/plain"}, timeout=180)
            j = r.json()
            if not j.get("ok"):
                raise RuntimeError(j.get("error", "server error"))
            return j
        except (requests.RequestException, ValueError) as e:
            if t == 3: raise
            time.sleep(5 * (t + 1))


# ---------------- models ----------------
opt = ort.SessionOptions(); opt.intra_op_num_threads = 2
det = ort.InferenceSession(os.path.join(ROOT, "vendor/faces/scrfd_500m.onnx"), opt)
rec = ort.InferenceSession(os.path.join(ROOT, "vendor/faces/arcface_mbf.onnx"), opt)
clip = ort.InferenceSession(os.path.join(ROOT, "vendor/models/mobileclip_s0/onnx/vision_model_fp16.onnx"), opt)
cats_src = open(os.path.join(ROOT, "vendor/goa-cats.js"), encoding="utf8").read()
CATS = json.loads(re.search(r"window\.GOA_CATS\s*=\s*(\{.*\})\s*;?\s*$", cats_src, re.S).group(1))
CAT_K = list(CATS); CAT_M = np.array([CATS[k] for k in CAT_K], np.float32)


def sort_moment(rgb):                         # rgb: PIL image
    w, h = rgb.size; k = 256 / min(w, h)
    im = rgb.resize((max(256, round(w * k)), max(256, round(h * k))), Image.BICUBIC)
    l, t = (im.width - 256) // 2, (im.height - 256) // 2
    x = np.asarray(im.crop((l, t, l + 256, t + 256)), np.float32) / 255.0
    e = clip.run(None, {"pixel_values": x.transpose(2, 0, 1)[None]})[0][0]
    return CAT_K[int(np.argmax(CAT_M @ (e / np.linalg.norm(e))))]


def detect(bgr, th=0.55, S=640):
    h, w = bgr.shape[:2]; k = S / max(h, w); nh, nw = int(round(h * k)), int(round(w * k))
    canvas = np.zeros((S, S, 3), np.uint8); canvas[:nh, :nw] = cv2.resize(bgr, (nw, nh), interpolation=cv2.INTER_AREA)
    x = ((canvas[:, :, ::-1].astype(np.float32) - 127.5) / 128).transpose(2, 0, 1)[None]
    o = det.run(None, {det.get_inputs()[0].name: x}); found = []
    for i, s in enumerate([8, 16, 32]):
        sc = o[i][:, 0]; bb = o[i + 3] * s; kp = o[i + 6] * s; n = S // s
        ys, xs = np.mgrid[:n, :n]; c = np.repeat(np.stack([xs, ys], -1).reshape(-1, 2).astype(np.float32) * s, 2, 0)
        for j in np.where(sc >= th)[0]:
            cx, cy = c[j]; b = bb[j]
            found.append((float(sc[j]), np.array([cx - b[0], cy - b[1], cx + b[2], cy + b[3]]) / k, np.stack([cx + kp[j][0::2], cy + kp[j][1::2]], -1) / k))
    found.sort(key=lambda f: -f[0]); keep = []
    def iou(a, b):
        x1, y1, x2, y2 = max(a[0], b[0]), max(a[1], b[1]), min(a[2], b[2]), min(a[3], b[3]); i = max(0, x2 - x1) * max(0, y2 - y1)
        return i / ((a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - i)
    for f in found:
        if not any(iou(q[1], f[1]) > 0.4 for q in keep): keep.append(f)
    return keep[:40]


def faces(bgr):
    H, W = bgr.shape[:2]; out = []
    for s, box, pts in detect(bgr):
        M, _ = cv2.estimateAffinePartial2D(pts.astype(np.float32), REF, method=cv2.LMEDS)
        if M is None: continue
        f = cv2.warpAffine(bgr, M, (112, 112), borderValue=0)
        e = rec.run(None, {rec.get_inputs()[0].name: ((f[:, :, ::-1].astype(np.float32) - 127.5) / 127.5).transpose(2, 0, 1)[None]})[0][0]
        e = e / np.linalg.norm(e)
        b = [max(0.0, float(v)) for v in box]
        q = base64.b64encode(np.clip(np.round(e * Q), -127, 127).astype(np.int8).tobytes()).decode()
        out.append({"b": [round(b[0] / W, 3), round(b[1] / H, 3), round((min(W, b[2]) - b[0]) / W, 3), round((min(H, b[3]) - b[1]) / H, 3)], "s": round(s, 2), "e": q, "g": ""})
    return out


# ---------------- groups (same rules as the website) ----------------
def vec(s):
    v = np.frombuffer(base64.b64decode(s), np.int8).astype(np.float32) / Q
    return v / (np.linalg.norm(v) or 1)

def ok_face(f): return f.get("e") and f.get("g") and f.get("b") and f["b"][2] >= MIN_W and (f.get("s") is None or f["s"] >= MIN_S)

G = {}   # id -> {"sum": vec, "n": int, "items": set}
def add_to(gid, item_id, v):
    g = G.setdefault(gid, {"sum": np.zeros(512, np.float32), "n": 0, "items": set()})
    g["sum"] += v; g["n"] += 1; g["items"].add(item_id)

def assign(item):
    used = set()
    for i in sorted(range(len(item["faces"])), key=lambda i: -item["faces"][i]["b"][2]):
        f = item["faces"][i]
        if not (f["b"][2] >= MIN_W and f["s"] >= MIN_S): f["g"] = ""; continue
        v = vec(f["e"]); best, bs = None, -1.0
        for gid, g in G.items():
            if gid in used or item["id"] in g["items"]: continue
            s = float(g["sum"] @ v) / g["n"]
            if s > bs: bs, best = s, gid
        gid = best if best and bs >= JOIN else "g" + "".join(random.choices(string.ascii_lowercase + string.digits, k=8))
        f["g"] = gid; used.add(gid); add_to(gid, item["id"], v)


def main():
    if not PIN: sys.exit("TRIP_PIN secret is missing")
    t0, idle = time.time(), 0
    while time.time() - t0 < BUDGET:          # keep going while people are still uploading
        n = one_pass(t0)
        if n: idle = 0; continue
        idle += 1
        if idle > 3 or DRY: break
        time.sleep(30)


def one_pass(t0):
    items = call("list")["items"]
    vids = [x for x in items if x["mime"].startswith("video/") and x.get("ver", 0) < VER]
    todo = [x for x in items if x["mime"].startswith("image/") and x.get("ver", 0) < VER]
    print(f"{len(items)} items · {len(todo)} photos to sort · {len(vids)} videos to mark")
    if vids and not DRY:   # videos: no sorting or faces, just mark them done
        for i in range(0, len(vids), 50): call("saveMany", items=[{"id": x["id"], "ver": VER} for x in vids[i:i + 50]])
    G.clear()
    for x in items:
        for f in x.get("faces") or []:
            if x.get("ver", 0) >= VER and ok_face(f): add_to(f["g"], x["id"], vec(f["e"]))
    done, batch = 0, []
    while todo and time.time() - t0 < BUDGET:
        chunk, todo = todo[:4], todo[4:]
        data = call("thumbs", ids=[x["id"] for x in chunk], size=1600).get("data", {})
        for it in chunk:
            u = data.get(it["id"])
            if not u: continue                       # Drive hasn't made a preview yet: next run
            raw = base64.b64decode(u.split(",", 1)[1])
            rgb = Image.open(_io.BytesIO(raw)).convert("RGB")
            bgr = cv2.cvtColor(np.asarray(rgb), cv2.COLOR_RGB2BGR)
            it["faces"] = faces(bgr); assign(it)
            batch.append({"id": it["id"], "category": it.get("category") or sort_moment(rgb), "faces": it["faces"], "ver": VER})
            done += 1
        if len(batch) >= 12 and not DRY: call("saveMany", items=batch); batch = []
    if batch and not DRY: call("saveMany", items=batch)
    print(f"sorted {done} photos ({time.time() - t0:.0f}s)" + (" (dry run, nothing saved)" if DRY else ""))
    return done + (0 if DRY else len(vids))


if __name__ == "__main__":
    main()
