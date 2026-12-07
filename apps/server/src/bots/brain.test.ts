import { describe, expect, it } from 'vitest';
import { keysToWorldDir, NO_KEYS, type MoveKeys } from '@arena/shared';
import { keysToward, prng } from './brain';

describe('bot brain helpers', () => {
  it('keysToward picks the keys whose world direction matches, for all 8 key directions', () => {
    const dirs: MoveKeys[] = [
      { ...NO_KEYS, up: true },
      { ...NO_KEYS, up: true, right: true },
      { ...NO_KEYS, right: true },
      { ...NO_KEYS, down: true, right: true },
      { ...NO_KEYS, down: true },
      { ...NO_KEYS, down: true, left: true },
      { ...NO_KEYS, left: true },
      { ...NO_KEYS, up: true, left: true },
    ];
    for (const keys of dirs) {
      const w = keysToWorldDir(keys);
      expect(keysToward(w.x, w.y), JSON.stringify(keys)).toEqual(keys);
    }
    expect(keysToward(0, 0)).toEqual(NO_KEYS);
  });

  it('prng is deterministic per seed and stays in [0, 1)', () => {
    const a = prng(7);
    const b = prng(7);
    const xs = Array.from({ length: 1000 }, () => a());
    expect(xs).toEqual(Array.from({ length: 1000 }, () => b()));
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...xs)).toBeLessThan(1);
    expect(prng(8)()).not.toBe(prng(7)());
  });
});
