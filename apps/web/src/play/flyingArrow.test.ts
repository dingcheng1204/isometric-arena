import { describe, expect, it } from 'vitest';
import { FLYING_ARROW, flyingArrow, isFlyingArrow } from './flyingArrow';

const shot = { x: 0, y: 0, prevX: 0, prevY: 0, vx: 0, vy: 30 };

describe('flying arrow', () => {
  it('only piercing shots are drawn as arrows', () => {
    expect(isFlyingArrow({ ...shot, pierce: true })).toBe(true);
    expect(isFlyingArrow({ ...shot, pierce: false })).toBe(false);
    expect(isFlyingArrow(shot)).toBe(false);
  });

  it('points along the velocity with the tip ahead of the shot', () => {
    const a = flyingArrow({ ...shot, pierce: true }, 5, 2);
    expect(a.dx).toBeCloseTo(0);
    expect(a.dy).toBeCloseTo(1);
    expect(a.x).toBeCloseTo(5);
    expect(a.y).toBeCloseTo(2 + (FLYING_ARROW.lengthUnits * FLYING_ARROW.scale) / 2);
  });

  it('keeps a unit heading for diagonal shots and survives a zero velocity', () => {
    const d = flyingArrow({ ...shot, vx: 3, vy: 4, pierce: true }, 0, 0);
    expect(Math.hypot(d.dx, d.dy)).toBeCloseTo(1);
    const z = flyingArrow({ ...shot, vx: 0, vy: 0, pierce: true }, 0, 0);
    expect(Math.hypot(z.dx, z.dy)).toBeCloseTo(1);
  });
});
