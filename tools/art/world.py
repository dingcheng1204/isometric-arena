"""Map art for Isometric Arena (original, drawn in code) into apps/web/public/assets/world/.

    tiles.png      ground tiles, 64x32 iso diamonds side by side:
                   0-3 grass, 4-5 grass edge (map border), 6-8 flagstone, 9 spawn rune
    obstacles.png  pillar, wall, rock, tree side by side in 80x128 cells; each drawn so the centre of its
                   tile sits at (40, 112) in its cell (the game sets that as the origin)

Cool palette to match the characters: deep teal grass, blue-grey stone, glowing cyan runes.
Run:  python3 tools/art/world.py   (needs Pillow)
"""

import os
import random

from PIL import Image, ImageDraw, ImageFilter

TW, TH = 64, 32
CELL_W, CELL_H = 80, 128
AX, AY = 40, 112  # tile centre inside an obstacle cell
OUT = os.path.join(os.path.dirname(__file__), "..", "..", "apps", "web", "public", "assets", "world")
LINE = (10, 12, 20, 255)


def mix(a, b, t):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))


def diamond_mask():
    m = Image.new("L", (TW, TH), 0)
    ImageDraw.Draw(m).polygon([(TW / 2, 0), (TW - 1, TH / 2 - 0.5), (TW / 2, TH - 1), (0, TH / 2 - 0.5)], fill=255)
    return m


MASK = diamond_mask()


def inside(x, y):
    return 0 <= x < TW and 0 <= y < TH and MASK.getpixel((x, y)) > 0


def tile(base, rnd, kind):
    img = Image.new("RGBA", (TW, TH), (0, 0, 0, 0))
    px = img.load()
    for y in range(TH):
        for x in range(TW):
            if not inside(x, y):
                continue
            n = rnd.random()
            c = base
            if n < 0.1:
                c = mix(base, (12, 20, 30), 0.12)
            elif n > 0.96:
                c = mix(base, (220, 240, 230), 0.06)
            px[x, y] = c + (255,)
    d = ImageDraw.Draw(img)
    if kind == "grass":
        for _ in range(12):  # blades
            x, y = rnd.randrange(4, TW - 4), rnd.randrange(3, TH - 2)
            if inside(x, y) and inside(x, y - 2):
                c = mix(base, (150, 220, 170), 0.35 + rnd.random() * 0.2)
                px[x, y] = c + (255,)
                px[x, y - 1] = c + (255,)
                if rnd.random() < 0.4 and inside(x + 1, y - 2):
                    px[x + 1, y - 2] = mix(c, (220, 255, 230), 0.3) + (255,)
        if rnd.random() < 0.45:  # a few tiny flowers
            for _ in range(rnd.randrange(1, 4)):
                x, y = rnd.randrange(8, TW - 8), rnd.randrange(6, TH - 6)
                if inside(x, y):
                    px[x, y] = rnd.choice([(170, 210, 255), (240, 200, 255), (255, 240, 170)]) + (255,)
    elif kind == "stone":
        # flagstones: cracks along a few iso-aligned joints
        for k in range(3):
            y0 = rnd.randrange(6, TH - 6)
            x0 = rnd.randrange(16, TW - 16)
            for t in range(-10, 11):
                x, y = x0 + t * 2, y0 + t
                if inside(x, y) and rnd.random() < 0.85:
                    px[x, y] = mix(base, (16, 18, 30), 0.45) + (255,)
                    if inside(x + 1, y):
                        px[x + 1, y] = mix(base, (16, 18, 30), 0.3) + (255,)
        for _ in range(6):  # moss in the joints
            x, y = rnd.randrange(6, TW - 6), rnd.randrange(4, TH - 4)
            if inside(x, y):
                px[x, y] = (62, 112, 92, 255)
    # bevel: light on the two back edges, dark on the two front edges
    for y in range(TH):
        for x in range(TW):
            if not inside(x, y):
                continue
            if not inside(x, y - 1):
                px[x, y] = mix(px[x, y][:3], (230, 245, 240), 0.22) + (255,)
            elif not inside(x, y + 1):
                px[x, y] = mix(px[x, y][:3], (6, 10, 20), 0.35) + (255,)
    return img


def spawn_tile(rnd):
    img = tile((92, 100, 120), rnd, "stone")
    glow = Image.new("RGBA", (TW, TH), (0, 0, 0, 0))
    d = ImageDraw.Draw(glow)
    d.ellipse((TW / 2 - 18, TH / 2 - 9, TW / 2 + 18, TH / 2 + 9), outline=(90, 240, 255, 255), width=1)
    d.ellipse((TW / 2 - 10, TH / 2 - 5, TW / 2 + 10, TH / 2 + 5), outline=(90, 240, 255, 200), width=1)
    for k in range(6):  # rune ticks around the ring
        import math

        a = k * math.pi / 3
        x, y = TW / 2 + math.cos(a) * 14, TH / 2 + math.sin(a) * 7
        d.point((x, y), fill=(200, 255, 255, 255))
    halo = glow.filter(ImageFilter.GaussianBlur(1.2))
    img.alpha_composite(halo)
    img.alpha_composite(glow)
    img.putalpha(Image.composite(img.getchannel("A"), Image.new("L", (TW, TH), 0), MASK))
    return img


# ---- obstacles -------------------------------------------------------------------------------------------


def iso_box(d, cx, cy, half_w, height, top, left, right, outline=True):
    """An iso block whose footprint diamond (half-width half_w px, half-height half_w/2) is centred at
    (cx, cy), rising `height` px."""
    hw, hh = half_w, half_w / 2
    t = [(cx, cy - hh - height), (cx + hw, cy - height), (cx, cy + hh - height), (cx - hw, cy - height)]
    lf = [(cx - hw, cy - height), (cx, cy + hh - height), (cx, cy + hh), (cx - hw, cy)]
    rt = [(cx, cy + hh - height), (cx + hw, cy - height), (cx + hw, cy), (cx, cy + hh)]
    d.polygon(lf, fill=left)
    d.polygon(rt, fill=right)
    d.polygon(t, fill=top)
    if outline:
        for poly in (lf, rt, t):
            d.line(poly + [poly[0]], fill=LINE, width=1)


def cell():
    return Image.new("RGBA", (CELL_W, CELL_H), (0, 0, 0, 0))


def shadow(img, rx, ry):
    sh = Image.new("RGBA", img.size, (0, 0, 0, 0))
    ImageDraw.Draw(sh).ellipse((AX - rx, AY - ry + 2, AX + rx, AY + ry + 2), fill=(0, 0, 0, 90))
    sh.alpha_composite(img)
    return sh


def pillar():
    img = cell()
    d = ImageDraw.Draw(img)
    stone = ((168, 176, 196), (118, 126, 148), (82, 88, 108))
    iso_box(d, AX, AY, 21, 9, *stone)  # plinth
    iso_box(d, AX, AY - 9, 14, 66, *stone)  # shaft
    for y in range(AY - 70, AY - 12, 9):  # flutes
        d.line((AX - 7, y, AX - 7, y + 5), fill=(98, 104, 126))
        d.line((AX + 6, y + 2, AX + 6, y + 7), fill=(64, 70, 90))
    iso_box(d, AX, AY - 75, 20, 8, *stone)  # capital
    # glowing rune on the shaft
    glow = cell()
    g = ImageDraw.Draw(glow)
    for (x, y) in [(AX - 5, AY - 46), (AX - 5, AY - 45), (AX - 4, AY - 44), (AX - 3, AY - 46), (AX - 3, AY - 45), (AX - 4, AY - 48), (AX - 4, AY - 42)]:
        g.point((x, y), fill=(90, 240, 255, 255))
    img.alpha_composite(glow.filter(ImageFilter.GaussianBlur(1.3)))
    img.alpha_composite(glow)
    # moss at the base
    rnd = random.Random(3)
    for _ in range(14):
        x, y = AX + rnd.randint(-18, 18), AY - rnd.randint(0, 9)
        if img.getpixel((x, y))[3]:
            img.putpixel((x, y), (66, 120, 96, 255))
    return shadow(img, 24, 10)


def wall():
    img = cell()
    d = ImageDraw.Draw(img)
    iso_box(d, AX, AY, 32, 42, (142, 132, 150), (100, 92, 112), (70, 64, 82))
    # brick courses on both faces
    for k in range(1, 4):
        y = AY - k * 11
        d.line((AX - 32, y, AX, y + 16), fill=(78, 72, 90))
        d.line((AX, y + 16, AX + 32, y), fill=(52, 48, 62))
        off = 8 if k % 2 else 0
        for j in range(2):
            x = AX - 28 + off + j * 14
            d.line((x, y + (x - (AX - 32)) / 2 - 11, x, y + (x - (AX - 32)) / 2), fill=(78, 72, 90))
    rnd = random.Random(5)
    for _ in range(20):  # moss and ivy dripping from the top edge
        x = AX + rnd.randint(-30, 30)
        y = AY - 42 + abs(x - AX) // 2 + rnd.randint(0, 6)
        if img.getpixel((x, y))[3]:
            img.putpixel((x, y), (60, 116, 90, 255))
    return shadow(img, 34, 12)


def rock():
    img = cell()
    d = ImageDraw.Draw(img)
    d.polygon([(AX - 22, AY), (AX - 16, AY - 14), (AX - 2, AY - 22), (AX + 14, AY - 18), (AX + 22, AY - 4), (AX + 8, AY + 8), (AX - 12, AY + 7)], fill=(96, 104, 124))
    d.polygon([(AX - 2, AY - 22), (AX + 14, AY - 18), (AX + 22, AY - 4), (AX + 8, AY + 8), (AX + 2, AY - 6)], fill=(70, 76, 96))
    d.polygon([(AX - 16, AY - 14), (AX - 2, AY - 22), (AX + 2, AY - 6), (AX - 10, AY - 4)], fill=(138, 146, 166))
    d.line([(AX - 22, AY), (AX - 16, AY - 14), (AX - 2, AY - 22), (AX + 14, AY - 18), (AX + 22, AY - 4), (AX + 8, AY + 8), (AX - 12, AY + 7), (AX - 22, AY)], fill=LINE)
    for (x, y) in [(AX - 8, AY - 16), (AX - 6, AY - 17), (AX + 6, AY - 14)]:
        img.putpixel((x, y), (66, 120, 96, 255))
    return shadow(img, 22, 9)


def tree():
    img = cell()
    d = ImageDraw.Draw(img)
    iso_box(d, AX, AY, 6, 34, (110, 80, 66), (82, 58, 50), (58, 40, 36))  # trunk
    rnd = random.Random(11)
    blobs = [(0, -58, 26), (-12, -66, 18), (12, -68, 17), (0, -80, 16), (-6, -50, 18), (10, -52, 16)]
    dark, mid, light, tip = (28, 64, 66), (38, 92, 86), (58, 128, 108), (120, 200, 160)
    for dx, dy, r in blobs:
        d.ellipse((AX + dx - r, AY + dy - r * 0.8, AX + dx + r, AY + dy + r * 0.8), fill=dark)
    for dx, dy, r in blobs:
        d.ellipse((AX + dx - r + 3, AY + dy - r * 0.8 + 1, AX + dx + r - 4, AY + dy + r * 0.8 - 5), fill=mid)
    for dx, dy, r in blobs[:4]:
        d.ellipse((AX + dx - r + 7, AY + dy - r * 0.8 + 2, AX + dx + r - 10, AY + dy + r * 0.8 - 10), fill=light)
    for _ in range(40):  # leaf speckle
        x, y = AX + rnd.randint(-24, 24), AY + rnd.randint(-96, -42)
        if img.getpixel((x, y))[3]:
            img.putpixel((x, y), rnd.choice([tip, mid, dark]) + (255,))
    # outline the canopy
    a = img.getchannel("A")
    edge = a.filter(ImageFilter.MaxFilter(3))
    ol = Image.new("RGBA", img.size, LINE)
    ol.putalpha(Image.eval(Image.composite(edge, Image.new("L", img.size, 0), edge), lambda v: v))
    ol.alpha_composite(img)
    # a few glowing fireflies
    for (x, y) in [(AX - 20, AY - 62), (AX + 18, AY - 76), (AX + 4, AY - 90)]:
        ol.putpixel((x, y), (200, 255, 190, 255))
    return shadow(ol, 26, 11)


def main():
    os.makedirs(OUT, exist_ok=True)
    rnd = random.Random(2026)
    tiles = Image.new("RGBA", (TW * 10, TH), (0, 0, 0, 0))
    grass = [(46, 88, 76), (50, 94, 80), (44, 84, 74), (48, 92, 82)]
    for i, g in enumerate(grass):
        tiles.alpha_composite(tile(g, rnd, "grass"), (i * TW, 0))
    for i, g in enumerate([(34, 66, 60), (36, 70, 62)]):
        tiles.alpha_composite(tile(g, rnd, "grass"), ((4 + i) * TW, 0))
    for i, g in enumerate([(92, 100, 120), (86, 94, 114), (98, 104, 124)]):
        tiles.alpha_composite(tile(g, rnd, "stone"), ((6 + i) * TW, 0))
    tiles.alpha_composite(spawn_tile(rnd), (9 * TW, 0))
    tiles.save(os.path.join(OUT, "tiles.png"))

    obs = Image.new("RGBA", (CELL_W * 4, CELL_H), (0, 0, 0, 0))
    for i, fn in enumerate((pillar, wall, rock, tree)):
        obs.alpha_composite(fn(), (i * CELL_W, 0))
    obs.save(os.path.join(OUT, "obstacles.png"))
    print("tiles", tiles.size, "obstacles", obs.size)


if __name__ == "__main__":
    main()
