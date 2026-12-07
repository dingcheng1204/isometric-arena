import { describe, expect, it } from 'vitest';
import { classFromSearch } from './classChoice';

describe('classFromSearch', () => {
  it('reads a known class and ignores anything else', () => {
    expect(classFromSearch('?class=mage')).toBe('mage');
    expect(classFromSearch('?room=x&class=rogue')).toBe('rogue');
    expect(classFromSearch('?class=classic')).toBeNull();
    expect(classFromSearch('?class=wizard')).toBeNull();
    expect(classFromSearch('')).toBeNull();
  });
});
