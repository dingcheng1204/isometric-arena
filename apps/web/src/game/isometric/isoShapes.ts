// Drawing helpers for isometric placeholder shapes. All coordinates are iso screen pixels relative to
// the shape's ground anchor (its footprint center), so a Graphics object placed at the anchor's
// projected position draws in the right spot.

import Phaser from 'phaser';
import { TILE_HEIGHT, TILE_WIDTH } from '@arena/shared';

export interface Pt {
  x: number;
  y: number;
}

export function fillPolygon(g: Phaser.GameObjects.Graphics, pts: Pt[], color: number, alpha = 1): void {
  if (pts.length < 3) return;
  g.fillStyle(color, alpha);
  g.beginPath();
  g.moveTo(pts[0]!.x, pts[0]!.y);
  for (let i = 1; i < pts.length; i++) g.lineTo(pts[i]!.x, pts[i]!.y);
  g.closePath();
  g.fillPath();
}

export function strokePolygon(
  g: Phaser.GameObjects.Graphics,
  pts: Pt[],
  color: number,
  width = 1,
  alpha = 1,
): void {
  if (pts.length < 2) return;
  g.lineStyle(width, color, alpha);
  g.beginPath();
  g.moveTo(pts[0]!.x, pts[0]!.y);
  for (let i = 1; i < pts.length; i++) g.lineTo(pts[i]!.x, pts[i]!.y);
  g.closePath();
  g.strokePath();
}

/** Diamond for a footprint `size` tiles wide (1 = a full tile), centered on (cx, cy). */
export function diamond(cx: number, cy: number, size = 1): [Pt, Pt, Pt, Pt] {
  const hw = (TILE_WIDTH / 2) * size;
  const hh = (TILE_HEIGHT / 2) * size;
  return [
    { x: cx, y: cy - hh }, // top (back corner)
    { x: cx + hw, y: cy }, // right
    { x: cx, y: cy + hh }, // bottom (front corner)
    { x: cx - hw, y: cy }, // left
  ];
}

export interface BoxColors {
  top: number;
  left: number;
  right: number;
}

/** A box standing on a diamond footprint, `height` pixels tall. Only the 3 visible faces are drawn. */
export function drawIsoBox(
  g: Phaser.GameObjects.Graphics,
  footprint: number,
  height: number,
  colors: BoxColors,
  outline?: number,
): void {
  const [top, right, bottom, left] = diamond(0, 0, footprint);
  const up = (p: Pt): Pt => ({ x: p.x, y: p.y - height });
  fillPolygon(g, [left, bottom, up(bottom), up(left)], colors.left);
  fillPolygon(g, [bottom, right, up(right), up(bottom)], colors.right);
  fillPolygon(g, [up(top), up(right), up(bottom), up(left)], colors.top);
  if (outline !== undefined) {
    strokePolygon(g, [up(top), up(right), right, bottom, left, up(left)], outline, 1, 0.6);
  }
}

/** Projected outline of a world-space circle of `radius` tiles: an ellipse twice as wide as tall. */
export function circleEllipseSize(radius: number): { width: number; height: number } {
  // A world unit along the screen-horizontal diagonal spans TILE_WIDTH/√2 px; vertical, TILE_HEIGHT/√2.
  return { width: 2 * radius * (TILE_WIDTH / Math.SQRT2), height: 2 * radius * (TILE_HEIGHT / Math.SQRT2) };
}
