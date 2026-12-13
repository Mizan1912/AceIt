# Converts out/*.png to webp for the app. Backgrounds at 1600 wide, portraits 640, cut-ins 1400.
import sys, os
from PIL import Image
src, dst = sys.argv[1], sys.argv[2]
os.makedirs(dst, exist_ok=True)
for f in sorted(os.listdir(src)):
    if not f.endswith(".png"): continue
    im = Image.open(os.path.join(src, f)).convert("RGB")
    w = 1600 if f.startswith("bg-") else 1400 if f.startswith("cutin-") else 640
    if im.width > w: im = im.resize((w, round(im.height * w / im.width)), Image.LANCZOS)
    out = os.path.join(dst, f[:-4] + ".webp")
    im.save(out, "WEBP", quality=82, method=6)
    print(f, "->", os.path.getsize(out) // 1024, "KB")
