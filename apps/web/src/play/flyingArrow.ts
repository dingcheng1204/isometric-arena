// The ranger's piercing shot is drawn as an arrow in flight instead of a round dot. The sim only knows a
// fast projectile with `pierce`; this turns it into a tip position and a heading for the renderer.
// Pure, client-side only.

export const FLYING_ARROW = {
  /** Drawn scale (the shader makes the arrow 14 times this long, plus a streak behind it). */
  scale: 0.17,
  /** Arrow length in scale units (must match `arrowDist` in the shader). */
  lengthUnits: 14,
} as const;

export interface ShotLike {
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  pierce?: boolean;
}

export interface FlyingArrow {
  /** Position of the arrowhead tip in world coordinates. */
  x: number;
  y: number;
  /** Unit heading in the ground plane. */
  dx: number;
  dy: number;
  r: number;
}

/** Whether a projectile is drawn as a flying arrow (only piercing shots are). */
export function isFlyingArrow(p: ShotLike): boolean {
  return p.pierce === true;
}

/** The arrow for a piercing projectile at interpolated position (x, y): centred on it, pointing along its velocity. */
export function flyingArrow(p: ShotLike, x: number, y: number, tuning = FLYING_ARROW): FlyingArrow {
  const speed = Math.hypot(p.vx, p.vy);
  const dx = speed > 1e-6 ? p.vx / speed : 1;
  const dy = speed > 1e-6 ? p.vy / speed : 0;
  const half = (tuning.lengthUnits * tuning.scale) / 2;
  return { x: x + dx * half, y: y + dy * half, dx, dy, r: tuning.scale };
}
