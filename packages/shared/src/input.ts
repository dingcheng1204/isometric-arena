// Player input as the client will send it to the server from Phase 3: intents only, never results.

import { screenDirToWorld, type Vec2 } from './isometric';
import { normalize } from './vec';

/** Which movement keys are held. W/A/S/D map to screen up/left/down/right. */
export interface MoveKeys {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
  /**
   * Set when the view can turn (the 3D hand-drawn client): the camera's yaw around the ground, radians.
   * W then walks away from the camera and D to its right. Missing = the fixed isometric screen mapping.
   */
  viewYaw?: number;
}

export interface PlayerInput extends MoveKeys {
  /** Monotonic per-client sequence number (used for server reconciliation from Phase 3). */
  seq: number;
  /** Aim direction in world space, radians. Continuous — not snapped to 8 directions. */
  aimAngle: number;
  /**
   * Action buttons are "held" states, not presses: an action fires whenever its button is held and it is
   * off cooldown. Held states survive a lost or duplicated network packet; presses don't.
   */
  attack: boolean;
  /** Q — slash skill. */
  skill: boolean;
  /** Space — dash. */
  dash: boolean;
  /** Right click — hop a short way in the held WASD direction (needs a direction; missing = not held). */
  evade?: boolean;
  /** E — the class's second skill (missing in inputs recorded before classes = not held). */
  ability?: boolean;
  /** R — ultimate, when charged. */
  ult?: boolean;
  /**
   * How far away the aimed point is, tiles (mouse: the cursor's ground point; touch: how far the stick is
   * pushed). Targeted skills (blink, arrow rain, meteor) use it; missing = as far as the skill reaches.
   */
  aimDist?: number;
}

export const NO_KEYS: MoveKeys = { up: false, down: false, left: false, right: false };

/** Idle input: nothing held, aiming along world +x. */
export const NO_INPUT: PlayerInput = {
  ...NO_KEYS,
  seq: 0,
  aimAngle: 0,
  attack: false,
  skill: false,
  dash: false,
  ability: false,
  ult: false,
};

/** −1 / 0 / +1 per screen axis from the held keys; opposite keys cancel. */
export function keysToScreenAxis(keys: MoveKeys): Vec2 {
  return {
    x: (keys.right ? 1 : 0) - (keys.left ? 1 : 0),
    y: (keys.down ? 1 : 0) - (keys.up ? 1 : 0),
  };
}

/**
 * The world-space unit direction the keys ask for (or (0, 0)).
 * Movement is screen-relative: W moves up the screen, which in world space is (−1, −1)/√2.
 * The result is normalized, so diagonals are not faster than straight lines.
 */
export function keysToWorldDir(keys: MoveKeys): Vec2 {
  const s = keysToScreenAxis(keys);
  if (s.x === 0 && s.y === 0) return { x: 0, y: 0 };
  if (keys.viewYaw !== undefined) {
    // forward = from the camera towards what it looks at; the camera sits at (sin yaw, cos yaw) from it
    const c = Math.cos(keys.viewYaw);
    const sn = Math.sin(keys.viewYaw);
    const f = -s.y;
    return normalize(-sn * f + c * s.x, -c * f - sn * s.x);
  }
  const w = screenDirToWorld(s.x, s.y);
  return normalize(w.x, w.y);
}

/** One of 8 compass names for the held keys, for debug display ("none" when idle). */
export function keysToLabel(keys: MoveKeys): string {
  const s = keysToScreenAxis(keys);
  const v = s.y < 0 ? 'N' : s.y > 0 ? 'S' : '';
  const h = s.x > 0 ? 'E' : s.x < 0 ? 'W' : '';
  return v + h || 'none';
}
