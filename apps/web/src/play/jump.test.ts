import { describe, expect, it } from 'vitest';
import { dashProgress, jumpLift } from './jump';

describe('jumpLift', () => {
  it('is on the ground at both ends and highest in the middle', () => {
    expect(jumpLift(0, 1.4)).toBe(0);
    expect(jumpLift(1, 1.4)).toBe(0);
    expect(jumpLift(0.5, 1.4)).toBeCloseTo(1.4, 6);
    expect(jumpLift(0.25, 1.4)).toBeLessThan(jumpLift(0.5, 1.4));
  });
  it('stays on the ground outside the arc', () => {
    expect(jumpLift(-0.2, 1)).toBe(0);
    expect(jumpLift(1.5, 1)).toBe(0);
  });
});

describe('dashProgress', () => {
  it('runs 0 to 1 over the duration', () => {
    expect(dashProgress(1.5, 0.5, 1)).toBeCloseTo(0, 6);
    expect(dashProgress(1.5, 0.5, 1.25)).toBeCloseTo(0.5, 6);
    expect(dashProgress(1.5, 0.5, 1.5)).toBeCloseTo(1, 6);
  });
});
