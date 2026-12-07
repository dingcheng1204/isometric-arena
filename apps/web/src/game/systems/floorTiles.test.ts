import { describe, expect, it } from 'vitest';
import { createArenaMap } from '@arena/shared';
import { floorFrame, TILE_FRAMES } from './floorTiles';

describe('floorFrame', () => {
  const map = createArenaMap();
  it('marks every spawn with the rune tile', () => {
    for (const s of map.spawns)
      expect(floorFrame(map, Math.floor(s.x), Math.floor(s.y))).toBe(TILE_FRAMES.spawn);
  });
  it('lays flagstones around the middle, edge grass on the border, grass elsewhere; same every time', () => {
    const c = Math.floor(map.width / 2);
    expect(TILE_FRAMES.stone).toContain(floorFrame(map, c + 3, c));
    expect(TILE_FRAMES.edge).toContain(floorFrame(map, 0, 10));
    expect(TILE_FRAMES.grass).toContain(floorFrame(map, 10, 10));
    expect(floorFrame(map, 10, 10)).toBe(floorFrame(map, 10, 10));
    const variants = new Set<number>();
    for (let x = 1; x < 12; x++) variants.add(floorFrame(map, x, 1));
    expect(variants.size).toBeGreaterThan(1);
  });
});
