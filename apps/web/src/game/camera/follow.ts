// Frame-rate-independent camera follow, done in update() instead of Phaser's startFollow().
//
// Why not startFollow: Phaser applies follow inside camera.preRender(), which runs after the scene's
// update(). Anything computed in update() from the camera (mouse → world aim) would then use last
// frame's scroll and lag one frame behind while the camera moves. Moving the camera ourselves first
// keeps aim exact.

export interface FollowParams {
  /** Fraction of the remaining distance covered per 1/60 s, 0..1 (1 = locked on). */
  lerpPer60: number;
}

/** Exponential smoothing that covers the same fraction per second at any frame rate. */
export function followFactor(lerpPer60: number, dtSeconds: number): number {
  if (lerpPer60 >= 1) return 1;
  if (lerpPer60 <= 0) return 0;
  return 1 - Math.pow(1 - lerpPer60, dtSeconds * 60);
}

/**
 * Next camera scroll so that the target (iso px) moves toward the viewport centre.
 * Scroll is the iso position of the viewport's top-left at zoom 1 (Phaser convention, origin 0.5).
 */
export function nextScroll(
  scrollX: number,
  scrollY: number,
  targetIsoX: number,
  targetIsoY: number,
  viewWidth: number,
  viewHeight: number,
  factor: number,
): { x: number; y: number } {
  const wantX = targetIsoX - viewWidth / 2;
  const wantY = targetIsoY - viewHeight / 2;
  return { x: scrollX + (wantX - scrollX) * factor, y: scrollY + (wantY - scrollY) * factor };
}
