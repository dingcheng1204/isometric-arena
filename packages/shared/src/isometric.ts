// World (Cartesian, tiles) ↔ screen (isometric pixels) projection.
// Everything that matters for gameplay — movement, collision, aim, projectiles — lives in world
// coordinates. Only rendering converts to screen coordinates.
//
// With a 64 × 32 tile:
//   screenX = (worldX - worldY) * 32
//   screenY = (worldX + worldY) * 16
// and the inverse:
//   worldX = screenX / 64 + screenY / 32
//   worldY = screenY / 32 - screenX / 64

import { TILE_HEIGHT, TILE_WIDTH } from './constants';

export interface Vec2 {
  x: number;
  y: number;
}

export interface TileSize {
  width: number;
  height: number;
}

const DEFAULT_TILE: TileSize = { width: TILE_WIDTH, height: TILE_HEIGHT };

export function worldToScreen(worldX: number, worldY: number, tile: TileSize = DEFAULT_TILE): Vec2 {
  const hw = tile.width / 2;
  const hh = tile.height / 2;
  return { x: (worldX - worldY) * hw, y: (worldX + worldY) * hh };
}

export function screenToWorld(screenX: number, screenY: number, tile: TileSize = DEFAULT_TILE): Vec2 {
  const a = screenX / tile.width;
  const b = screenY / tile.height;
  return { x: b + a, y: b - a };
}

/**
 * Converts a direction (not a position) from screen space to world space. Projection is linear, so
 * this is screenToWorld without an origin; the result is not normalized.
 */
export function screenDirToWorld(dx: number, dy: number, tile: TileSize = DEFAULT_TILE): Vec2 {
  return screenToWorld(dx, dy, tile);
}
