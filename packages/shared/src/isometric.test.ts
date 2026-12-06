import { describe, expect, it } from 'vitest';
import { screenDirToWorld, screenToWorld, worldToScreen } from './isometric';

const EPS = 1e-9;

describe('worldToScreen', () => {
  it('maps the origin to the origin', () => {
    expect(worldToScreen(0, 0)).toEqual({ x: 0, y: 0 });
  });

  it('matches the blueprint formula on known points', () => {
    expect(worldToScreen(1, 0)).toEqual({ x: 32, y: 16 });
    expect(worldToScreen(0, 1)).toEqual({ x: -32, y: 16 });
    expect(worldToScreen(1, 1)).toEqual({ x: 0, y: 32 });
    expect(worldToScreen(3, 1)).toEqual({ x: 64, y: 64 });
    expect(worldToScreen(-2, 5)).toEqual({ x: -224, y: 48 });
  });

  it('respects a custom tile size', () => {
    expect(worldToScreen(1, 0, { width: 128, height: 64 })).toEqual({ x: 64, y: 32 });
  });
});

describe('screenToWorld', () => {
  it('inverts the known points', () => {
    expect(screenToWorld(32, 16)).toEqual({ x: 1, y: 0 });
    expect(screenToWorld(-32, 16)).toEqual({ x: 0, y: 1 });
    expect(screenToWorld(0, 32)).toEqual({ x: 1, y: 1 });
  });

  it('round-trips world → screen → world within float tolerance', () => {
    // Deterministic pseudo-random points, including negatives and fractions.
    let s = 12345;
    const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648) * 200 - 100;
    for (let i = 0; i < 1000; i++) {
      const x = rnd();
      const y = rnd();
      const sc = worldToScreen(x, y);
      const w = screenToWorld(sc.x, sc.y);
      expect(Math.abs(w.x - x)).toBeLessThan(EPS);
      expect(Math.abs(w.y - y)).toBeLessThan(EPS);
    }
  });

  it('round-trips screen → world → screen within float tolerance', () => {
    for (const [sx, sy] of [
      [0, 0],
      [17.25, -3.5],
      [-960, 480],
      [1234.5, 987.25],
    ] as const) {
      const w = screenToWorld(sx, sy);
      const back = worldToScreen(w.x, w.y);
      expect(back.x).toBeCloseTo(sx, 9);
      expect(back.y).toBeCloseTo(sy, 9);
    }
  });
});

describe('screenDirToWorld', () => {
  it('maps screen up to world (−1, −1) direction', () => {
    const d = screenDirToWorld(0, -1);
    expect(d.x).toBeLessThan(0);
    expect(d.x).toBeCloseTo(d.y, 12);
  });

  it('maps screen right to world (+1, −1) direction', () => {
    const d = screenDirToWorld(1, 0);
    expect(d.x).toBeGreaterThan(0);
    expect(d.x).toBeCloseTo(-d.y, 12);
  });
});
