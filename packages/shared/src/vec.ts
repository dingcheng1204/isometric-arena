import type { Vec2 } from './isometric';

export function length(x: number, y: number): number {
  return Math.hypot(x, y);
}

/** Unit vector in the same direction, or (0, 0) for a zero vector. */
export function normalize(x: number, y: number): Vec2 {
  const len = Math.hypot(x, y);
  if (len < 1e-12) return { x: 0, y: 0 };
  return { x: x / len, y: y / len };
}

/** Angle in radians in (-π, π], measured in world space from +x toward +y. */
export function angleOf(x: number, y: number): number {
  return Math.atan2(y, x);
}

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}
