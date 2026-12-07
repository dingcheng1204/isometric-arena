"""Builds the in-game character sheets (original art, drawn in code) into apps/web/public/assets/chars/.

Each class gets two PNGs with the same layout: `<class>.png` (the sprite) and `<class>_glow.png` (its
emissive parts, softly blurred, drawn additively by the game). Frames are 40x52 px, feet at (20, 48).

    row 0  front view (facing the camera)    row 1  back view (facing away)
    columns: idle0 idle1 | walk0..walk3 | attack0..attack5 | hurt | down        (14 frames)

The game mirrors each view for the other side, so a fighter visibly faces down-right, down-left,
up-right and up-left. Run:  python3 tools/art/sprites.py   (needs Pillow)
"""

import os

from PIL import Image, ImageChops, ImageDraw, ImageFilter

import characters as C

W, H = C.W, C.H
COLS = 14
OUT = os.path.join(os.path.dirname(__file__), "..", "..", "apps", "web", "public", "assets", "chars")

CLASSES = {
    "knight": (C.vanguard, C.vanguard_attack),
    "ranger": (C.ranger, C.ranger_attack),
    "mage": (C.arcanist, C.arcanist_attack),
    "rogue": (C.shadow, C.shadow_attack),
}

# How far each attack frame leans / drops the body (to keep the back-view overlay on the body).
LEAN = {
    "knight": [(k[3], 0) for k in C.KNIGHT],
    "ranger": [(0, 0), (0, 0), (0, 0), (0, 0), (-1, 0), (0, 0)],
    "mage": [(0, 0), (-1, 0), (-1, 0), (2, 0), (2, 0), (0, 0)],
    "rogue": [(0, 0), (1, 2), (3, 2), (3, 1), (2, 0), (0, 0)],
}


def cover(s, fn, color, rim=None, flat=False):
    """Draws a part on top and removes any glow underneath (a face seen from behind doesn't glow)."""
    s.part(fn, color, rim, flat)
    m = Image.new("L", (s.w, s.h), 0)
    fn(ImageDraw.Draw(m), 255)
    clear = Image.new("RGBA", (s.w, s.h), (0, 0, 0, 0))
    s.emit = Image.composite(clear, s.emit, m)


def back_overlay(cls, dx, dy):
    """What the class looks like from behind, drawn over the front-view body."""

    def hook(s):
        if cls == "knight":
            red, gold, plate, steel = (150, 22, 38), (214, 168, 70), (112, 122, 146), (74, 82, 104)
            rim = (120, 200, 230)
            cover(s, lambda d, f: d.polygon([(11 + dx, 19 + dy), (29 + dx, 19 + dy), (32, 45), (8, 45)], fill=f), red)
            s.px([(x, 45) for x in range(9, 32)], gold)
            s.px([(20 + dx, y) for y in range(24 + dy, 44)], C.shadow_of(red, 0.35))  # cape fold
            cover(s, lambda d, f: d.ellipse((7 + dx, 18 + dy, 16 + dx, 26 + dy), fill=f), plate, rim)
            cover(s, lambda d, f: d.ellipse((25 + dx, 18 + dy, 34 + dx, 26 + dy), fill=f), plate, rim)
            cover(s, lambda d, f: d.polygon([(12 + dx, 9 + dy), (20 + dx, 4 + dy), (28 + dx, 9 + dy), (28 + dx, 19 + dy), (20 + dx, 21 + dy), (12 + dx, 19 + dy)], fill=f), plate, rim)
            s.px([(20 + dx, y) for y in range(6 + dy, 20 + dy)], steel)  # helmet seam
            s.part(lambda d, f: d.polygon([(19 + dx, 4 + dy), (21 + dx, 4 + dy), (22 + dx, 0 + dy), (18 + dx, 1 + dy)], fill=f), gold)
        elif cls == "ranger":
            char, teal, leather, glow = (40, 44, 54), (40, 190, 170), (110, 76, 52), (120, 255, 220)
            rim = (100, 220, 200)
            cover(s, lambda d, f: d.polygon([(12 + dx, 18 + dy), (28 + dx, 18 + dy), (30, 45), (10, 45)], fill=f), char, rim)
            s.px([(x, 44) for x in range(11, 30)], teal)
            cover(s, lambda d, f: d.rectangle((17 + dx, 12 + dy, 22 + dx, 32 + dy), fill=f), leather)  # quiver
            s.glow([(18 + dx, 10 + dy), (20 + dx, 9 + dy), (21 + dx, 11 + dy), (19 + dx, 11 + dy)], glow)
            cover(s, lambda d, f: d.polygon([(11 + dx, 10 + dy), (20 + dx, 3 + dy), (29 + dx, 9 + dy), (28 + dx, 20 + dy), (12 + dx, 20 + dy)], fill=f), char, rim)
            s.px([(x, 19 + dy) for x in range(13 + dx, 28 + dx)], teal)  # scarf band
        elif cls == "mage":
            coat, gold, hair = (40, 30, 62), (220, 176, 80), (210, 214, 236)
            rim = (190, 130, 255)
            cover(s, lambda d, f: d.polygon([(12 + dx, 17 + dy), (28 + dx, 17 + dy), (32, 46), (8, 46)], fill=f), coat, rim)
            s.px([(x, 45) for x in range(9, 32)], gold)
            sig = [(20 + dx, 30), (19 + dx, 31), (21 + dx, 31), (18 + dx, 32), (22 + dx, 32), (19 + dx, 33), (21 + dx, 33), (20 + dx, 34)]
            s.glow(sig, (200, 140, 255))  # rune sigil on the back
            cover(s, lambda d, f: d.polygon([(12 + dx, 14 + dy), (28 + dx, 14 + dy), (28 + dx, 21 + dy), (12 + dx, 21 + dy)], fill=f), coat, rim)
            cover(s, lambda d, f: d.polygon([(13 + dx, 4 + dy), (27 + dx, 3 + dy), (28 + dx, 15 + dy), (25 + dx, 19 + dy), (15 + dx, 19 + dy), (12 + dx, 14 + dy)], fill=f), hair, rim)
        elif cls == "rogue":
            black, leather, red = (26, 26, 34), (46, 42, 54), (210, 30, 50)
            rim = (255, 70, 90)
            cover(s, lambda d, f: d.polygon([(13 + dx, 19 + dy), (27 + dx, 19 + dy), (26 + dx, 37), (14 + dx, 37)], fill=f), leather, rim)
            s.px([(14 + dx + i, 21 + dy + i) for i in range(12)] + [(25 + dx - i, 21 + dy + i) for i in range(12)], (80, 60, 50))
            cover(s, lambda d, f: d.polygon([(12 + dx, 9 + dy), (20 + dx, 3 + dy), (28 + dx, 9 + dy), (28 + dx, 19 + dy), (12 + dx, 19 + dy)], fill=f), black, rim)
            cover(s, lambda d, f: d.polygon([(13 + dx, 15 + dy), (28 + dx, 15 + dy), (27 + dx, 20 + dy), (14 + dx, 20 + dy)], fill=f), red, rim)
            s.part(lambda d, f: d.polygon([(19 + dx, 18 + dy), (22 + dx, 18 + dy), (24 + dx, 27 + dy), (20 + dx, 26 + dy)], fill=f), red, rim)  # knot tail

    return hook


def frames_for(cls, back):
    idle, attack = CLASSES[cls]
    out = []

    def draw(fn, arg, dxdy):
        C.BACK_HOOK[0] = back_overlay(cls, *dxdy) if back else None
        try:
            return fn(arg)
        finally:
            C.BACK_HOOK[0] = None

    for ph in (0, 2):
        out.append(draw(idle, ph, (0, C.bob(ph))))
    for ph in range(4):
        out.append(draw(idle, ph, (0, C.bob(ph))))
    for fr in range(6):
        out.append(draw(attack, fr, LEAN[cls][fr]))
    # hurt: knocked back a pixel, flushed red
    spr, emit = out[0]
    hurt = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    hurt.alpha_composite(spr, (1, 0))
    red = Image.new("RGBA", (W, H), (255, 60, 60, 0))
    red.putalpha(hurt.getchannel("A").point(lambda a: int(a * 0.45)))
    hurt.alpha_composite(red)
    out.append((hurt, Image.new("RGBA", (W, H), (0, 0, 0, 0))))
    # down: lying on the ground, dimmed
    lying = spr.rotate(90 if not back else -90, expand=True)
    lying = lying.resize((W, round(lying.height * W / lying.width)), Image.NEAREST)
    down = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    down.alpha_composite(lying, (0, H - lying.height - 3))
    down = Image.blend(Image.new("RGBA", (W, H), (0, 0, 0, 0)), down, 1.0)
    out.append((down, Image.new("RGBA", (W, H), (0, 0, 0, 0))))
    return out


def glow_of(emit):
    """Emissive pixels plus a soft 1x halo, as a straight-alpha image for additive drawing."""
    halo = emit.filter(ImageFilter.GaussianBlur(1.1))
    out = Image.new("RGBA", emit.size, (0, 0, 0, 0))
    out.alpha_composite(halo)
    out.alpha_composite(halo)
    out.alpha_composite(emit)
    return out


def build(cls):
    sheet = Image.new("RGBA", (W * COLS, H * 2), (0, 0, 0, 0))
    glow = Image.new("RGBA", (W * COLS, H * 2), (0, 0, 0, 0))
    for row, back in enumerate((False, True)):
        for col, (spr, emit) in enumerate(frames_for(cls, back)):
            sheet.alpha_composite(spr, (col * W, row * H))
            glow.alpha_composite(glow_of(emit), (col * W, row * H))
    return sheet, glow


def main():
    os.makedirs(OUT, exist_ok=True)
    for cls in CLASSES:
        sheet, glow = build(cls)
        sheet.save(os.path.join(OUT, f"{cls}.png"))
        glow.save(os.path.join(OUT, f"{cls}_glow.png"))
        print(cls, sheet.size)


if __name__ == "__main__":
    main()
