// Mouse aiming in 3D: a ray from the camera through the cursor, marched to where it meets the ground.
// Pure maths; GL vectors are (x, height, y) like the renderer's.

import type { Camera } from '../proto/renderer';

type V3 = [number, number, number];

/** The view ray through screen pixel (sx, sy) of a w × h canvas (inverse of camera.ts `project`). */
export function screenRay(c: Camera, w: number, h: number, sx: number, sy: number): { o: V3; d: V3 } {
  const x = ((sx - w / 2) * 2) / h;
  const y = ((h / 2 - sy) * 2) / h;
  const t = c.tanHalfFov;
  const d: V3 = [
    c.fwd[0] + (x * c.right[0] + y * c.up[0]) * t,
    c.fwd[1] + (x * c.right[1] + y * c.up[1]) * t,
    c.fwd[2] + (x * c.right[2] + y * c.up[2]) * t,
  ];
  const l = Math.hypot(d[0], d[1], d[2]);
  return { o: c.pos, d: [d[0] / l, d[1] / l, d[2] / l] };
}

export const AIM_MARCH = { step: 0.25, maxT: 160, refine: 12 } as const;

/** First point where the ray dips under the ground `height(x, y)`, or null if it never does. */
export function groundHit(
  o: V3,
  d: V3,
  height: (x: number, y: number) => number,
): { x: number; y: number; h: number } | null {
  const below = (t: number) => o[1] + d[1] * t < height(o[0] + d[0] * t, o[2] + d[2] * t);
  if (below(0)) return null;
  let prev = 0;
  for (let t: number = AIM_MARCH.step; t <= AIM_MARCH.maxT; t += AIM_MARCH.step) {
    if (!below(t)) {
      prev = t;
      continue;
    }
    let lo = prev;
    let hi = t;
    for (let i = 0; i < AIM_MARCH.refine; i++) {
      const mid = (lo + hi) / 2;
      if (below(mid)) hi = mid;
      else lo = mid;
    }
    const x = o[0] + d[0] * hi;
    const y = o[2] + d[2] * hi;
    return { x, y, h: height(x, y) };
  }
  return null;
}

export const PICK = { radius: 0.55, height: 1.7 } as const;

/**
 * The body (an upright cylinder standing on the ground at (x, h, y)) the ray passes through first, or -1.
 * Clicking on a body aims at it: on a slope the ground behind it would pull the aim off sideways.
 */
export function pickBody(o: V3, d: V3, bodies: Array<{ x: number; y: number; h: number }>): number {
  let best = -1;
  let bestT = Infinity;
  bodies.forEach((b, i) => {
    // closest approach of the ray to the body's vertical axis, in the ground plane
    const ox = o[0] - b.x;
    const oz = o[2] - b.y;
    const a = d[0] * d[0] + d[2] * d[2];
    if (a < 1e-9) return;
    const t = -(ox * d[0] + oz * d[2]) / a;
    if (t <= 0 || t >= bestT) return;
    const miss = Math.hypot(ox + d[0] * t, oz + d[2] * t);
    const yAt = o[1] + d[1] * t;
    if (miss <= PICK.radius && yAt >= b.h - 0.1 && yAt <= b.h + PICK.height) {
      best = i;
      bestT = t;
    }
  });
  return best;
}
