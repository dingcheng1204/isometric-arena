# Art tools

All game art is original and drawn in code (Python + Pillow), in the cool-palette style approved from the
v2/v3 samples. The generated PNGs are committed under `apps/web/public/assets/`; rerun a script after
changing it:

```sh
pip install pillow
python3 tools/art/sprites.py   # characters → assets/chars/<class>.png + <class>_glow.png
python3 tools/art/world.py     # map       → assets/world/tiles.png, obstacles.png
```

- `characters.py` — shading helpers (4-step ramp, rim light, outline, emissive layer) and the four classes'
  front view: walk phases and the 6-frame attack swing.
- `sprites.py` — builds the sheets: front and back view (the back is the front body with the class's
  back drawn over it: cape, helmet, hood, hair), idle, walk, attack, hurt and down. 40×52 frames, feet at
  (20, 48). Layout in `apps/web/src/game/entities/characterArt.ts`.
- `world.py` — 64×32 ground tiles (grass, border grass, flagstones, spawn rune) and the obstacles (pillar,
  wall, rock, tree) in 80×128 cells with the tile centre at (40, 112).

Never paste in sprites, sounds or maps from other games (CLAUDE.md rule 8).
