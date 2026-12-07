import { describe, expect, it } from 'vitest';
import type { CombatEvent } from '@arena/shared';
import { FEEL } from '../config/gameConfig';
import { reactTo, shakeOffset } from './feelRules';

const pos: Record<string, { x: number; y: number }> = {
  me: { x: 5, y: 5 },
  foe: { x: 7, y: 5 },
  far: { x: 5 + FEEL.hearingRange + 3, y: 5 },
};
const posOf = (id: string) => pos[id];
const hit = (targetId: string, sourceId: string): CombatEvent => ({
  type: 'hit',
  targetId,
  sourceId,
  damage: 10,
  hpAfter: 50,
  x: 0,
  y: 0,
});

describe('reactTo', () => {
  it('quiet events give no reaction', () => {
    expect(reactTo([], 'me', posOf)).toEqual({ hitStopMs: 0, shake: null, sounds: [] });
  });

  it('being hit: hit-stop, shake and the hurt sound', () => {
    const r = reactTo([hit('me', 'foe')], 'me', posOf);
    expect(r.hitStopMs).toBe(FEEL.hitStopMs.taken);
    expect(r.shake).toEqual(FEEL.shake.taken);
    expect(r.sounds).toEqual(['hurt']);
  });

  it('landing a missile: short hit-stop, no shake', () => {
    const r = reactTo([hit('foe', 'me')], 'me', posOf);
    expect(r.hitStopMs).toBe(FEEL.hitStopMs.dealt);
    expect(r.shake).toBeNull();
    expect(r.sounds).toEqual(['hit']);
  });

  it('landing a slash hits harder than a missile and shakes', () => {
    const r = reactTo([{ type: 'slash', fighterId: 'me', angle: 0, hits: 1 }, hit('foe', 'me')], 'me', posOf);
    expect(r.hitStopMs).toBe(FEEL.hitStopMs.slash);
    expect(r.hitStopMs).toBeGreaterThan(FEEL.hitStopMs.dealt);
    expect(r.shake).toEqual(FEEL.shake.slashLanded);
    expect(r.sounds.sort()).toEqual(['hit', 'slash']);
  });

  it('a kill outweighs the hit that caused it', () => {
    const r = reactTo([hit('foe', 'me'), { type: 'death', targetId: 'foe', killerId: 'me' }], 'me', posOf);
    expect(r.hitStopMs).toBe(FEEL.hitStopMs.kill);
    expect(r.shake).toEqual(FEEL.shake.kill);
    expect(r.sounds).toContain('kill');
  });

  it('dying shakes hardest', () => {
    const r = reactTo([hit('me', 'foe'), { type: 'death', targetId: 'me', killerId: 'foe' }], 'me', posOf);
    expect(r.shake).toEqual(FEEL.shake.died);
    expect(r.sounds).toContain('death');
  });

  it('fights between others: nearby ones are heard but never freeze or shake my screen', () => {
    const r = reactTo(
      [{ type: 'attack', fighterId: 'foe', projectileId: 'p1' }, hit('far', 'foe')],
      'me',
      posOf,
    );
    expect(r.hitStopMs).toBe(0);
    expect(r.shake).toBeNull();
    expect(r.sounds).toEqual(['shoot']); // the far target's hit is out of hearing range
  });

  it('far-away actions are silent', () => {
    const r = reactTo([{ type: 'dash', fighterId: 'far' }], 'me', posOf);
    expect(r.sounds).toEqual([]);
  });
});

describe('reactTo — class skills', () => {
  it('an ultimate is announced, and landing it shakes like a kill', () => {
    const r = reactTo(
      [
        { type: 'cast', fighterId: 'me', angle: 0, endsAt: 1, skill: 'knight.quake', slot: 'r' },
        { type: 'slash', fighterId: 'me', angle: 0, hits: 2, skill: 'knight.quake', x: 5, y: 5 },
        hit('foe', 'me'),
      ],
      'me',
      posOf,
    );
    expect(r.sounds).toContain('ult');
    expect(r.shake).toEqual(FEEL.shake.kill);
    expect(r.hitStopMs).toBe(FEEL.hitStopMs.slash);
  });

  it('an area attack going off nearby booms; blinks have their own sound', () => {
    const r = reactTo(
      [
        { type: 'slash', fighterId: 'foe', angle: 0, hits: 0, skill: 'mage.meteor', x: 6, y: 5 },
        { type: 'blink', fighterId: 'foe', skill: 'mage.blink', fromX: 7, fromY: 5, toX: 9, toY: 5 },
      ],
      'me',
      posOf,
    );
    expect(r.sounds.sort()).toEqual(['blink', 'boom']);
  });

  it('a far-away explosion is silent', () => {
    const r = reactTo(
      [{ type: 'slash', fighterId: 'foe', angle: 0, hits: 0, skill: 'ranger.rain', x: 40, y: 40 }],
      'me',
      posOf,
    );
    expect(r.sounds).toEqual([]);
  });
});

describe('shakeOffset', () => {
  it('is zero outside the shake and decays to nothing', () => {
    expect(shakeOffset(-1, 5, 100)).toEqual({ x: 0, y: 0 });
    expect(shakeOffset(100, 5, 100)).toEqual({ x: 0, y: 0 });
    let early = 0;
    let late = 0;
    for (let t = 0; t < 30; t++) {
      const o = shakeOffset(t, 5, 100);
      expect(Math.abs(o.x)).toBeLessThanOrEqual(5); // amp bounds each axis
      expect(Math.abs(o.y)).toBeLessThanOrEqual(5);
      early = Math.max(early, Math.hypot(o.x, o.y));
    }
    for (let t = 80; t < 100; t++) {
      const o = shakeOffset(t, 5, 100);
      late = Math.max(late, Math.hypot(o.x, o.y));
    }
    expect(early).toBeGreaterThan(2);
    expect(late).toBeLessThan(0.3);
  });
});
