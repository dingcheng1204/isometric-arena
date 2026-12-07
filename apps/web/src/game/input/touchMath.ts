// Pure helpers for the touch controls: stick maths, turning an on-screen direction into a world aim angle,
// a light aim assist (no mouse precision on a phone) and the camera zoom for short screens.

import { angleOf, TILE_HEIGHT, TILE_WIDTH, type MoveKeys } from '@arena/shared';
import { CAMERA, TOUCH } from '../config/gameConfig';

export interface StickVector {
  /** Thumb offset from where the stick started, CSS pixels. */
  dx: number;
  dy: number;
  /** 0..1: offset length relative to the stick radius, capped at 1. */
  strength: number;
}

export function stickVector(
  originX: number,
  originY: number,
  x: number,
  y: number,
  radius: number,
): StickVector {
  const dx = x - originX;
  const dy = y - originY;
  return { dx, dy, strength: Math.min(1, Math.hypot(dx, dy) / radius) };
}

/**
 * WASD keys for a stick pushed in screen direction (dx, dy) with `strength`: the nearest of the 8 key
 * directions (movement keys are screen-relative, like the keyboard), nothing inside the dead zone.
 */
export function stickToKeys(dx: number, dy: number, strength: number): MoveKeys {
  const len = Math.hypot(dx, dy);
  if (strength < TOUCH.moveDeadZone || len < 1e-9)
    return { up: false, down: false, left: false, right: false };
  const k = Math.sin(Math.PI / 8); // within 22.5° of an axis → that axis only
  return { right: dx > k * len, left: dx < -k * len, down: dy > k * len, up: dy < -k * len };
}

/**
 * World aim angle for a direction drawn on screen. Inverse of the isometric projection for a direction:
 * screen (sx, sy) → world (sx / W + sy / H, sy / H − sx / W) with tile width W and height H.
 */
export function screenDirToWorldAngle(sx: number, sy: number): number {
  return angleOf(sx / TILE_WIDTH + sy / TILE_HEIGHT, sy / TILE_HEIGHT - sx / TILE_WIDTH);
}

/**
 * Aim assist: if an enemy lies within the assist cone around `angle` and within range, aim straight at the
 * one closest in angle; otherwise keep `angle`. Positions in world tiles.
 */
export function assistAim(
  from: { x: number; y: number },
  angle: number,
  enemies: ReadonlyArray<{ x: number; y: number }>,
): number {
  let best = angle;
  let bestOff: number = TOUCH.aimAssistAngle;
  for (const e of enemies) {
    const dx = e.x - from.x;
    const dy = e.y - from.y;
    if (Math.hypot(dx, dy) > TOUCH.aimAssistRange) continue;
    const a = angleOf(dx, dy);
    const off = Math.abs(Math.atan2(Math.sin(a - angle), Math.cos(a - angle)));
    if (off <= bestOff) {
      bestOff = off;
      best = a;
    }
  }
  return best;
}

/** Camera zoom for a viewport this many CSS pixels tall: desktop zoom, or less on short screens. */
export function zoomForViewport(heightCss: number): number {
  return Math.max(CAMERA.minZoom, Math.min(CAMERA.defaultZoom, heightCss / TOUCH.visibleIsoHeight));
}
