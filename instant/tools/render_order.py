"""Turns one layout link into a print-ready PDF, a check picture, and a record of what was drawn.

  python render_order.py "LAYOUT LINK" --name BBC-1012 --out ./orders

Needs: pip install playwright pypdf; playwright install chromium. Nothing here sends a file anywhere.
Open the PDF and match it to the order before it goes to Gelato."""
import argparse, hashlib, json, os, sys, time
from datetime import datetime
from pathlib import Path
from playwright.sync_api import sync_playwright
from pypdf import PdfReader

ap = argparse.ArgumentParser()
ap.add_argument("link"); ap.add_argument("--name", required=True); ap.add_argument("--out", default="orders")
ap.add_argument("--base", default="https://mason-bluebasincartography.github.io/mapsearch/instant/")
ap.add_argument("--px", type=int, default=None, help="lower the picture width in pixels, for a quick look")
a = ap.parse_args()
if "#d=" not in a.link: sys.exit("That is not a layout link. It should contain #d=")
out = Path(a.out); out.mkdir(parents=True, exist_ok=True); pdf = out / f"{a.name}.pdf"
cfg = json.loads((Path(__file__).resolve().parent.parent / "config.json").read_text(encoding="utf-8"))
proxy = os.environ.get("HTTPS_PROXY")
t0 = time.time()
with sync_playwright() as p:
    b = p.chromium.launch(args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"], proxy={"server": proxy, "bypass": "localhost,127.0.0.1"} if proxy else None)
    pg = b.new_page(viewport={"width": 1200, "height": 900}); pg.set_default_timeout(560000); errors = []
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.on("console", lambda m: print(f"  {time.time() - t0:.0f} s", m.text, flush=True))
    pg.goto(a.base + "print.html#" + a.link.split("#", 1)[1])
    r = pg.evaluate("px => draw(px)", a.px); d, info = r["design"], r["info"]
    w, h = cfg["sheet"]["inches"] if d["o"] == "portrait" else cfg["sheet"]["inches"][::-1]; bleed = 2 * cfg["sheet"]["bleed"]
    pg.pdf(path=str(pdf), width=f"{w + bleed}in", height=f"{h + bleed}in", print_background=True, margin=dict(top="0", bottom="0", left="0", right="0"))
    pg.set_viewport_size({"width": int((w + bleed) * 96), "height": int((h + bleed) * 96)})
    pg.screenshot(path=str(out / f"{a.name}_check.jpg"), type="jpeg", quality=88)
    b.close()

doc = PdfReader(pdf); page = doc.pages[0]; size = [float(page.mediabox.width) / 72, float(page.mediabox.height) / 72]
fonts = [f.get_object() for f in (page["/Resources"].get("/Font") or {}).values()]
def embedded(f):
    for x in [f] + [y.get_object() for y in f.get("/DescendantFonts", [])]:
        fd = x.get("/FontDescriptor")
        if fd and any(k in fd.get_object() for k in ("/FontFile", "/FontFile2", "/FontFile3")): return True
    return False
checks = {
    "one page": len(doc.pages) == 1,
    "page size with bleed": abs(size[0] - w - bleed) < .02 and abs(size[1] - h - bleed) < .02,
    "fonts embedded": bool(fonts) and all(embedded(f) for f in fonts),
    "at least 200 pixels per inch": info["out_ppi"] >= 200,
    "no drawing errors": not errors and not info["warnings"],
}
rec = {"order": a.name, "made": datetime.now().isoformat(timespec="seconds"), "seconds": round(time.time() - t0), "design": d, "link": a.link, "page_inches": [round(s, 3) for s in size],
       "md5": hashlib.md5(pdf.read_bytes()).hexdigest(), "checks": checks, "errors": errors, **info}
(out / f"{a.name}.json").write_text(json.dumps(rec, indent=1, ensure_ascii=False), encoding="utf-8")
for k, v in checks.items(): print("PASS" if v else "FAIL", k)
print("Title:", d["t"], "/", d["u"], "| markers:", ", ".join(x[2] for x in d["p"]) or "none")
print(pdf, f"{pdf.stat().st_size / 1e6:.0f} MB", rec["md5"], f"{rec['seconds']} s, {info['out_ppi']} ppi", *(errors + info["warnings"]))
sys.exit(0 if all(checks.values()) else 1)
