// Phase 1 sandbox: one player walking an isometric arena, camera follow, mouse aim, depth sorting.
// The scene only wires things together; logic lives in @arena/shared and the small modules it imports.

import Phaser from 'phaser';
import {
  angleOf,
  createArenaMap,
  createFixedStepper,
  DEPTH_GROUND_OVERLAY,
  keysToLabel,
  SIM_DT,
  worldToScreen,
  type ArenaMap,
  type FixedStepper,
} from '@arena/shared';
import { CameraController } from '../camera/CameraController';
import { isoToGame } from '../camera/viewport';
import { COLORS, DEBUG } from '../config/gameConfig';
import { Player } from '../entities/Player';
import { KeyboardInput } from '../input/KeyboardInput';
import { PointerTracker } from '../input/PointerTracker';
import { diamond, strokePolygon } from '../isometric/isoShapes';
import { createGround, type GroundLayers } from '../systems/groundRenderer';
import { createObstacles } from '../systems/obstacleRenderer';
import { DebugOverlay } from '../../ui/debugOverlay';

/** Read-only snapshot for tests and tooling (exposed on window.__arena in main.ts). */
export interface ArenaSnapshot {
  player: { x: number; y: number; vx: number; vy: number };
  mouseWorld: { x: number; y: number } | null;
  aimAngle: number | null;
  zoom: number;
  playerDepth: number;
}

export class ArenaScene extends Phaser.Scene {
  private map!: ArenaMap;
  private player!: Player;
  private keyboard!: KeyboardInput;
  private pointer!: PointerTracker;
  private camera!: CameraController;
  private stepper!: FixedStepper;
  private ground!: GroundLayers;
  private overlay!: Phaser.GameObjects.Graphics;
  private debug!: DebugOverlay;
  private debugGeometry = false;
  private lastDebugAt = 0;
  private mouseWorld: { x: number; y: number } | null = null;
  private aimAngle: number | null = null;

  constructor() {
    super('arena');
  }

  create(): void {
    this.map = createArenaMap();
    this.ground = createGround(this, this.map);
    createObstacles(this, this.map);

    const spawn = this.map.spawns[0]!;
    this.player = new Player(this, spawn.x, spawn.y);

    this.overlay = this.add.graphics().setDepth(DEPTH_GROUND_OVERLAY + 2);
    this.keyboard = new KeyboardInput(this);
    this.pointer = new PointerTracker(window);
    this.camera = new CameraController(this, this.map);
    const spawnIso = worldToScreen(spawn.x, spawn.y);
    this.camera.snapTo(spawnIso.x, spawnIso.y);
    this.stepper = createFixedStepper(SIM_DT);
    this.debug = new DebugOverlay();

    this.setDebugGeometry(false);
    this.input.keyboard?.on('keydown-G', () => this.setDebugGeometry(!this.debugGeometry));
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.pointer.destroy());
  }

  override update(_time: number, deltaMs: number): void {
    const keys = this.keyboard.read();
    const alpha = this.stepper.advance(deltaMs / 1000, (dt) => this.player.step(keys, dt, this.map));
    this.player.syncView(alpha);
    const p = this.player.renderPos;
    const playerIso = worldToScreen(p.x, p.y);
    this.camera.update(playerIso.x, playerIso.y, deltaMs / 1000);

    // Aim is recomputed every frame from the last mouse position, after this frame's camera move —
    // that is what keeps it correct while the camera scrolls under a still mouse.
    this.mouseWorld = this.camera.pointerWorld(this.pointer);
    if (this.mouseWorld) {
      const dx = this.mouseWorld.x - p.x;
      const dy = this.mouseWorld.y - p.y;
      this.aimAngle = Math.hypot(dx, dy) > 1e-6 ? angleOf(dx, dy) : this.aimAngle;
    }
    if (this.aimAngle !== null) {
      // Screen-x component of the world aim direction decides which way the placeholder faces.
      this.player.setAimScreenDx(Math.cos(this.aimAngle) - Math.sin(this.aimAngle));
    }

    this.drawOverlay();
    this.updateDebug(keys);
  }

  /** For tests and tooling; values only, never live references. */
  snapshot(): ArenaSnapshot {
    const s = this.player.state;
    return {
      player: { x: s.x, y: s.y, vx: s.vx, vy: s.vy },
      mouseWorld: this.mouseWorld ? { ...this.mouseWorld } : null,
      aimAngle: this.aimAngle,
      zoom: this.camera.cam.zoom,
      playerDepth: this.player.view.depth,
    };
  }

  private setDebugGeometry(on: boolean): void {
    this.debugGeometry = on;
    this.ground.setDebugVisible(on);
    this.player.setCollisionVisible(on);
  }

  /** Ground-level overlays: hovered tile and the aim line. Drawn under all sorted objects. */
  private drawOverlay(): void {
    const g = this.overlay;
    g.clear();
    if (this.mouseWorld) {
      const tx = Math.floor(this.mouseWorld.x);
      const ty = Math.floor(this.mouseWorld.y);
      if (tx >= 0 && ty >= 0 && tx < this.map.width && ty < this.map.height) {
        const c = worldToScreen(tx + 0.5, ty + 0.5);
        strokePolygon(g, diamond(c.x, c.y), COLORS.hoverTile, 2, 0.8);
      }
    }
    if (this.aimAngle !== null) {
      const p = this.player.renderPos;
      const from = worldToScreen(p.x, p.y);
      const len = DEBUG.aimLineLength;
      const tip = worldToScreen(p.x + Math.cos(this.aimAngle) * len, p.y + Math.sin(this.aimAngle) * len);
      g.lineStyle(2, COLORS.aimLine, 0.9);
      g.lineBetween(from.x, from.y, tip.x, tip.y);
      g.fillStyle(COLORS.aimLine, 0.9);
      g.fillCircle(tip.x, tip.y, 3);
    }
  }

  private updateDebug(keys: ReturnType<KeyboardInput['read']>): void {
    const now = performance.now();
    if (now - this.lastDebugAt < DEBUG.refreshMs) return;
    this.lastDebugAt = now;
    const p = this.player.renderPos;
    const iso = worldToScreen(p.x, p.y);
    const view = this.camera.view();
    const canvasPos = isoToGame(iso.x, iso.y, view);
    const s = this.player.state;
    this.debug.update({
      fps: this.game.loop.actualFps,
      playerWorld: { x: p.x, y: p.y },
      playerIso: iso,
      playerCanvas: canvasPos,
      mouseWorld: this.mouseWorld,
      aimAngleDeg: this.aimAngle === null ? null : (this.aimAngle * 180) / Math.PI,
      moveDir: keysToLabel(keys),
      speed: Math.hypot(s.vx, s.vy),
      zoom: view.zoom,
      cameraCheckPx: this.camera.crossCheck(view.width * 0.25, view.height * 0.75),
      viewport: { width: Math.round(view.width), height: Math.round(view.height) },
    });
  }
}
