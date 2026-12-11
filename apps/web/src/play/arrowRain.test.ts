import { describe, expect, it } from 'vitest';
import { ARROW_COLOURS, LIMITS } from '../proto/renderer';
import { RAIN, rainArrows, type RainZone } from './arrowRain';

const zone: RainZone = { id: 'z1', x: 10, y: 20, radius: 1.7, at: 5 };

describe('arrow rain visuals', () => {
  it('shows nothing before the arrows start falling and after they have vanished', () => {
    expect(rainArrows(zone, zone.at - RAIN.fallSeconds - RAIN.spreadSeconds - 0.1)).toHaveLength(0);
    expect(rainArrows(zone, zone.at + RAIN.stickSeconds + 0.1)).toHaveLength(0);
  });

  it('arrows start high, come down, and end up stuck in the ground inside the circle', () => {
    const early = rainArrows(zone, zone.at - RAIN.fallSeconds * 0.6);
    expect(early.length).toBeGreaterThan(0);
    expect(Math.max(...early.map((a) => a.h))).toBeGreaterThan(RAIN.stuckHeight + 1);
    const stuck = rainArrows(zone, zone.at + 0.05);
    expect(stuck).toHaveLength(RAIN.arrows);
    for (const a of stuck) {
      expect(a.h).toBe(RAIN.stuckHeight);
      expect(Math.hypot(a.x - zone.x, a.y - zone.y)).toBeLessThanOrEqual(zone.radius);
    }
  });

  it('drops 16 arrows per zone, which the renderer has room for', () => {
    expect(RAIN.arrows).toBe(16);
    expect(RAIN.arrows).toBeLessThanOrEqual(LIMITS.arrows);
    expect(rainArrows(zone, zone.at + 0.05)).toHaveLength(16);
  });

  it('is deterministic', () => {
    expect(rainArrows(zone, 4.9)).toEqual(rainArrows(zone, 4.9));
  });

  it('gives neighbouring arrows different colours and uses every rainbow colour', () => {
    const a = rainArrows(zone, zone.at + 0.05);
    for (let i = 1; i < a.length; i++)
      expect(a[i]!.colour % ARROW_COLOURS).not.toBe(a[i - 1]!.colour % ARROW_COLOURS);
    expect(new Set(a.map((x) => x.colour % ARROW_COLOURS)).size).toBe(ARROW_COLOURS);
  });
});
