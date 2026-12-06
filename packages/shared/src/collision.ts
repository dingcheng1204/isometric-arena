// Circle (player) vs blocked tiles (axis-aligned unit squares in world space) and map bounds.

import { isBlocked, type ArenaMap } from './map';
import type { Vec2 } from './isometric';

/**
 * Pushes a circle at (x, y) with the given radius out of every blocked tile and back inside the map.
 * Resolving the axes separately (see moveWithCollision) lets the player slide along walls.
 */
export function resolveCircle(map: ArenaMap, x: number, y: number, radius: number): Vec2 {
  let px = Math.min(Math.max(x, radius), map.width - radius);
  let py = Math.min(Math.max(y, radius), map.height - radius);

  // Two passes handle inside corners where pushing out of one tile pushes into the next.
  for (let pass = 0; pass < 2; pass++) {
    const minTx = Math.floor(px - radius);
    const maxTx = Math.floor(px + radius);
    const minTy = Math.floor(py - radius);
    const maxTy = Math.floor(py + radius);
    for (let ty = minTy; ty <= maxTy; ty++) {
      for (let tx = minTx; tx <= maxTx; tx++) {
        if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) continue;
        if (!isBlocked(map, tx, ty)) continue;
        const nx = Math.min(Math.max(px, tx), tx + 1);
        const ny = Math.min(Math.max(py, ty), ty + 1);
        const dx = px - nx;
        const dy = py - ny;
        const d2 = dx * dx + dy * dy;
        if (d2 >= radius * radius) continue;
        if (d2 > 1e-12) {
          const d = Math.sqrt(d2);
          const push = radius - d;
          px += (dx / d) * push;
          py += (dy / d) * push;
        } else {
          // Center is inside the tile: leave through the nearest edge.
          const left = px - tx;
          const right = tx + 1 - px;
          const top = py - ty;
          const bottom = ty + 1 - py;
          const m = Math.min(left, right, top, bottom);
          if (m === left) px = tx - radius;
          else if (m === right) px = tx + 1 + radius;
          else if (m === top) py = ty - radius;
          else py = ty + 1 + radius;
        }
      }
    }
  }
  return { x: px, y: py };
}

/** Moves by (dx, dy) one axis at a time, resolving collisions after each, so walls can be slid along. */
export function moveWithCollision(
  map: ArenaMap,
  x: number,
  y: number,
  dx: number,
  dy: number,
  radius: number,
): Vec2 {
  const afterX = resolveCircle(map, x + dx, y, radius);
  return resolveCircle(map, afterX.x, afterX.y + dy, radius);
}
