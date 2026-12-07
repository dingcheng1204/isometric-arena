// Main camera: follows the player (see follow.ts for why not startFollow), wheel zoom, map bounds.

import Phaser from 'phaser';
import { worldToScreen, type ArenaMap } from '@arena/shared';
import { CAMERA } from '../config/gameConfig';
import { zoomForViewport } from '../input/touchMath';
import { followFactor, nextScroll } from './follow';
import { clientToWorld, gameToIso, type CameraView } from './viewport';
import type { PointerTracker } from '../input/PointerTracker';

export class CameraController {
  readonly cam: Phaser.Cameras.Scene2D.Camera;

  constructor(
    private readonly scene: Phaser.Scene,
    map: ArenaMap,
  ) {
    this.cam = scene.cameras.main;
    // Bounding box of the map diamond in iso pixels, plus padding.
    const left = worldToScreen(0, map.height).x;
    const right = worldToScreen(map.width, 0).x;
    const top = worldToScreen(0, 0).y;
    const bottom = worldToScreen(map.width, map.height).y;
    const pad = CAMERA.boundsPadding;
    this.cam.setBounds(left - pad, top - pad, right - left + pad * 2, bottom - top + pad * 2);
    this.cam.setZoom(zoomForViewport(scene.scale.height));
    // Phones turning between portrait and landscape (or a resized window): fit the zoom to the new height.
    scene.scale.on(Phaser.Scale.Events.RESIZE, (size: Phaser.Structs.Size) =>
      this.setZoom(zoomForViewport(size.height)),
    );

    scene.input.on('wheel', (_p: Phaser.Input.Pointer, _over: unknown, _dx: number, dy: number) => {
      const f = dy > 0 ? 1 / CAMERA.wheelZoomStep : CAMERA.wheelZoomStep;
      this.setZoom(this.cam.zoom * f);
    });
    scene.input.keyboard?.on('keydown-ZERO', () => this.setZoom(zoomForViewport(scene.scale.height)));
  }

  setZoom(z: number): void {
    this.cam.setZoom(Phaser.Math.Clamp(z, CAMERA.minZoom, CAMERA.maxZoom));
  }

  /** Jumps straight to the target (spawn). */
  snapTo(targetIsoX: number, targetIsoY: number): void {
    this.follow(targetIsoX, targetIsoY, 1);
  }

  /** Moves the camera toward the target. Call in update() before anything reads the camera. */
  update(targetIsoX: number, targetIsoY: number, dtSeconds: number): void {
    this.follow(targetIsoX, targetIsoY, followFactor(CAMERA.followLerp, dtSeconds));
  }

  private follow(targetIsoX: number, targetIsoY: number, factor: number): void {
    const c = this.cam;
    const s = nextScroll(c.scrollX, c.scrollY, targetIsoX, targetIsoY, c.width, c.height, factor);
    // Clamp here as well, so Phaser's own clamp in preRender has nothing left to change.
    c.setScroll(c.clampX(s.x), c.clampY(s.y));
  }

  /** The numbers the pointer conversion needs, read from the live Phaser camera. */
  view(): CameraView {
    const c = this.cam;
    return {
      x: c.x,
      y: c.y,
      width: c.width,
      height: c.height,
      scrollX: c.scrollX,
      scrollY: c.scrollY,
      zoom: c.zoom,
      originX: c.originX,
      originY: c.originY,
    };
  }

  /** World point under the mouse, recomputed with this frame's camera. Null before the mouse moves. */
  pointerWorld(pointer: PointerTracker): { x: number; y: number } | null {
    if (!pointer.hasPosition) return null;
    const rect = this.scene.game.canvas.getBoundingClientRect();
    const { width, height } = this.scene.scale.gameSize;
    return clientToWorld(pointer.clientX, pointer.clientY, rect, width, height, this.view());
  }

  /**
   * Debug cross-check: distance (iso px) between our camera inverse and Phaser's own getWorldPoint for
   * the same game-canvas point. ~0 while the camera is still. Phaser's matrix is only rebuilt in
   * preRender, so while the camera moves this shows up to one frame of camera motion (a few hundredths
   * of a pixel) — that is Phaser's matrix lagging, not the aim. A value of whole pixels is a real bug.
   */
  crossCheck(gameX: number, gameY: number): number {
    const ours = gameToIso(gameX, gameY, this.view());
    const theirs = this.cam.getWorldPoint(gameX, gameY);
    return Math.hypot(ours.x - theirs.x, ours.y - theirs.y);
  }
}
