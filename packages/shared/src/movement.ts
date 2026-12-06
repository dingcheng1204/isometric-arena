// Player movement: one deterministic fixed-step function used by the client now and the server later.

import { moveWithCollision } from './collision';
import { PLAYER_MOVEMENT, PLAYER_RADIUS, type MovementConfig } from './constants';
import { keysToWorldDir, type MoveKeys } from './input';
import type { ArenaMap } from './map';

export interface MoverState {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

/**
 * Advances a mover by `dt` seconds. Velocity accelerates toward maxSpeed in the key direction (as a
 * vector, so diagonals end at the same speed) and decelerates to zero with no keys held.
 * Returns a new state; the input is not mutated.
 */
export function stepMovement(
  state: MoverState,
  keys: MoveKeys,
  dt: number,
  map: ArenaMap,
  config: MovementConfig = PLAYER_MOVEMENT,
  radius: number = PLAYER_RADIUS,
): MoverState {
  const dir = keysToWorldDir(keys);
  const moving = dir.x !== 0 || dir.y !== 0;
  const targetVx = dir.x * config.maxSpeed;
  const targetVy = dir.y * config.maxSpeed;

  // Approach the target velocity along the difference vector, so the change is uniform in every direction.
  const rate = moving ? config.acceleration : config.deceleration;
  const dvx = targetVx - state.vx;
  const dvy = targetVy - state.vy;
  const dv = Math.hypot(dvx, dvy);
  const maxDv = rate * dt;
  let vx: number;
  let vy: number;
  if (dv <= maxDv || dv < 1e-12) {
    vx = targetVx;
    vy = targetVy;
  } else {
    vx = state.vx + (dvx / dv) * maxDv;
    vy = state.vy + (dvy / dv) * maxDv;
  }
  // Guard against numeric creep above top speed.
  const speed = Math.hypot(vx, vy);
  if (speed > config.maxSpeed) {
    vx = (vx / speed) * config.maxSpeed;
    vy = (vy / speed) * config.maxSpeed;
  }

  const pos = moveWithCollision(map, state.x, state.y, vx * dt, vy * dt, radius);
  // If a wall cut a move short on an axis, drop that velocity component so we don't keep pushing into it.
  const blockedX = Math.abs(pos.x - (state.x + vx * dt)) > 1e-9;
  const blockedY = Math.abs(pos.y - (state.y + vy * dt)) > 1e-9;
  return { x: pos.x, y: pos.y, vx: blockedX ? 0 : vx, vy: blockedY ? 0 : vy };
}
