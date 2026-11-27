"""Assemble the screenshot matrix into one labelled contact sheet.

Usage: py/.venv/bin/python scripts/contact_sheet.py
Reads docs/shots/matrix/<state>-<preset>.png and writes docs/shots/contact-sheet.png
"""
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "docs" / "shots" / "matrix"
OUT = ROOT / "docs" / "shots" / "contact-sheet.png"

PRESETS = ["overview", "magasin", "atelier", "bureau", "window", "outdoor", "dashboard"]
STATES = [
    ("01-normal", "NORMAL — S1"),
    ("02-outdoor-high", "OUTDOOR HIGH — S2"),
    ("03-ingress-open", "INGRESS OPEN — S3"),
    ("04-indoor-source", "INDOOR SOURCE — S4"),
    ("05-data-fault", "DATA FAULT — S5"),
]

THUMB_W = 460
PAD = 8
LABEL_H = 22
HEADER_H = 34

first = Image.open(SRC / f"{STATES[0][0]}-{PRESETS[0]}.png")
ratio = THUMB_W / first.width
THUMB_H = int(first.height * ratio)

W = PAD + len(PRESETS) * (THUMB_W + PAD)
H = HEADER_H + len(STATES) * (THUMB_H + LABEL_H + PAD) + PAD
sheet = Image.new("RGB", (W, H), (11, 14, 19))
draw = ImageDraw.Draw(sheet)

draw.text((PAD, 10), "EnviroSense-Dust · every camera position in every detector state (live app, real clicks)", fill=(220, 228, 238))
for c, preset in enumerate(PRESETS):
    x = PAD + c * (THUMB_W + PAD)
    draw.text((x + 4, HEADER_H - 14), preset.upper(), fill=(120, 160, 200))

missing = []
for r, (tag, label) in enumerate(STATES):
    y = HEADER_H + r * (THUMB_H + LABEL_H + PAD)
    draw.text((PAD, y), label, fill=(230, 236, 244))
    for c, preset in enumerate(PRESETS):
        p = SRC / f"{tag}-{preset}.png"
        x = PAD + c * (THUMB_W + PAD)
        if not p.exists():
            missing.append(p.name)
            continue
        img = Image.open(p).convert("RGB").resize((THUMB_W, THUMB_H), Image.LANCZOS)
        sheet.paste(img, (x, y + LABEL_H))
        draw.rectangle([x, y + LABEL_H, x + THUMB_W - 1, y + LABEL_H + THUMB_H - 1], outline=(31, 42, 54))

sheet.save(OUT)
print(f"wrote {OUT} ({sheet.width}x{sheet.height}), {len(STATES) * len(PRESETS)} tiles, missing {len(missing)}")
if missing:
    print("missing:", ", ".join(missing[:10]))
