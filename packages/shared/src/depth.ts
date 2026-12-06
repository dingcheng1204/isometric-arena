// Draw-order key for isometric sprites. Objects are sorted by their ground anchor's projected screen Y,
// which is proportional to worldX + worldY. Never sort by the sprite image's center.

/** Larger = drawn later (in front). Use the object's ground anchor (feet / base center), in world units. */
export function depthKey(anchorX: number, anchorY: number): number {
  return anchorX + anchorY;
}

/** Ground anchor of a one-tile obstacle: the tile's center. */
export function tileAnchor(tx: number, ty: number): { x: number; y: number } {
  return { x: tx + 0.5, y: ty + 0.5 };
}

/** Depth layers so ground tiles and overlays never interleave with sorted objects. */
export const DEPTH_GROUND = -1_000_000;
export const DEPTH_GROUND_OVERLAY = -999_000;
export const DEPTH_OVERLAY = 1_000_000;
