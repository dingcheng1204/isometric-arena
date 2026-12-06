// One Graphics object per obstacle tile, placed at the tile's ground anchor and depth-sorted by it.

import Phaser from 'phaser';
import { tileAnchor, worldToScreen, type ArenaMap, type Obstacle } from '@arena/shared';
import { COLORS } from '../config/gameConfig';
import { drawIsoBox } from '../isometric/isoShapes';
import { applyDepth } from './depthSort';

function drawObstacle(g: Phaser.GameObjects.Graphics, o: Obstacle): void {
  const outline = COLORS.player.outline;
  switch (o.kind) {
    case 'pillar':
      drawIsoBox(g, 0.62, 10, COLORS.pillar, outline); // plinth
      drawIsoBox(g, 0.42, 64, COLORS.pillar, outline); // shaft
      g.translateCanvas(0, -64);
      drawIsoBox(g, 0.6, 8, COLORS.pillar, outline); // capital
      g.translateCanvas(0, 64);
      break;
    case 'wall':
      drawIsoBox(g, 1, 40, COLORS.wall, outline);
      break;
    case 'rock':
      drawIsoBox(g, 0.6, 14, COLORS.rock, outline);
      break;
    case 'tree': {
      g.fillStyle(COLORS.shadow, 0.25);
      g.fillEllipse(0, 2, 44, 20);
      drawIsoBox(g, 0.22, 30, COLORS.trunk, outline);
      const [dark, mid, light] = COLORS.canopy;
      g.fillStyle(dark, 1);
      g.fillCircle(0, -46, 22);
      g.fillStyle(mid, 1);
      g.fillCircle(-6, -52, 16);
      g.fillStyle(light, 1);
      g.fillCircle(-9, -58, 8);
      g.lineStyle(1, outline, 0.5);
      g.strokeCircle(0, -46, 22);
      break;
    }
  }
}

export function createObstacles(scene: Phaser.Scene, map: ArenaMap): Phaser.GameObjects.Graphics[] {
  return map.obstacles.map((o) => {
    const anchor = tileAnchor(o.tx, o.ty);
    const p = worldToScreen(anchor.x, anchor.y);
    const g = scene.add.graphics({ x: p.x, y: p.y });
    drawObstacle(g, o);
    applyDepth(g, anchor.x, anchor.y);
    return g;
  });
}
