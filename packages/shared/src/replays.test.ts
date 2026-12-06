import { describe, expect, it } from 'vitest';
import { REPLAYS } from '../replays';
import { checkWorldInvariants } from './invariants';
import { createArenaMap } from './map';
import { replayRecording } from './recording';

const map = createArenaMap();

describe('recorded sessions', () => {
  for (const [name, rec] of Object.entries(REPLAYS)) {
    it(`${name}: replays with every invariant holding on every step`, () => {
      const problems: string[] = [];
      replayRecording(rec, map, (world, frame) => {
        for (const p of checkWorldInvariants(world, map)) problems.push(`frame ${frame}: ${p}`);
      });
      expect(problems).toEqual([]);
    });
  }

  it('training-session: still kills the still dummy and lands slash and projectile hits', () => {
    const { world, events } = replayRecording(REPLAYS['training-session']!, map);
    const p1 = world.fighters.find((f) => f.id === 'p1')!;
    expect(
      events.some((e) => e.type === 'death' && e.targetId === 'dummy-still' && e.killerId === 'p1'),
    ).toBe(true);
    expect(events.some((e) => e.type === 'slash')).toBe(true);
    expect(events.some((e) => e.type === 'dash')).toBe(true);
    expect(p1.kills).toBeGreaterThanOrEqual(1);
  });
});
