import { describe, expect, it } from 'vitest';
import { trailMarks } from './blinkTrail';

const tune = { seconds: 0.3, spacing: 0.75, radius: 0.6 };
const tr = { fromX: 0, fromY: 0, toX: 3, toY: 0, bornAt: 1 };

describe('trailMarks', () => {
  it('lays rings from start to end, spaced', () => {
    const m = trailMarks(tr, 1, tune);
    expect(m).toHaveLength(5);
    expect(m[0]).toMatchObject({ x: 0, y: 0, r: 0.6 });
    expect(m[4]?.x).toBeCloseTo(3);
  });
  it('shrinks over time and ends', () => {
    expect(trailMarks(tr, 1.15, tune)[0]?.r).toBeCloseTo(0.3);
    expect(trailMarks(tr, 1.3, tune)).toEqual([]);
    expect(trailMarks(tr, 0.5, tune)).toEqual([]);
  });
  it('a zero-length hop (blocked by a wall) leaves nothing', () => {
    expect(trailMarks({ ...tr, toX: 0 }, 1, tune)).toEqual([]);
  });
});
