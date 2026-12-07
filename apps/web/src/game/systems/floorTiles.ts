// Which ground tile goes where (frames of public/assets/world/tiles.png, tools/art/world.py):
// glowing runes on the spawn points, a flagstone ring around the middle (where the pillars stand), darker
// grass along the border, and grass everywhere else, the variant picked by a fixed hash so the floor looks
// the same every time.

import type { ArenaMap } from '@arena/shared';

export const FLOOR_TILE = { width: 64, height: 32 } as const;
export const TILE_FRAMES = { grass: [0, 1, 2, 3], edge: [4, 5], stone: [6, 7, 8], spawn: 9 } as const;
/** The flagstone ring: tiles whose centre is this far from the map's centre, in tiles. */
export const STONE_RING = { inner: 2.6, outer: 5.6 } as const;

function hash(tx: number, ty: number): number {
  let h = Math.imul(tx, 73856093) ^ Math.imul(ty, 19349663);
  h = Math.imul(h ^ (h >>> 13), 0x5bd1e995);
  return (h ^ (h >>> 15)) >>> 0;
}

export function floorFrame(map: ArenaMap, tx: number, ty: number): number {
  const cx = tx + 0.5;
  const cy = ty + 0.5;
  if (map.spawns.some((s) => Math.abs(s.x - cx) < 1e-6 && Math.abs(s.y - cy) < 1e-6))
    return TILE_FRAMES.spawn;
  const h = hash(tx, ty);
  const d = Math.hypot(cx - map.width / 2, cy - map.height / 2);
  if (d >= STONE_RING.inner && d <= STONE_RING.outer) return TILE_FRAMES.stone[h % TILE_FRAMES.stone.length]!;
  if (tx === 0 || ty === 0 || tx === map.width - 1 || ty === map.height - 1)
    return TILE_FRAMES.edge[h % TILE_FRAMES.edge.length]!;
  return TILE_FRAMES.grass[h % TILE_FRAMES.grass.length]!;
}
