// Draws the arena floor, the optional debug grid and coordinate labels.

import Phaser from 'phaser';
import { DEPTH_GROUND, DEPTH_GROUND_OVERLAY, worldToScreen, type ArenaMap } from '@arena/shared';
import { COLORS, DEBUG } from '../config/gameConfig';
import { diamond, fillPolygon, strokePolygon } from '../isometric/isoShapes';

export interface GroundLayers {
  /** The whole floor baked into one texture: drawing ~2,700 primitives every frame was slow on weak GPUs. */
  floor: Phaser.GameObjects.Image;
  grid: Phaser.GameObjects.Graphics;
  labels: Phaser.GameObjects.Text[];
  setDebugVisible(visible: boolean): void;
}

const FLOOR_TEXTURE_KEY = 'arena-floor';
/** Extra pixels around the baked floor so edge lines aren't clipped. */
const FLOOR_PAD = 2;

/** Iso screen position of a tile's center. */
function tileCenter(tx: number, ty: number) {
  return worldToScreen(tx + 0.5, ty + 0.5);
}

export function createGround(scene: Phaser.Scene, map: ArenaMap): GroundLayers {
  // Iso bounds of the map diamond: x from the left corner (0, H) to the right corner (W, 0), y from (0, 0)
  // to (W, H). Draw shifted so the top-left of those bounds lands at (FLOOR_PAD, FLOOR_PAD) on the texture.
  const minX = worldToScreen(0, map.height).x;
  const maxX = worldToScreen(map.width, 0).x;
  const maxY = worldToScreen(map.width, map.height).y;
  const texW = Math.ceil(maxX - minX) + FLOOR_PAD * 2;
  const texH = Math.ceil(maxY) + FLOOR_PAD * 2;

  const floorGfx = scene.add.graphics();
  floorGfx.translateCanvas(-minX + FLOOR_PAD, FLOOR_PAD);
  for (let ty = 0; ty < map.height; ty++) {
    for (let tx = 0; tx < map.width; tx++) {
      const c = tileCenter(tx, ty);
      const edge = tx === 0 || ty === 0 || tx === map.width - 1 || ty === map.height - 1;
      const checker = (tx + ty) % 2 === 0;
      const color = edge
        ? checker
          ? COLORS.grassEdgeA
          : COLORS.grassEdgeB
        : checker
          ? COLORS.grassA
          : COLORS.grassB;
      const d = diamond(c.x, c.y);
      fillPolygon(floorGfx, d, color);
      // A 1-px light edge on the back two sides gives the tiles a pixel-art bevel.
      floorGfx.lineStyle(1, COLORS.tileHighlight, 0.35);
      floorGfx.lineBetween(d[3].x, d[3].y, d[0].x, d[0].y);
      floorGfx.lineBetween(d[0].x, d[0].y, d[1].x, d[1].y);
    }
  }
  if (scene.textures.exists(FLOOR_TEXTURE_KEY)) scene.textures.remove(FLOOR_TEXTURE_KEY);
  floorGfx.generateTexture(FLOOR_TEXTURE_KEY, texW, texH);
  floorGfx.destroy();
  const floor = scene.add
    .image(minX - FLOOR_PAD, -FLOOR_PAD, FLOOR_TEXTURE_KEY)
    .setOrigin(0, 0)
    .setDepth(DEPTH_GROUND);

  const grid = scene.add.graphics().setDepth(DEPTH_GROUND_OVERLAY);
  for (let ty = 0; ty < map.height; ty++) {
    for (let tx = 0; tx < map.width; tx++) {
      const c = tileCenter(tx, ty);
      strokePolygon(grid, diamond(c.x, c.y), COLORS.gridLine, 1, 0.5);
    }
  }

  const labels: Phaser.GameObjects.Text[] = [];
  for (let ty = 0; ty < map.height; ty += DEBUG.labelEvery) {
    for (let tx = 0; tx < map.width; tx += DEBUG.labelEvery) {
      const c = tileCenter(tx, ty);
      labels.push(
        scene.add
          .text(c.x, c.y, `${tx},${ty}`, {
            fontFamily: 'monospace',
            fontSize: '10px',
            color: '#e8f0d8',
          })
          .setOrigin(0.5)
          .setAlpha(0.7)
          .setDepth(DEPTH_GROUND_OVERLAY + 1),
      );
    }
  }

  return {
    floor,
    grid,
    labels,
    setDebugVisible(visible) {
      grid.setVisible(visible);
      for (const l of labels) l.setVisible(visible);
    },
  };
}
