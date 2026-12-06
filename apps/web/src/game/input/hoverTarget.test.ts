import { describe, expect, it } from 'vitest';
import { pickHoverTarget, SPRITE_BOXES, type HoverCandidate } from './hoverTarget';

const c = (id: string, feetX: number, feetY: number, depth: number): HoverCandidate => ({
  id,
  feetX,
  feetY,
  depth,
  box: SPRITE_BOXES.dummy,
});

describe('pickHoverTarget', () => {
  it('picks a fighter when the cursor is on its body, above the feet', () => {
    expect(pickHoverTarget(400, 280, [c('d', 400, 300, 1)], 1)?.id).toBe('d');
  });

  it('picks nothing when the cursor is beside or far above the sprite', () => {
    expect(pickHoverTarget(430, 280, [c('d', 400, 300, 1)], 1)).toBeNull();
    expect(pickHoverTarget(400, 240, [c('d', 400, 300, 1)], 1)).toBeNull();
  });

  it('scales the box with the camera zoom', () => {
    // 40 px above the feet: inside at zoom 1 (top −46), outside at zoom 0.5 (top −23), inside at zoom 2.
    expect(pickHoverTarget(400, 260, [c('d', 400, 300, 1)], 1)?.id).toBe('d');
    expect(pickHoverTarget(400, 260, [c('d', 400, 300, 1)], 0.5)).toBeNull();
    expect(pickHoverTarget(400, 220, [c('d', 400, 300, 1)], 2)?.id).toBe('d');
  });

  it('prefers the sprite drawn on top when two overlap', () => {
    const back = c('back', 400, 300, 10);
    const front = c('front', 405, 310, 12);
    expect(pickHoverTarget(402, 290, [back, front], 1)?.id).toBe('front');
    expect(pickHoverTarget(402, 290, [front, back], 1)?.id).toBe('front');
  });
});
