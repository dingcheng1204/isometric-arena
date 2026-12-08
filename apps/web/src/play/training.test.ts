import { describe, expect, it } from 'vitest';
import { isBlocked, NO_INPUT, SIM_DT, stepWorld, TURRET } from '@arena/shared';
import { generateWorld, walkable } from '../proto/world';
import { createWildTraining, mapFromTerrain, nearestOpen } from './training';

describe('training ground on generated land', () => {
  for (const seed of [2026, 7, 99, 12345]) {
    it(`seed ${seed}: the map matches the terrain and everyone stands on open tiles`, () => {
      const terrain = generateWorld(seed);
      const map = mapFromTerrain(terrain);
      for (let i = 0; i < 400; i++) {
        const x = (i * 37) % terrain.size;
        const y = (i * 91) % terrain.size;
        expect(isBlocked(map, x, y)).toBe(!walkable(terrain, x + 0.5, y + 0.5));
      }
      const world = createWildTraining(map, 1);
      expect(world.fighters.map((f) => f.kind)).toEqual(['player', 'dummy', 'dummy', 'turret']);
      for (const f of world.fighters) expect(isBlocked(map, Math.floor(f.x), Math.floor(f.y))).toBe(false);
    });
  }

  it('the turret cannot reach the spawn, so standing still is safe', () => {
    const map = mapFromTerrain(generateWorld(2026));
    const world = createWildTraining(map, 1);
    const p = world.fighters[0]!;
    const t = world.fighters.find((f) => f.kind === 'turret')!;
    expect(Math.hypot(t.x - p.x, t.y - p.y)).toBeGreaterThan(TURRET.range);
    for (let i = 0; i < 200; i++) stepWorld(world, { p1: NO_INPUT }, SIM_DT, map);
    expect(world.fighters[0]!.hp).toBe(world.fighters[0]!.maxHp);
  });

  it('nearestOpen returns the spot itself when open, else the closest open tile', () => {
    const map = { width: 5, height: 5, blocked: new Uint8Array(25), obstacles: [], spawns: [] };
    expect(nearestOpen(map, 2.5, 2.5)).toEqual({ x: 2.5, y: 2.5 });
    map.blocked[2 * 5 + 2] = 1;
    const p = nearestOpen(map, 2.5, 2.5);
    expect(Math.hypot(p.x - 2.5, p.y - 2.5)).toBe(1);
  });
});
