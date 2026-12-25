"""Builds img/paper.jpg: soft stains and creases, multiplied over the map. Fixed seed, so every sheet gets the same paper."""
import numpy as np
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter
rng = np.random.default_rng(7); W, H = 2400, 1600
def noise(cell):
    a = rng.random((H // cell + 3, W // cell + 3)).astype("float32")
    return np.asarray(Image.fromarray(a).resize((W, H), Image.BICUBIC))
def cloud(cells): 
    n = sum(noise(c) * w for c, w in cells); return (n - n.min()) / (n.max() - n.min())
img = np.ones((H, W, 3), "float32")
base = cloud([(400, 1), (160, .7), (60, .4), (18, .25), (5, .15)])
img *= (1 - .11 * base)[..., None]
for tint, cut in (((.98, .92, .895), .64), ((.995, .96, .87), .62), ((.93, .965, .985), .68)):   # rose, ochre, and blue stains
    m = np.clip((cloud([(110, 1), (45, .7), (16, .45)]) - cut) / .16, 0, 1)[..., None]
    img *= 1 - m * (1 - np.array(tint, "float32"))
img *= (1 - .035 * (rng.random((H, W)) - .5))[..., None]
crease = Image.new("L", (W, H), 0); d = ImageDraw.Draw(crease)
for _ in range(230):
    x, y, a = rng.random() * W, rng.random() * H, rng.random() * 6.28; pts = [(x, y)]
    for _ in range(int(rng.integers(5, 26))): a += rng.normal(0, .33); x += 11 * np.cos(a); y += 11 * np.sin(a); pts.append((x, y))
    d.line(pts, fill=int(rng.integers(40, 120)), width=1)
img *= 1 - .16 * (np.asarray(crease.filter(ImageFilter.GaussianBlur(.6)), "float32") / 255)[..., None]
out = Path(__file__).resolve().parent.parent / "img"; out.mkdir(exist_ok=True)
Image.fromarray((np.clip(img, 0, 1) * 255).astype("uint8")).save(out / "paper.jpg", quality=86)
