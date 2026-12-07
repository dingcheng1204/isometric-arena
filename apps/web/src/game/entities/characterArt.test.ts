import { describe, expect, it } from 'vitest';
import { animKey, facingFromAngle, sheetKey } from './characterArt';

describe('facingFromAngle', () => {
  it('faces the camera when aiming down the screen, away when aiming up, mirrored to the left', () => {
    // World +x is screen down-right, world -x is screen up-left, world +y screen down-left, -y up-right.
    expect(facingFromAngle(0)).toEqual({ view: 'front', flipX: false });
    expect(facingFromAngle(Math.PI)).toEqual({ view: 'back', flipX: true });
    expect(facingFromAngle(Math.PI / 2)).toEqual({ view: 'front', flipX: true });
    expect(facingFromAngle(-Math.PI / 2)).toEqual({ view: 'back', flipX: false });
    // Straight down the screen (world +x+y) faces the camera.
    expect(facingFromAngle(Math.PI / 4).view).toBe('front');
  });
});

describe('sheet keys', () => {
  it('names sheets and animations per class, classic borrowing the mage', () => {
    expect(sheetKey('rogue')).toBe('char-rogue');
    expect(sheetKey('classic')).toBe('char-mage');
    expect(animKey('knight', 'back', 'walk')).toBe('char-knight-back-walk');
  });
});
