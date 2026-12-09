import { describe, expect, it } from 'vitest';
import { parseTimescale, TIMESCALE } from './timescale';

describe('parseTimescale', () => {
  it('is normal speed when missing or invalid', () => {
    for (const raw of [null, '', '  ', 'abc', '0', '-1', 'NaN', 'Infinity'])
      expect(parseTimescale(raw)).toBe(1);
  });
  it('keeps values in range and clamps the rest', () => {
    expect(parseTimescale('0.1')).toBe(0.1);
    expect(parseTimescale('0.5')).toBe(0.5);
    expect(parseTimescale('0.001')).toBe(TIMESCALE.min);
    expect(parseTimescale('3')).toBe(TIMESCALE.max);
  });
});
