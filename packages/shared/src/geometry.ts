// Small geometry helpers for hit detection. World coordinates, tiles.

/**
 * First moment a point moving from (x0, y0) to (x1, y1) comes within `r` of (cx, cy), as a fraction
 * t ∈ [0, 1] of the segment, or null if it never does. Starting inside counts as t = 0.
 */
export function segmentCircleHit(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  cx: number,
  cy: number,
  r: number,
): number | null {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const fx = x0 - cx;
  const fy = y0 - cy;
  const c = fx * fx + fy * fy - r * r;
  if (c <= 0) return 0;
  const a = dx * dx + dy * dy;
  if (a < 1e-12) return null;
  const b = 2 * (fx * dx + fy * dy);
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const t = (-b - Math.sqrt(disc)) / (2 * a);
  return t >= 0 && t <= 1 ? t : null;
}

/** Smallest absolute difference between two angles, in [0, π]. */
export function angleDiff(a: number, b: number): number {
  let d = (a - b) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return Math.abs(d);
}

/** Whether (px, py) lies within a circular sector: centre, radius, facing angle, total arc width. */
export function inSector(
  cx: number,
  cy: number,
  radius: number,
  facing: number,
  arc: number,
  px: number,
  py: number,
): boolean {
  const dx = px - cx;
  const dy = py - cy;
  const d2 = dx * dx + dy * dy;
  if (d2 > radius * radius) return false;
  if (d2 < 1e-12) return true;
  return angleDiff(Math.atan2(dy, dx), facing) <= arc / 2 + 1e-9;
}

/** Triangle wave in [0, 1] with the given period, starting at 0 when t = 0. */
export function triangleWave(t: number, period: number): number {
  const p = (((t / period) % 1) + 1) % 1;
  return p < 0.5 ? p * 2 : 2 - p * 2;
}
