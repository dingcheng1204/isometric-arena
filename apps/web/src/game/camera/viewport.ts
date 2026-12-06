// Pointer → world conversion, kept free of Phaser so it can be unit-tested.
//
// Three spaces are involved:
//   client  — browser CSS pixels (MouseEvent.clientX/Y)
//   game    — Phaser's game canvas pixels (differs from client when the canvas is CSS-scaled)
//   iso     — the Phaser world, i.e. isometric screen pixels from worldToScreen()
//   world   — Cartesian tile coordinates used by gameplay
//
// Phaser 4 camera (no rotation) maps iso → game as:
//   game = cam.x + origin + zoom * (iso - scroll - origin),  origin = viewportSize * 0.5
// so the inverse is:
//   iso = (game - cam.x - origin) / zoom + origin + scroll

import { screenToWorld, type Vec2 } from '@arena/shared';

/** The parts of a camera the conversion needs (a Phaser camera satisfies this shape). */
export interface CameraView {
  x: number;
  y: number;
  width: number;
  height: number;
  scrollX: number;
  scrollY: number;
  zoom: number;
  /** 0..1, Phaser default 0.5. */
  originX?: number;
  originY?: number;
}

export interface CanvasRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Client (CSS) coordinates → game canvas pixel coordinates, undoing any CSS scaling of the canvas. */
export function clientToGame(
  clientX: number,
  clientY: number,
  rect: CanvasRect,
  gameWidth: number,
  gameHeight: number,
): Vec2 {
  const sx = rect.width > 0 ? gameWidth / rect.width : 1;
  const sy = rect.height > 0 ? gameHeight / rect.height : 1;
  return { x: (clientX - rect.left) * sx, y: (clientY - rect.top) * sy };
}

/** Game canvas pixels → isometric screen pixels (Phaser world space). */
export function gameToIso(gameX: number, gameY: number, cam: CameraView): Vec2 {
  const ox = cam.width * (cam.originX ?? 0.5);
  const oy = cam.height * (cam.originY ?? 0.5);
  return {
    x: (gameX - cam.x - ox) / cam.zoom + ox + cam.scrollX,
    y: (gameY - cam.y - oy) / cam.zoom + oy + cam.scrollY,
  };
}

/** Isometric screen pixels → game canvas pixels (forward camera transform; used by tests and debug). */
export function isoToGame(isoX: number, isoY: number, cam: CameraView): Vec2 {
  const ox = cam.width * (cam.originX ?? 0.5);
  const oy = cam.height * (cam.originY ?? 0.5);
  return {
    x: cam.x + ox + cam.zoom * (isoX - cam.scrollX - ox),
    y: cam.y + oy + cam.zoom * (isoY - cam.scrollY - oy),
  };
}

/** Client (CSS) coordinates all the way to Cartesian world tiles. */
export function clientToWorld(
  clientX: number,
  clientY: number,
  rect: CanvasRect,
  gameWidth: number,
  gameHeight: number,
  cam: CameraView,
): Vec2 {
  const g = clientToGame(clientX, clientY, rect, gameWidth, gameHeight);
  const iso = gameToIso(g.x, g.y, cam);
  return screenToWorld(iso.x, iso.y);
}
