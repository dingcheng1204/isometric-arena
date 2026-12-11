import { describe, expect, it } from 'vitest';
import { boltLook } from './flyingArrow';

describe('boltLook', () => {
  it('draws the piercing shot as an arrow pointing the way it flies', () => {
    const l = boltLook({ skill: 'ranger.pierce', vx: 0, vy: -30 })!;
    expect(l.dx).toBeCloseTo(0);
    expect(l.dy).toBeCloseTo(-1);
    expect(l.streak).toBeGreaterThan(0);
  });
  it('leaves other shots as dots', () => {
    expect(boltLook({ skill: 'ranger.basic', vx: 10, vy: 0 })).toBeNull();
    expect(boltLook({ vx: 10, vy: 0 })).toBeNull();
  });
});
