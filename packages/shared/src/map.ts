// The arena: a grid of tiles, some blocked by obstacles. Built deterministically from code so the
// client and (later) the server get the same map without loading a file. Phase 6 may switch to Tiled.

import { MAP_TILES_X, MAP_TILES_Y, MAX_PLAYERS } from './constants';
import type { Vec2 } from './isometric';

export type ObstacleKind = 'pillar' | 'tree' | 'wall' | 'rock';

export interface Obstacle {
  kind: ObstacleKind;
  /** Tile the obstacle occupies (each obstacle is exactly one tile; long walls are several). */
  tx: number;
  ty: number;
}

export interface ArenaMap {
  width: number;
  height: number;
  /** Row-major, 1 = blocked. */
  blocked: Uint8Array;
  obstacles: Obstacle[];
  /** World positions (tile centers) where players appear. */
  spawns: Vec2[];
}

export function isBlocked(map: ArenaMap, tx: number, ty: number): boolean {
  if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) return true;
  return map.blocked[ty * map.width + tx] === 1;
}

function place(map: ArenaMap, kind: ObstacleKind, tx: number, ty: number): void {
  if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) return;
  const i = ty * map.width + tx;
  if (map.blocked[i] === 1) return;
  map.blocked[i] = 1;
  map.obstacles.push({ kind, tx, ty });
}

/** The first test arena: a ring of pillars, a few wall segments, trees and rocks, 8 spawns. */
export function createArenaMap(width = MAP_TILES_X, height = MAP_TILES_Y): ArenaMap {
  const map: ArenaMap = {
    width,
    height,
    blocked: new Uint8Array(width * height),
    obstacles: [],
    spawns: [],
  };
  const cx = Math.floor(width / 2);
  const cy = Math.floor(height / 2);

  // Central pillar ring (radius ~4 tiles), 8 pillars.
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    place(map, 'pillar', Math.round(cx + Math.cos(a) * 4), Math.round(cy + Math.sin(a) * 4));
  }

  // Four L-shaped wall segments between the ring and the edge.
  const walls: Array<[number, number, number, number]> = [
    // [startX, startY, dx, dy] runs of 4
    [6, 8, 1, 0],
    [8, 6, 0, 1],
    [width - 10, 8, 1, 0],
    [width - 9, 6, 0, 1],
    [6, height - 9, 1, 0],
    [8, height - 10, 0, 1],
    [width - 10, height - 9, 1, 0],
    [width - 9, height - 10, 0, 1],
  ];
  for (const [sx, sy, dx, dy] of walls) {
    for (let n = 0; n < 4; n++) place(map, 'wall', sx + dx * n, sy + dy * n);
  }

  // Trees along the middle of each edge, rocks scattered in fixed spots.
  const trees: Array<[number, number]> = [
    [cx - 1, 2],
    [cx + 1, 2],
    [cx - 1, height - 3],
    [cx + 1, height - 3],
    [2, cy - 1],
    [2, cy + 1],
    [width - 3, cy - 1],
    [width - 3, cy + 1],
  ];
  for (const [tx, ty] of trees) place(map, 'tree', tx, ty);
  const rocks: Array<[number, number]> = [
    [cx + 7, cy + 1],
    [cx - 7, cy - 1],
    [cx + 1, cy - 8],
    [cx - 1, cy + 8],
  ];
  for (const [tx, ty] of rocks) place(map, 'rock', tx, ty);

  // 8 spawns spread around the arena on free tiles.
  const spawnTiles: Array<[number, number]> = [
    [3, 3],
    [width - 4, 3],
    [3, height - 4],
    [width - 4, height - 4],
    [cx, 5],
    [cx, height - 6],
    [5, cy],
    [width - 6, cy],
  ];
  for (const [tx, ty] of spawnTiles.slice(0, MAX_PLAYERS)) {
    map.spawns.push({ x: tx + 0.5, y: ty + 0.5 });
  }
  return map;
}
