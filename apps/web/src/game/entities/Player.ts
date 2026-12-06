// The local player: simulation state (world coordinates, stepped by @arena/shared) plus its view.
// The view is a container whose origin is the player's feet (ground anchor), drawn upward from there.

import Phaser from 'phaser';
import {
  PLAYER_RADIUS,
  stepMovement,
  worldToScreen,
  type ArenaMap,
  type MoveKeys,
  type MoverState,
} from '@arena/shared';
import { COLORS } from '../config/gameConfig';
import { circleEllipseSize, fillPolygon } from '../isometric/isoShapes';
import { applyDepth } from '../systems/depthSort';

export class Player {
  /** Simulation state after the latest fixed step. */
  state: MoverState;
  /** State before the latest fixed step, for render interpolation. */
  private prev: MoverState;
  /** Interpolated world position currently shown on screen. */
  readonly renderPos = { x: 0, y: 0 };

  readonly view: Phaser.GameObjects.Container;
  private readonly body: Phaser.GameObjects.Graphics;
  private readonly collisionOutline: Phaser.GameObjects.Ellipse;
  private facingLeft = false;

  constructor(scene: Phaser.Scene, x: number, y: number) {
    this.state = { x, y, vx: 0, vy: 0 };
    this.prev = { ...this.state };

    const shadow = scene.add.ellipse(0, 0, 30, 14, COLORS.shadow, 0.35);
    const size = circleEllipseSize(PLAYER_RADIUS);
    this.collisionOutline = scene.add
      .ellipse(0, 0, size.width, size.height)
      .setStrokeStyle(1, COLORS.collision, 0.9)
      .setVisible(false);
    this.body = scene.add.graphics();
    this.drawBody();
    this.view = scene.add.container(0, 0, [shadow, this.collisionOutline, this.body]);
    this.syncView(0);
  }

  /** One fixed simulation step. */
  step(keys: MoveKeys, dt: number, map: ArenaMap): void {
    this.prev = this.state;
    this.state = stepMovement(this.state, keys, dt, map);
  }

  /** Places the view between the last two steps (`alpha` from the fixed stepper) and re-sorts depth. */
  syncView(alpha: number): void {
    this.renderPos.x = this.prev.x + (this.state.x - this.prev.x) * alpha;
    this.renderPos.y = this.prev.y + (this.state.y - this.prev.y) * alpha;
    const p = worldToScreen(this.renderPos.x, this.renderPos.y);
    this.view.setPosition(p.x, p.y);
    applyDepth(this.view, this.renderPos.x, this.renderPos.y);
  }

  /** Mirrors the placeholder sprite toward the aim. Real 8-direction sprites replace this in Phase 6. */
  setAimScreenDx(screenDx: number): void {
    const left = screenDx < 0;
    if (left !== this.facingLeft) {
      this.facingLeft = left;
      this.body.setScale(left ? -1 : 1, 1);
    }
  }

  setCollisionVisible(visible: boolean): void {
    this.collisionOutline.setVisible(visible);
  }

  /** A chunky placeholder knight, ~40 px tall, feet at (0, 0). */
  private drawBody(): void {
    const g = this.body;
    const c = COLORS.player;
    // Cape behind the body.
    fillPolygon(
      g,
      [
        { x: -9, y: -30 },
        { x: 5, y: -30 },
        { x: 8, y: -6 },
        { x: -12, y: -6 },
      ],
      c.cape,
    );
    // Legs.
    g.fillStyle(c.bodyShade, 1);
    g.fillRect(-6, -10, 5, 10);
    g.fillRect(1, -10, 5, 10);
    // Torso.
    g.fillStyle(c.body, 1);
    g.fillRect(-8, -26, 16, 17);
    g.fillStyle(c.bodyShade, 1);
    g.fillRect(2, -26, 6, 17);
    // Head.
    g.fillStyle(c.head, 1);
    g.fillRect(-6, -38, 12, 12);
    g.fillStyle(c.hair, 1);
    g.fillRect(-6, -40, 12, 4);
    g.fillRect(-7, -38, 3, 6);
    // Eye on the facing side.
    g.fillStyle(c.outline, 1);
    g.fillRect(3, -33, 2, 2);
    // Outline.
    g.lineStyle(1, c.outline, 0.8);
    g.strokeRect(-8, -26, 16, 17);
    g.strokeRect(-6, -38, 12, 12);
  }
}
