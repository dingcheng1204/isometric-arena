// One sprite per obstacle tile (pixel art from tools/art/world.py), placed at the tile's ground anchor and
// depth-sorted by it.

import type Phaser from 'phaser';
import { tileAnchor, worldToScreen, type ArenaMap, type ObstacleKind } from '@arena/shared';
import { applyDepth } from './depthSort';

export const OBSTACLES_TEXTURE_KEY = 'world-obstacles';
/** Cell size in obstacles.png, and where the tile centre sits in each cell. */
export const OBSTACLE_CELL = { width: 80, height: 128, anchorX: 40, anchorY: 112 } as const;
const FRAME: Record<ObstacleKind, number> = { pillar: 0, wall: 1, rock: 2, tree: 3 };

export function createObstacles(scene: Phaser.Scene, map: ArenaMap): Phaser.GameObjects.Image[] {
  return map.obstacles.map((o) => {
    const anchor = tileAnchor(o.tx, o.ty);
    const p = worldToScreen(anchor.x, anchor.y);
    const img = scene.add
      .image(p.x, p.y, OBSTACLES_TEXTURE_KEY, FRAME[o.kind])
      .setOrigin(OBSTACLE_CELL.anchorX / OBSTACLE_CELL.width, OBSTACLE_CELL.anchorY / OBSTACLE_CELL.height);
    applyDepth(img, anchor.x, anchor.y);
    return img;
  });
}
