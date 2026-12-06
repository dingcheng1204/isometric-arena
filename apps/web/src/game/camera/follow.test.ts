import { describe, expect, it } from 'vitest';
import { followFactor, nextScroll } from './follow';

describe('followFactor', () => {
  it('equals the per-frame lerp at 60 FPS', () => {
    expect(followFactor(0.15, 1 / 60)).toBeCloseTo(0.15, 12);
  });

  it('covers the same distance per second at any frame rate', () => {
    const remaining = (fps: number) => {
      let r = 1;
      for (let i = 0; i < fps; i++) r *= 1 - followFactor(0.15, 1 / fps);
      return r;
    };
    expect(remaining(30)).toBeCloseTo(remaining(60), 10);
    expect(remaining(144)).toBeCloseTo(remaining(60), 10);
  });

  it('handles the edges', () => {
    expect(followFactor(1, 0.016)).toBe(1);
    expect(followFactor(0, 0.016)).toBe(0);
  });
});

describe('nextScroll', () => {
  it('centres the target with factor 1', () => {
    expect(nextScroll(0, 0, 500, 300, 800, 600, 1)).toEqual({ x: 100, y: 0 });
  });

  it('moves part of the way with a smaller factor', () => {
    const s = nextScroll(0, 0, 500, 300, 800, 600, 0.5);
    expect(s.x).toBeCloseTo(50, 12);
    expect(s.y).toBeCloseTo(0, 12);
  });
});
