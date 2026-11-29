# Pack the Blender mug frames for the web:
#  - one shared crop box (union of all frames' opaque pixels) so frames line up exactly
#  - per frame, the rim contact point: the right-most opaque pixel in the top band of the mug
#    (the mug tilts toward +x, so that's where it touches the other mug)
#  - WebP with alpha, plus meta.json {frames:[{src,cx,cy}]} with cx/cy as fractions of the crop
import json, os, sys, glob
import numpy as np
from PIL import Image

src, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)
files = sorted(glob.glob(os.path.join(src, "mug_*.png")))
ims = [Image.open(f).convert("RGBA") for f in files]
A = [np.array(im)[:, :, 3] for im in ims]
mask = np.zeros_like(A[0], dtype=bool)
for a in A: mask |= a > 8
ys, xs = np.where(mask)
pad = 6
x0, x1 = max(0, xs.min() - pad), min(mask.shape[1], xs.max() + pad + 1)
y0, y1 = max(0, ys.min() - pad), min(mask.shape[0], ys.max() + pad + 1)
W, H = x1 - x0, y1 - y0
meta = {"w": int(W), "h": int(H), "frames": []}
for i, (im, a) in enumerate(zip(ims, A)):
    c = im.crop((x0, y0, x1, y1))
    ac = a[y0:y1, x0:x1] > 40
    rows = np.where(ac.any(axis=1))[0]
    top = rows.min()
    band = ac[top: top + max(4, int(H * 0.12))]          # the rim zone
    bx = np.where(band.any(axis=0))[0].max()             # right-most opaque column in the rim zone
    by = top + np.where(band[:, bx])[0].min()            # highest pixel in that column
    name = f"mug_{i:02d}.webp"
    c.save(os.path.join(out, name), "WEBP", quality=84, method=6, alpha_quality=90)
    meta["frames"].append({"src": name, "cx": round(float(bx) / W, 4), "cy": round(float(by) / H, 4)})
json.dump(meta, open(os.path.join(out, "meta.json"), "w"))
tot = sum(os.path.getsize(os.path.join(out, f["src"])) for f in meta["frames"])
print("crop", W, H, "frames", len(meta["frames"]), "total KB", tot // 1024)
print(meta["frames"][0], meta["frames"][-1])
