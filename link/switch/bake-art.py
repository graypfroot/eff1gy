# turns nunito and the logo into data/art.bin, which is all link needs to draw its screen. run it again after changing a
# size or adding a letter: python link/switch/bake-art.py (needs pillow)
import struct
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

root = Path(__file__).resolve().parents[2]
fonts = root / "node_modules/@fontsource-variable/nunito/files"
ascii_ = [chr(c) for c in range(32, 127)]
names = ascii_ + [chr(c) for c in range(0xA1, 0x180) if c != 0xAD] + list("’…™")
# name, size, weight, letters. the order has to match the enum in canvas.h
styles = [
    ("title", 26, 800, ascii_),
    ("text", 20, 500, names),
    ("bold", 20, 800, names),
    ("small", 17, 500, names),
    ("note", 22, 600, names),
    ("code", 84, 800, [c for c in ascii_ if c.isdigit() or c.isupper() or c == " "]),
]

def font(size, weight, ext):
    f = ImageFont.truetype(str(fonts / f"nunito-latin{'-ext' if ext else ''}-wght-normal.woff2"), size)
    f.set_variation_by_axes([weight])
    return f

tables, pixels = [], bytearray()
for _, size, weight, letters in styles:
    plain, ext = font(size, weight, False), font(size, weight, True)
    # pillow rounds widths up to whole pixels, which spreads small text out. measuring it huge gets the real width
    wide = {plain: font(size * 40, weight, False), ext: font(size * 40, weight, True)}
    glyphs = []
    for ch in sorted(set(letters)):
        f = ext if 0x100 <= ord(ch) < 0x180 and ch not in "ıŒœ" else plain
        x0, y0, x1, y1 = f.getbbox(ch, anchor="ls")
        w, h = max(0, x1 - x0), max(0, y1 - y0)
        at = len(pixels)
        if w and h:
            im = Image.new("L", (w, h))
            ImageDraw.Draw(im).text((-x0, -y0), ch, font=f, fill=255, anchor="ls")
            px = im.load()
            for y in range(h):
                for x in range(0, w, 2):
                    a = (px[x, y] + 8) // 17
                    b = (px[x + 1, y] + 8) // 17 if x + 1 < w else 0
                    pixels.append(a << 4 | b)
        glyphs.append(struct.pack("<IHHhhHHI", ord(ch), w, h, x0, y0, round(wide[f].getlength(ch) * 64 / 40), 0, at))
    tables.append(glyphs)

logo = Image.open(root / "public/icon.png").convert("RGB").resize((48, 48), Image.LANCZOS).convert("RGBA").tobytes()
head = 16 + 8 * len(styles)
body, index = bytearray(), bytearray()
for glyphs in tables:
    index += struct.pack("<II", len(glyphs), head + len(body))
    body += b"".join(glyphs)
logo_at = head + len(body)
pixels_at = logo_at + len(logo)
out = struct.pack("<4sIII", b"ELA1", len(styles), logo_at, pixels_at) + index + body + logo + pixels
(Path(__file__).parent / "data/art.bin").write_bytes(out)
print(f"{sum(len(g) for g in tables)} letters, {len(out)} bytes")
