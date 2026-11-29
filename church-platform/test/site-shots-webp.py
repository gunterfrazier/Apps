"""Turns the PNGs from test/site-shots.mjs (and game night's from the smoke test) into the website's WebP images."""
import os, sys
from PIL import Image
here = os.path.dirname(os.path.abspath(__file__)); shots = os.path.join(here, "..", ".shots"); img = os.path.join(here, "..", "site", "img")
jobs = [  # (source, name on the site, width)
    ("site/booth.png", "app-booth", 1440),
    ("99h-game-quiz-answer.png", "app-game-tv", 1600), ("99i-game-phone-correct.png", "app-game-phone", 600),
]
# The cards under Booth mode show the page itself, without the sidebar, so their words are big enough to read.
cards = [("site/wall.png", "app-wall-card"), ("site/security.png", "app-security-card"), ("site/builder.png", "app-builder-card")]
for src, name in cards:
    path = os.path.join(shots, src)
    if not os.path.exists(path): print("missing", src); continue
    im = Image.open(path).convert("RGB"); k = im.width / 1440
    im = im.crop((round(256 * k), round(56 * k), round(1200 * k), round((56 + 944 * 10 / 16) * k))).resize((1120, 700), Image.LANCZOS)
    im.save(os.path.join(img, name + ".webp"), "WEBP", quality=82, method=6)
    print(name, im.size, os.path.getsize(os.path.join(img, name + ".webp")) // 1024, "KB")
for src, name, width in jobs:
    path = os.path.join(shots, src)
    if not os.path.exists(path): print("missing", src); continue
    im = Image.open(path).convert("RGB")
    im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
    if name == "app-game-phone": im = im.crop((0, 0, width, min(im.height, round(width * 1298 / 600))))
    im.save(os.path.join(img, name + ".webp"), "WEBP", quality=82, method=6)
    print(name, im.size, os.path.getsize(os.path.join(img, name + ".webp")) // 1024, "KB")
