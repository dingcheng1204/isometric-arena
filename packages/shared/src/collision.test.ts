import { describe, expect, it } from 'vitest';
import { PLAYER_RADIUS, SIM_DT } from './constants';
import { moveWithCollision, resolveCircle } from './collision';
import { NO_KEYS } from './input';
import { createArenaMap, isBlocked, type ArenaMap } from './map';
import { stepMovement } from './movement';

function mapWith(blockedTiles: Array<[number, number]>, size = 10): ArenaMap {
  const blocked = new Uint8Array(size * size);
  for (const [x, y] of blockedTiles) blocked[y * size + x] = 1;
  return { width: size, height: size, blocked, obstacles: [], spawns: [] };
}

const R = PLAYER_RADIUS;

describe('resolveCircle', () => {
  it('leaves a free position untouched', () => {
    expect(resolveCircle(mapWith([]), 5.5, 5.5, R)).toEqual({ x: 5.5, y: 5.5 });
  });

  it('keeps the circle inside the map bounds', () => {
    const p = resolveCircle(mapWith([]), -3, 20, R);
    expect(p.x).toBeCloseTo(R, 12);
    expect(p.y).toBeCloseTo(10 - R, 12);
  });

  it('pushes a circle out of a blocked tile', () => {
    // Tile (5,5) spans x∈[5,6]; a circle centred at 4.9 overlaps it and must end at 5 - R.
    const p = resolveCircle(mapWith([[5, 5]]), 4.9, 5.5, R);
    expect(p.x).toBeCloseTo(5 - R, 9);
    expect(p.y).toBeCloseTo(5.5, 9);
  });

  it('pushes a centre that is inside a tile out through the nearest edge', () => {
    const p = resolveCircle(mapWith([[5, 5]]), 5.9, 5.5, R);
    expect(p.x).toBeCloseTo(6 + R, 9);
  });
});

describe('moveWithCollision', () => {
  it('cannot walk through a wall', () => {
    const map = mapWith([
      [5, 4],
      [5, 5],
      [5, 6],
    ]);
    let x = 3.5;
    const y = 5.5;
    for (let i = 0; i < 200; i++) x = moveWithCollision(map, x, y, 0.05, 0, R).x;
    expect(x).toBeLessThanOrEqual(5 - R + 1e-9);
  });

  it('slides along a wall when moving diagonally into it', () => {
    const map = mapWith([
      [5, 0],
      [5, 1],
      [5, 2],
      [5, 3],
      [5, 4],
      [5, 5],
      [5, 6],
      [5, 7],
      [5, 8],
      [5, 9],
    ]);
    let p = { x: 4.5, y: 2.5 };
    for (let i = 0; i < 40; i++) p = moveWithCollision(map, p.x, p.y, 0.05, 0.05, R);
    expect(p.x).toBeLessThanOrEqual(5 - R + 1e-9);
    expect(p.y).toBeGreaterThan(4); // still made progress along y
  });
});

describe('stepMovement with collision', () => {
  it('stops velocity on the blocked axis', () => {
    // A full-height wall at x = 5. Screen right+down (D+S) is mostly world +x (plus some +y).
    const map = mapWith(Array.from({ length: 10 }, (_, y) => [5, y] as [number, number]));
    let s = { x: 4.5, y: 1.5, vx: 0, vy: 0 };
    const keys = { ...NO_KEYS, right: true, down: true };
    for (let i = 0; i < 120; i++) s = stepMovement(s, keys, SIM_DT, map);
    expect(s.x).toBeLessThanOrEqual(5 - R + 1e-9);
    expect(s.vx).toBe(0);
  });
});

describe('createArenaMap', () => {
  it('is deterministic', () => {
    const a = createArenaMap();
    const b = createArenaMap();
    expect(Array.from(a.blocked)).toEqual(Array.from(b.blocked));
    expect(a.obstacles).toEqual(b.obstacles);
  });

  it('has 8 spawns, all on free tiles with room for a player', () => {
    const m = createArenaMap();
    expect(m.spawns).toHaveLength(8);
    for (const s of m.spawns) {
      expect(isBlocked(m, Math.floor(s.x), Math.floor(s.y))).toBe(false);
      expect(resolveCircle(m, s.x, s.y, R)).toEqual(s);
    }
  });

  it('marks every obstacle tile as blocked, one obstacle per tile', () => {
    const m = createArenaMap();
    const seen = new Set<string>();
    for (const o of m.obstacles) {
      expect(isBlocked(m, o.tx, o.ty)).toBe(true);
      const key = `${o.tx},${o.ty}`;
      expect(seen.has(key)).toBe(false);
      seen.add(key);
    }
    expect(m.blocked.reduce((n, v) => n + v, 0)).toBe(m.obstacles.length);
  });
});
