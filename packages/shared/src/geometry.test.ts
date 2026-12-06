import { describe, expect, it } from 'vitest';
import { angleDiff, inSector, segmentCircleHit, triangleWave } from './geometry';

describe('segmentCircleHit', () => {
  it('finds the first contact along the segment', () => {
    // Moving along +x from 0 to 10 towards a circle of radius 1 at x = 5 → contact at x = 4 (t = 0.4).
    expect(segmentCircleHit(0, 0, 10, 0, 5, 0, 1)).toBeCloseTo(0.4, 12);
  });

  it('returns null when the segment misses or stops short', () => {
    expect(segmentCircleHit(0, 0, 10, 0, 5, 2, 1)).toBeNull();
    expect(segmentCircleHit(0, 0, 3, 0, 5, 0, 1)).toBeNull();
  });

  it('counts starting inside as t = 0', () => {
    expect(segmentCircleHit(5, 0, 10, 0, 5, 0, 1)).toBe(0);
  });

  it('handles a zero-length segment', () => {
    expect(segmentCircleHit(0, 0, 0, 0, 5, 0, 1)).toBeNull();
  });
});

describe('angleDiff', () => {
  it('wraps around ±π', () => {
    expect(angleDiff(Math.PI - 0.1, -Math.PI + 0.1)).toBeCloseTo(0.2, 12);
    expect(angleDiff(0, Math.PI)).toBeCloseTo(Math.PI, 12);
    expect(angleDiff(7 * Math.PI, Math.PI)).toBeCloseTo(0, 12);
  });
});

describe('inSector', () => {
  const arc = (Math.PI * 2) / 3; // 120°
  it('includes points inside range and arc', () => {
    expect(inSector(0, 0, 2, 0, arc, 1.5, 0)).toBe(true);
    expect(inSector(0, 0, 2, 0, arc, 1, Math.tan(Math.PI / 3 - 0.01))).toBe(true);
  });
  it('excludes points out of range or outside the arc', () => {
    expect(inSector(0, 0, 2, 0, arc, 2.1, 0)).toBe(false);
    expect(inSector(0, 0, 2, 0, arc, -1, 0)).toBe(false);
    expect(inSector(0, 0, 2, 0, arc, 0.5, 1.5)).toBe(false); // ~72° off-axis
  });
});

describe('triangleWave', () => {
  it('goes 0 → 1 → 0 over one period', () => {
    expect(triangleWave(0, 4)).toBe(0);
    expect(triangleWave(1, 4)).toBeCloseTo(0.5, 12);
    expect(triangleWave(2, 4)).toBeCloseTo(1, 12);
    expect(triangleWave(3, 4)).toBeCloseTo(0.5, 12);
    expect(triangleWave(4, 4)).toBeCloseTo(0, 12);
  });
});
