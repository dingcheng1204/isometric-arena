// Main camera: follows the player (see follow.ts for why not startFollow), wheel zoom, map bounds.

import Phaser from 'phaser';
import { worldToScreen, type ArenaMap } from '@arena/shared';
import { CAMERA } from '../config/gameConfig';
import { zoomForViewport } from '../input/touchMath';
import { shakeOffset } from '../feel/feelRules';
import { followFactor, nextScroll } from './follow';
import { clientToWorld, gameToIso, type CameraView } from './viewport';
import type { PointerTracker } from '../input/PointerTracker';

export class CameraController {
  readonly cam: Phaser.Cameras.Scene2D.Camera;
  /** Follow position without shake; the shake is added on top so it never feeds back into the follow. */
  private baseX = 0;
  private baseY = 0;
  private shakeStartMs = 0;
  private shakeAmp = 0;
  private shakeMs = 0;
  private shakeNowMs = 0;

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

  /** Starts a screen shake (iso px before zoom), unless a stronger one is still running. */
  shake(amp: number, ms: number, nowMs: number): void {
    const left = shakeOffset(nowMs - this.shakeStartMs, this.shakeAmp, this.shakeMs);
    if (Math.hypot(left.x, left.y) > amp) return;
    this.shakeStartMs = nowMs;
    this.shakeAmp = amp;
    this.shakeMs = ms;
  }

  /** True while a shake is moving the camera (tests). */
  get shaking(): boolean {
    return this.shakeNowMs - this.shakeStartMs < this.shakeMs;
  }

  /** Jumps straight to the target (spawn). */
  snapTo(targetIsoX: number, targetIsoY: number): void {
    this.follow(targetIsoX, targetIsoY, 1);
  }

  /** Moves the camera toward the target. Call in update() before anything reads the camera. */
  update(targetIsoX: number, targetIsoY: number, dtSeconds: number, nowMs = 0): void {
    this.shakeNowMs = nowMs;
    this.follow(targetIsoX, targetIsoY, followFactor(CAMERA.followLerp, dtSeconds));
  }

  private follow(targetIsoX: number, targetIsoY: number, factor: number): void {
    const c = this.cam;
    const s = nextScroll(this.baseX, this.baseY, targetIsoX, targetIsoY, c.width, c.height, factor);
    // Clamp here as well, so Phaser's own clamp in preRender has nothing left to change.
    this.baseX = c.clampX(s.x);
    this.baseY = c.clampY(s.y);
    // The shake moves view and pointer conversion together (pointerWorld reads this same scroll), so the
    // aim still lands exactly under the cursor while the screen shakes.
    const o = shakeOffset(this.shakeNowMs - this.shakeStartMs, this.shakeAmp, this.shakeMs);
    c.setScroll(this.baseX + o.x, this.baseY + o.y);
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
   * preRender, so while the camera moves this shows up to one frame of camera motion (hundredths of a
   * pixel while walking, several pixels during a dash or a screen shake) — that is Phaser's matrix
   * lagging, not the aim. Whole pixels with the camera still is a real bug.
   */
  crossCheck(gameX: number, gameY: number): number {
    const ours = gameToIso(gameX, gameY, this.view());
    const theirs = this.cam.getWorldPoint(gameX, gameY);
    return Math.hypot(ours.x - theirs.x, ours.y - theirs.y);
  }
}
