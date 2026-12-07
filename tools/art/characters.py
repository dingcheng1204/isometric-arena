"""Character art for Isometric Arena (original, drawn in code): shading helpers and the four classes.
Copied from the approved v2/v3 art samples; see sprites.py for the in-game sheets.
"""

import math
import random
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

W, H = 40, 52
FONT = "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc"
FONT_BOLD = "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc"
LINE = (8, 8, 16)
# Set by sprites.py while drawing a back view: called on the sprite right before it is finished.
BACK_HOOK = [None]


def mix(a, b, t):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))


def shadow_of(c, t):
    return mix(c, (12, 10, 32), t)  # deep blue-violet shadows


def light_of(c, t):
    return mix(c, (255, 248, 230), t)


class Sprite:
    """Parts shaded with a 4-step ramp (highlight / base / mid / shadow) plus a cool rim light on the
    shadow side; emissive pixels go on a glow layer that is blurred and added on top."""

    def __init__(self, w=W, h=H):
        self.w, self.h = w, h
        self.img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        self.emit = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        self.rim = None  # rim light colour, applied once to the outer silhouette in finish()

    def part(self, fn, base, rim=None, flat=False):
        m = Image.new("L", (self.w, self.h), 0)
        fn(ImageDraw.Draw(m), 255)
        mp = m.load()
        px = self.img.load()
        pts = [(x, y) for y in range(self.h) for x in range(self.w) if mp[x, y]]
        if not pts:
            return
        x0, x1 = min(p[0] for p in pts), max(p[0] for p in pts)
        y0, y1 = min(p[1] for p in pts), max(p[1] for p in pts)
        ins = lambda x, y: 0 <= x < self.w and 0 <= y < self.h and mp[x, y]
        for x, y in pts:
            if flat:
                c = base
            else:
                t = (x - x0) / max(1, x1 - x0) * 0.75 + (y - y0) / max(1, y1 - y0) * 0.45
                edge_r = not ins(x + 1, y)
                edge_b = not ins(x, y + 1)
                edge_tl = not ins(x - 1, y) or not ins(x, y - 1)
                if rim and self.rim is None:
                    self.rim = rim
                if edge_r or edge_b:
                    c = shadow_of(base, 0.55)
                elif edge_tl:
                    c = light_of(base, 0.4)
                elif t > 0.85:
                    c = shadow_of(base, 0.38)
                elif t > 0.55:
                    c = shadow_of(base, 0.18)
                else:
                    c = base
            px[x, y] = c + (255,)

    def px(self, pts, color, emit=False):
        im = (self.emit if emit else self.img).load()
        for x, y in pts:
            if 0 <= x < self.w and 0 <= y < self.h:
                im[int(x), int(y)] = (color + (255,)) if len(color) == 3 else color

    def glow(self, pts, color):
        self.px(pts, color)
        self.px(pts, color, emit=True)

    def finish(self, shadow=None):
        if BACK_HOOK[0] is not None:
            BACK_HOOK[0](self)
        if self.rim:
            # rim light: the right edge of the whole silhouette (light from behind-right), 1 px wide
            snap = self.img.copy().load()
            p = self.img.load()
            for y in range(self.h):
                for x in range(self.w):
                    if snap[x, y][3] and (x + 1 >= self.w or not snap[x + 1, y][3]) and x > self.w * 0.35:
                        p[x, y] = mix(snap[x, y][:3], self.rim, 0.7) + (255,)
        src = self.img.copy()
        s = src.load()
        o = self.img.load()
        for y in range(self.h):
            for x in range(self.w):
                if s[x, y][3]:
                    continue
                if any(0 <= x + dx < self.w and 0 <= y + dy < self.h and s[x + dx, y + dy][3] for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))):
                    o[x, y] = LINE + (255,)
        out = Image.new("RGBA", (self.w, self.h), (0, 0, 0, 0))
        if shadow is not None:
            cx, cy, rx, ry = shadow
            ImageDraw.Draw(out).ellipse((cx - rx, cy - ry, cx + rx, cy + ry), fill=(0, 0, 0, 110))
        out.alpha_composite(self.img)
        return out, self.emit


def render(sprite_and_emit, scale):
    """Nearest-neighbour upscale; the emissive layer becomes a soft additive glow."""
    spr, emit = sprite_and_emit
    big = spr.resize((spr.width * scale, spr.height * scale), Image.NEAREST)
    e = emit.resize((emit.width * scale, emit.height * scale), Image.NEAREST)
    halo = e.filter(ImageFilter.GaussianBlur(scale * 1.6))
    out = big.copy()
    rgb = ImageChops.add(out.convert("RGB"), halo.convert("RGB"))
    out = Image.merge("RGBA", (*rgb.split(), ImageChops.lighter(out.getchannel("A"), halo.getchannel("A"))))
    out.alpha_composite(e)
    return out


SKIN = (226, 178, 140)


def legs(s, phase, armor, boots, cx=20, rim=None, y_top=37):
    sw = [0, 3, 0, -3][phase]
    for side, off, col in ((-1, -sw // 2, shadow_of(armor, 0.15)), (1, sw // 2, armor)):
        lx = cx + side * 3 + off
        lift = 1 if (side < 0 and sw > 0) or (side > 0 and sw < 0) else 0
        s.part(lambda d, f, lx=lx, l=lift: d.rectangle((lx - 2, y_top, lx + 1, 46 - l), fill=f), col, rim)
        s.part(lambda d, f, lx=lx, l=lift: d.polygon([(lx - 3, 44 - l), (lx + 2, 44 - l), (lx + 3, 48 - l), (lx - 3, 48 - l)], fill=f), boots, rim)


def bob(phase):
    return [0, -1, 0, -1][phase]


def vanguard(phase):
    """Knight: dark steel plate, glowing cyan visor, crimson cape with gold trim, greatsword on the shoulder."""
    s = Sprite()
    b = bob(phase)
    steel, plate, red, gold, cyan = (74, 82, 104), (112, 122, 146), (150, 22, 38), (214, 168, 70), (90, 240, 255)
    rim = (120, 200, 230)
    s.part(lambda d, f: d.polygon([(11, 20 + b), (29, 20 + b), (33, 46), (7, 46)], fill=f), red)  # cape
    s.px([(x, 46) for x in range(8, 33)], gold)
    legs(s, phase, steel, (44, 46, 60), rim=rim)
    s.part(lambda d, f: d.polygon([(12, 20 + b), (28, 20 + b), (27, 38 + b), (13, 38 + b)], fill=f), plate, rim)  # breastplate
    s.part(lambda d, f: d.polygon([(15, 22 + b), (25, 22 + b), (23, 30 + b), (17, 30 + b)], fill=f), steel, rim)  # chest plate
    s.glow([(20, 25 + b), (20, 26 + b), (19, 26 + b), (21, 26 + b), (20, 27 + b)], cyan)  # core gem
    s.px([(x, 35 + b) for x in range(13, 28)], (60, 40, 30))
    s.px([(20, 35 + b)], gold)
    # pauldrons
    s.part(lambda d, f: d.ellipse((7, 18 + b, 16, 26 + b), fill=f), plate, rim)
    s.part(lambda d, f: d.ellipse((25, 18 + b, 34, 26 + b), fill=f), plate, rim)
    s.px([(9, 20 + b), (10, 19 + b), (27, 19 + b), (28, 19 + b)], light_of(plate, 0.6))
    # gauntlets
    s.part(lambda d, f: d.rectangle((8, 26 + b, 12, 34 + b), fill=f), steel, rim)
    s.part(lambda d, f: d.rectangle((28, 26 + b, 32, 33 + b), fill=f), steel, rim)
    # greatsword resting on the right shoulder
    s.part(lambda d, f: d.polygon([(29, 30 + b), (32, 30 + b), (38, 3 + b), (35, 2 + b)], fill=f), (196, 208, 228), rim)
    s.px([(33 + i // 4, 26 + b - i) for i in range(0, 20, 1)], (240, 250, 255))  # edge glint
    s.part(lambda d, f: d.rectangle((26, 29 + b, 35, 31 + b), fill=f), gold, flat=True)
    s.part(lambda d, f: d.rectangle((29, 32 + b, 31, 37 + b), fill=f), (70, 40, 30), flat=True)
    # helmet: angular, with a horn crest and glowing visor
    s.part(lambda d, f: d.polygon([(12, 9 + b), (20, 4 + b), (28, 9 + b), (28, 19 + b), (20, 22 + b), (12, 19 + b)], fill=f), plate, rim)
    s.part(lambda d, f: d.polygon([(19, 4 + b), (21, 4 + b), (22, -1 + b + 1), (18, 0 + b + 1)], fill=f), gold)
    s.glow([(x, 13 + b) for x in range(17, 27)] + [(x, 14 + b) for x in range(19, 26)], cyan)
    return s.finish()


def ranger(phase):
    """Ranger: charcoal hood and coat, teal accents, glowing bowstring, flowing scarf."""
    s = Sprite()
    b = bob(phase)
    char, coat, teal, leather, glow = (40, 44, 54), (58, 64, 78), (40, 190, 170), (110, 76, 52), (120, 255, 220)
    rim = (100, 220, 200)
    sway = [0, 1, 2, 1][phase]
    s.part(lambda d, f: d.polygon([(10, 18 + b), (28, 18 + b), (31, 46), (9, 46)], fill=f), char, rim)  # long coat
    s.px([(x, 45) for x in range(10, 31)], teal)
    s.part(lambda d, f: d.rectangle((25, 12 + b, 29, 30 + b), fill=f), leather)  # quiver
    s.glow([(26, 10 + b), (28, 9 + b), (27, 11 + b)], glow)  # glowing fletching
    legs(s, phase, (50, 52, 64), (34, 30, 30), rim=rim)
    s.part(lambda d, f: d.polygon([(13, 20 + b), (27, 20 + b), (26, 37 + b), (14, 37 + b)], fill=f), coat, rim)
    s.px([(x, 20 + b + (x - 13)) for x in range(13, 27)], leather)  # strap
    s.px([(x, 33 + b) for x in range(14, 27)], leather)
    s.px([(20, 33 + b)], teal)
    # recurve bow with a glowing string
    s.part(lambda d, f: d.arc((0, 10 + b, 14, 46 + b), 100, 260, fill=f, width=3), (70, 46, 36), flat=True)
    s.px([(2, 13 + b), (1, 12 + b), (2, 43 + b), (1, 44 + b)], teal)
    s.glow([(7, y) for y in range(13 + b, 44 + b)], glow)
    s.part(lambda d, f: d.rectangle((6, 26 + b, 11, 29 + b), fill=f), (60, 50, 50))  # glove
    # flowing scarf
    s.part(lambda d, f: d.polygon([(13, 18 + b), (27, 18 + b), (26, 22 + b), (14, 22 + b)], fill=f), teal, rim)
    s.part(lambda d, f: d.polygon([(26, 19 + b), (30, 19 + b), (37 + sway, 27 + b), (33 + sway, 28 + b)], fill=f), teal, rim)
    # hood with a shadowed face and glowing eyes
    s.part(lambda d, f: d.polygon([(11, 10 + b), (20, 3 + b), (29, 9 + b), (28, 20 + b), (12, 20 + b)], fill=f), char, rim)
    s.part(lambda d, f: d.ellipse((16, 10 + b, 27, 20 + b), fill=f), (20, 20 + 0, 28), flat=True)
    s.part(lambda d, f: d.polygon([(17, 15 + b), (26, 15 + b), (25, 20 + b), (18, 20 + b)], fill=f), SKIN)
    s.glow([(20, 14 + b), (21, 14 + b), (24, 14 + b), (25, 14 + b)], glow)
    return s.finish()


def arcanist(phase):
    """Mage: black-violet long coat with gold trim and glowing runes, silver hair, a floating spell orb."""
    s = Sprite()
    b = bob(phase)
    coat, inner, gold, mag, hair = (40, 30, 62), (78, 52, 120), (220, 176, 80), (255, 80, 200), (210, 214, 236)
    rim = (190, 130, 255)
    sw = [0, 1, 0, -1][phase]
    s.part(lambda d, f: d.polygon([(12, 18 + b), (28, 18 + b), (33 + sw, 47), (7 - sw, 47)], fill=f), coat, rim)  # coat
    s.px([(x, 46) for x in range(8 - sw, 33 + sw)], gold)
    s.px([(20, y) for y in range(20 + b, 46)], gold)  # front trim
    s.glow([(11, 40), (12, 38), (29, 40), (28, 38), (10, 43), (30, 43)], (200, 140, 255))  # hem runes
    s.part(lambda d, f: d.polygon([(15, 20 + b), (25, 20 + b), (24, 34 + b), (16, 34 + b)], fill=f), inner, rim)
    s.px([(x, 30 + b) for x in range(15, 26)], gold)
    # high collar
    s.part(lambda d, f: d.polygon([(12, 14 + b), (16, 18 + b), (24, 18 + b), (28, 14 + b), (28, 21 + b), (12, 21 + b)], fill=f), coat, rim)
    s.px([(12, 14 + b), (28, 14 + b), (13, 15 + b), (27, 15 + b)], gold)
    # arms: one raised, palm open towards the orb
    s.part(lambda d, f: d.rectangle((8, 22 + b, 12, 32 + b), fill=f), coat, rim)
    s.part(lambda d, f: d.polygon([(27, 22 + b), (31, 21 + b), (35, 15 + b), (33, 13 + b), (28, 18 + b)], fill=f), coat, rim)
    s.part(lambda d, f: d.ellipse((32, 11 + b, 36, 15 + b), fill=f), SKIN)
    # floating orb with orbiting sparks
    oy = 6 + b + [0, -1, -1, 0][phase]
    s.glow([(x, y) for x in range(33, 38) for y in range(oy, oy + 5) if (x - 35) ** 2 + (y - oy - 2) ** 2 <= 5], mag)
    s.glow([(35, oy + 1)], (255, 230, 250))
    a = phase * math.pi / 2
    for k in range(3):
        ang = a + k * 2 * math.pi / 3
        s.glow([(35 + round(5 * math.cos(ang)), oy + 2 + round(3 * math.sin(ang)))], (255, 170, 240))
    # head: silver hair swept to one side
    s.part(lambda d, f: d.ellipse((14, 5 + b, 26, 17 + b), fill=f), SKIN)
    s.part(lambda d, f: d.polygon([(13, 10 + b), (16, 3 + b), (25, 2 + b), (28, 7 + b), (27, 12 + b), (22, 8 + b), (17, 10 + b), (15, 16 + b)], fill=f), hair, rim)
    s.glow([(19, 11 + b), (23, 11 + b)], (230, 140, 255))  # glowing eyes
    return s.finish()


def shadow(phase):
    """Rogue: all black, long crimson scarf, twin daggers with a red glint, glowing red eyes."""
    s = Sprite()
    b = bob(phase)
    black, leather, red, steel = (26, 26, 34), (46, 42, 54), (210, 30, 50), (190, 200, 216)
    rim = (255, 70, 90)
    wave = [0, 2, 4, 2][phase]
    # long scarf trailing behind
    s.part(lambda d, f: d.polygon([(14, 16 + b), (18, 16 + b), (6, 26 + b + wave // 2), (1, 30 + b + wave), (3, 25 + b)], fill=f), red, rim)
    legs(s, phase, black, (18, 18, 24), rim=rim)
    s.part(lambda d, f: d.polygon([(13, 19 + b), (27, 19 + b), (26, 37 + b), (14, 37 + b)], fill=f), leather, rim)
    s.px([(x, 37 - (x - 14) + b - 6) for x in range(14, 26)], (80, 60, 50))  # cross strap
    s.px([(x, 33 + b) for x in range(14, 27)], (20, 20, 26))
    s.glow([(16, 33 + b)], red)
    # arms low and wide, daggers reversed
    s.part(lambda d, f: d.rectangle((9, 22 + b, 13, 31 + b), fill=f), black, rim)
    s.part(lambda d, f: d.polygon([(9, 31 + b), (11, 31 + b), (6, 40 + b), (4, 39 + b)], fill=f), steel, rim)
    s.glow([(5, 39 + b), (6, 38 + b)], rim)
    s.part(lambda d, f: d.rectangle((27, 21 + b, 31, 30 + b), fill=f), black, rim)
    s.part(lambda d, f: d.polygon([(30, 29 + b), (32, 29 + b), (38, 22 + b), (37, 21 + b)], fill=f), steel, rim)
    s.glow([(37, 22 + b), (36, 23 + b)], rim)
    # hood, mask and scarf wrap
    s.part(lambda d, f: d.polygon([(12, 9 + b), (20, 3 + b), (28, 9 + b), (28, 19 + b), (12, 19 + b)], fill=f), black, rim)
    s.part(lambda d, f: d.polygon([(16, 11 + b), (27, 11 + b), (26, 15 + b), (17, 15 + b)], fill=f), (16, 16, 22), flat=True)
    s.glow([(19, 13 + b), (20, 13 + b), (24, 13 + b), (25, 13 + b)], (255, 60, 70))
    s.part(lambda d, f: d.polygon([(13, 15 + b), (28, 15 + b), (27, 20 + b), (14, 20 + b)], fill=f), red, rim)
    return s.finish()



# ---- attack animations (v3) -------------------------------------------------------------------------

def blade_poly(hx, hy, ang, length, base_w=1.6, tip_w=0.4):
    a = math.radians(ang)
    dx, dy = math.cos(a), math.sin(a)
    px, py = -dy, dx
    tx, ty = hx + dx * length, hy + dy * length
    return [(hx + px * base_w, hy + py * base_w), (tx + px * tip_w, ty + py * tip_w), (tx + dx * 1.5, ty + dy * 1.5),
            (tx - px * tip_w, ty - py * tip_w), (hx - px * base_w, hy - py * base_w)]


def limb(s, x0, y0, x1, y1, color, width=4):
    s.part(lambda d, f: d.line((x0, y0, x1, y1), fill=f, width=width), color)
    s.part(lambda d, f: d.ellipse((x1 - 2, y1 - 2, x1 + 2, y1 + 2), fill=f), color)


# ---- knight: greatsword wind-up and cleave ---------------------------------------------------------------
KNIGHT = [  # hand x, y, sword angle (screen degrees, 0 = right, -90 = up), body lean
    (30, 31, -75, 0), (29, 19, -105, -1), (27, 17, -145, -1), (34, 28, 5, 1), (32, 34, 68, 2), (30, 31, -40, 0)]


def vanguard_attack(fr):
    s = Sprite()
    hx, hy, ang, lean = KNIGHT[fr]
    steel, plate, red, gold, cyan = (74, 82, 104), (112, 122, 146), (150, 22, 38), (214, 168, 70), (90, 240, 255)
    rim = (120, 200, 230)
    behind = False  # keep the blade in front so the wind-up reads

    def sword():
        s.part(lambda d, f: d.polygon(blade_poly(hx, hy, ang, 28, 2.4, 0.9), fill=f), (204, 214, 232), rim)
        a = math.radians(ang)
        gx, gy = -math.sin(a) * 5, math.cos(a) * 5
        s.part(lambda d, f: d.line((hx - gx, hy - gy, hx + gx, hy + gy), fill=f, width=3), gold)
        s.part(lambda d, f: d.line((hx, hy, hx - math.cos(a) * 5, hy - math.sin(a) * 5), fill=f, width=2), (70, 40, 30))
        if fr == 3:  # strike frame: bright edge
            s.glow([(round(hx + math.cos(a) * k), round(hy + math.sin(a) * k)) for k in range(6, 28)], (200, 250, 255))

    s.part(lambda d, f: d.polygon([(11 + lean, 20), (29 + lean, 20), (33 - lean, 46), (7 - lean, 46)], fill=f), red)
    s.px([(x, 46) for x in range(8, 33)], gold)
    legs(s, 0 if fr in (0, 5) else 1, steel, (44, 46, 60), rim=rim)
    if behind:
        sword()
    s.part(lambda d, f: d.polygon([(12 + lean, 20), (28 + lean, 20), (27 + lean, 38), (13 + lean, 38)], fill=f), plate, rim)
    s.part(lambda d, f: d.polygon([(15 + lean, 22), (25 + lean, 22), (23 + lean, 30), (17 + lean, 30)], fill=f), steel, rim)
    s.glow([(20 + lean, 25), (20 + lean, 26), (19 + lean, 26), (21 + lean, 26), (20 + lean, 27)], cyan)
    s.part(lambda d, f: d.ellipse((7 + lean, 18, 16 + lean, 26), fill=f), plate, rim)
    s.part(lambda d, f: d.rectangle((8 + lean, 26, 12 + lean, 34), fill=f), steel, rim)
    limb(s, 29 + lean, 22, hx, hy, steel)  # sword arm
    s.part(lambda d, f: d.ellipse((25 + lean, 18, 34 + lean, 26), fill=f), plate, rim)
    s.part(lambda d, f: d.polygon([(12 + lean, 9), (20 + lean, 4), (28 + lean, 9), (28 + lean, 19), (20 + lean, 22), (12 + lean, 19)], fill=f), plate, rim)
    s.part(lambda d, f: d.polygon([(19 + lean, 4), (21 + lean, 4), (22 + lean, 0), (18 + lean, 1)], fill=f), gold)
    s.glow([(x + lean, 13) for x in range(17, 27)] + [(x + lean, 14) for x in range(19, 26)], cyan)
    if not behind:
        sword()
    return s.finish()


# ---- ranger: bring the bow up, draw, release ----------------------------------------------------------
def ranger_attack(fr):
    if fr == 0:
        return ranger(0)
    s = Sprite()
    char, coat, teal, leather, glow = (40, 44, 54), (58, 64, 78), (40, 190, 170), (110, 76, 52), (120, 255, 220)
    rim = (100, 220, 200)
    draw = {1: 0, 2: 5, 3: 8, 4: 0, 5: 0}[fr]  # how far the string is pulled
    lean = -1 if fr == 4 else 0
    s.part(lambda d, f: d.polygon([(10 + lean, 18), (28 + lean, 18), (31, 46), (9, 46)], fill=f), char, rim)
    s.px([(x, 45) for x in range(10, 31)], teal)
    s.part(lambda d, f: d.rectangle((11 + lean, 12, 15 + lean, 30), fill=f), leather)  # quiver now on the far side
    legs(s, 1, (50, 52, 64), (34, 30, 30), rim=rim)
    s.part(lambda d, f: d.polygon([(13 + lean, 20), (27 + lean, 20), (26 + lean, 37), (14 + lean, 37)], fill=f), coat, rim)
    s.px([(x, 33) for x in range(14, 27)], leather)
    # scarf streams back on release
    tail = 6 if fr == 4 else 3
    s.part(lambda d, f: d.polygon([(13 + lean, 18), (27 + lean, 18), (26 + lean, 22), (14 + lean, 22)], fill=f), teal, rim)
    s.part(lambda d, f: d.polygon([(14 + lean, 19), (17 + lean, 19), (10 - tail, 25), (8 - tail, 23)], fill=f), teal, rim)
    # hood + face
    s.part(lambda d, f: d.polygon([(11 + lean, 10), (20 + lean, 3), (29 + lean, 9), (28 + lean, 20), (12 + lean, 20)], fill=f), char, rim)
    s.part(lambda d, f: d.ellipse((16 + lean, 10, 27 + lean, 20), fill=f), (20, 20, 28), flat=True)
    s.part(lambda d, f: d.polygon([(17 + lean, 15), (26 + lean, 15), (25 + lean, 20), (18 + lean, 20)], fill=f), SKIN)
    s.glow([(20 + lean, 14), (21 + lean, 14), (24 + lean, 14), (25 + lean, 14)], glow)
    # bow held out to the right, string drawn back towards the chest
    bx, by = 35 + lean, 28
    s.part(lambda d, f: d.arc((bx - 8, by - 17, bx + 6, by + 17), -80, 80, fill=f, width=3), (70, 46, 36), flat=True)
    sx = bx - 6 - draw
    vib = 1 if fr == 4 else 0
    s.glow([(round(bx - 7 + (sx - (bx - 7)) * (1 - abs(y - by) / 16)) + vib * ((y // 2) % 2), y) for y in range(by - 15, by + 16)], glow)
    limb(s, 27 + lean, 23, bx - 1, by, (92, 80, 74))  # bow arm, straight
    if draw:
        limb(s, 24 + lean, 23, sx, by, (92, 80, 74))  # drawing arm
        s.part(lambda d, f: d.line((sx, by, bx + 4, by), fill=f, width=1), (220, 210, 190), flat=True)  # arrow shaft
        tip = [(bx + 4, by), (bx + 5, by), (bx + 4, by - 1), (bx + 4, by + 1)]
        s.glow(tip, (255, 255, 255) if fr == 3 else glow)
        if fr == 3:  # charged: sparks around the tip
            s.glow([(bx + 6, by - 2), (bx + 3, by + 3), (bx + 7, by + 2)], glow)
    else:
        limb(s, 24 + lean, 23, 25 + lean, 30, (92, 80, 74))
    return s.finish()


# ---- arcanist: raise, charge, thrust ---------------------------------------------------------------------
def arcanist_attack(fr):
    if fr == 0:
        return arcanist(0)
    s = Sprite()
    coat, inner, gold, mag, hair = (40, 30, 62), (78, 52, 120), (220, 176, 80), (255, 80, 200), (210, 214, 236)
    rim = (190, 130, 255)
    lean = {1: -1, 2: -1, 3: 2, 4: 2, 5: 0}[fr]
    s.part(lambda d, f: d.polygon([(12 + lean, 18), (28 + lean, 18), (34, 47), (6, 47)], fill=f), coat, rim)
    s.px([(x, 46) for x in range(7, 34)], gold)
    s.px([(20 + lean // 2, y) for y in range(20, 46)], gold)
    runes = fr in (1, 2, 3)
    if runes:  # glowing circle at the feet while casting
        for k in range(10):
            a = k * math.pi / 5 + fr
            s.glow([(round(20 + 13 * math.cos(a)), round(47 + 3 * math.sin(a)))], (210, 150, 255))
    s.part(lambda d, f: d.polygon([(15 + lean, 20), (25 + lean, 20), (24 + lean, 34), (16 + lean, 34)], fill=f), inner, rim)
    s.px([(x, 30) for x in range(15 + lean, 26 + lean)], gold)
    s.part(lambda d, f: d.polygon([(12 + lean, 14), (16 + lean, 18), (24 + lean, 18), (28 + lean, 14), (28 + lean, 21), (12 + lean, 21)], fill=f), coat, rim)
    s.part(lambda d, f: d.ellipse((14 + lean, 5, 26 + lean, 17), fill=f), SKIN)
    s.part(lambda d, f: d.polygon([(13 + lean, 10), (16 + lean, 3), (25 + lean, 2), (28 + lean, 7), (27 + lean, 12), (22 + lean, 8), (17 + lean, 10), (15 + lean, 16)], fill=f), hair, rim)
    s.glow([(19 + lean, 11), (23 + lean, 11)], (255, 160, 255) if fr in (2, 3) else (230, 140, 255))
    if fr in (1, 2):  # both hands up, orb above, growing
        limb(s, 14 + lean, 21, 11 + lean, 9, (98, 70, 150))
        limb(s, 26 + lean, 21, 31 + lean, 8, (98, 70, 150))
        r = 3 if fr == 1 else 4
        ox, oy = 21 + lean, 1 + r
        s.glow([(x, y) for x in range(ox - r, ox + r + 1) for y in range(oy - r, oy + r + 1) if (x - ox) ** 2 + (y - oy) ** 2 <= r * r], mag)
        s.glow([(ox - 1, oy - 1)], (255, 240, 255))
        if fr == 2:
            s.glow([(ox - 6, oy + 2), (ox + 6, oy - 1), (ox + 4, oy + 5), (ox - 4, oy - 3)], (255, 180, 240))
    else:  # thrust forward (3, 4) or lowering (5)
        reach = {3: (38, 20), 4: (37, 21), 5: (32, 24)}[fr]
        limb(s, 26 + lean, 21, *reach, (98, 70, 150))
        limb(s, 14 + lean, 21, 11 + lean, 31, (98, 70, 150))
        if fr == 3:  # launch flash at the palm
            x, y = reach
            s.glow([(x + 2, y), (x + 3, y - 1), (x + 3, y + 1), (x + 4, y), (x + 1, y - 2), (x + 1, y + 2)], (255, 200, 250))
    return s.finish()


# ---- shadow: crouch, dash, cross slash -------------------------------------------------------------------
def shadow_attack(fr):
    if fr == 0:
        return shadow(0)
    s = Sprite()
    black, leather, red, steel = (26, 26, 34), (46, 42, 54), (210, 30, 50), (190, 200, 216)
    rim = (255, 70, 90)
    lean, drop = {1: (1, 2), 2: (3, 2), 3: (3, 1), 4: (2, 0), 5: (0, 0)}[fr]
    stream = {1: 3, 2: 10, 3: 8, 4: 5, 5: 2}[fr]
    # scarf streaming straight back while dashing
    s.part(lambda d, f: d.polygon([(14 + lean, 16 + drop), (18 + lean, 16 + drop), (7 - stream, 20 + drop), (2 - stream, 23 + drop)], fill=f), red, rim)
    legs(s, 1 if fr in (2, 3) else 0, black, (18, 18, 24), rim=rim, y_top=37)
    s.part(lambda d, f: d.polygon([(13 + lean, 19 + drop), (27 + lean, 19 + drop), (26 + lean, 37), (14 + lean, 37)], fill=f), leather, rim)
    s.px([(x, 33) for x in range(14, 27)], (20, 20, 26))
    # arms: daggers back while dashing, then two crossing slashes
    arms = {
        1: ((12, 30, 8, 34, 200), (28, 29, 24, 34, 160)),
        2: ((12, 28, 5, 30, 170), (28, 27, 22, 31, 170)),
        3: ((14, 24, 22, 14, -60), (28, 22, 36, 14, -40)),  # both up: wind-up of the cross
        4: ((14, 24, 30, 34, 40), (28, 22, 34, 36, 120)),  # slash down, crossing
        5: ((12, 24, 9, 31, 110), (28, 23, 31, 30, 70)),
    }[fr]
    for sx, sy, hx, hy, ang in arms:
        limb(s, sx + lean, sy + drop, hx + lean, hy + drop, black)
        s.part(lambda d, f, hx=hx, hy=hy, ang=ang: d.polygon(blade_poly(hx + lean, hy + drop, ang, 8, 1.2, 0.3), fill=f), steel, rim)
        if fr in (3, 4):
            a = math.radians(ang)
            s.glow([(round(hx + lean + math.cos(a) * 8), round(hy + drop + math.sin(a) * 8))], rim)
    s.part(lambda d, f: d.polygon([(12 + lean, 9 + drop), (20 + lean, 3 + drop), (28 + lean, 9 + drop), (28 + lean, 19 + drop), (12 + lean, 19 + drop)], fill=f), black, rim)
    s.part(lambda d, f: d.polygon([(16 + lean, 11 + drop), (27 + lean, 11 + drop), (26 + lean, 15 + drop), (17 + lean, 15 + drop)], fill=f), (16, 16, 22), flat=True)
    s.glow([(19 + lean, 13 + drop), (20 + lean, 13 + drop), (24 + lean, 13 + drop), (25 + lean, 13 + drop)], (255, 60, 70))
    s.part(lambda d, f: d.polygon([(13 + lean, 15 + drop), (28 + lean, 15 + drop), (27 + lean, 20 + drop), (14 + lean, 20 + drop)], fill=f), red, rim)
    return s.finish()


