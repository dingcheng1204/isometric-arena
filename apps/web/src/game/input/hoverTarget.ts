// Cursor-over-sprite targeting. In an isometric view the ground point under the cursor is not where a
// character's body is drawn: pointing at a dummy's chest aims at the ground *behind* it and misses.
// So when the cursor is over a character's sprite, aim at that character's feet instead. This only changes
// how the client turns the cursor into an aim angle; hits are still decided by the simulation.

/** Sprite box around a fighter's feet, in iso pixels at zoom 1 (x centred, y negative = up). */
export interface SpriteBox {
  halfWidth: number;
  top: number;
  bottom: number;
}

export const SPRITE_BOXES: Record<'player' | 'dummy' | 'turret', SpriteBox> = {
  // 40×52 class sprites, feet 4 px above the bottom; the helmet crest / hat reaches ~50 px up.
  player: { halfWidth: 14, top: -50, bottom: 6 },
  dummy: { halfWidth: 14, top: -46, bottom: 6 },
  turret: { halfWidth: 18, top: -56, bottom: 8 },
};

export interface HoverCandidate {
  id: string;
  /** Feet position in game-canvas pixels (after the camera). */
  feetX: number;
  feetY: number;
  /** Draw order: when boxes overlap, the one drawn on top wins. */
  depth: number;
  box: SpriteBox;
}

/**
 * The candidate whose sprite box contains the cursor (game-canvas pixels), preferring the one drawn on top.
 * `zoom` scales the boxes like the camera scales the sprites.
 */
export function pickHoverTarget(
  cursorX: number,
  cursorY: number,
  candidates: HoverCandidate[],
  zoom: number,
): HoverCandidate | null {
  let best: HoverCandidate | null = null;
  for (const c of candidates) {
    const left = c.feetX - c.box.halfWidth * zoom;
    const right = c.feetX + c.box.halfWidth * zoom;
    const top = c.feetY + c.box.top * zoom;
    const bottom = c.feetY + c.box.bottom * zoom;
    if (cursorX < left || cursorX > right || cursorY < top || cursorY > bottom) continue;
    if (!best || c.depth > best.depth) best = c;
  }
  return best;
}
