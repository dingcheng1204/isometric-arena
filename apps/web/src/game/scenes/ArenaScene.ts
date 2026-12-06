// The arena scene: runs the shared combat world at a fixed rate and draws it. Phase 2: one player on the
// training ground (dummies + turret). The scene only wires things together; game rules live in
// @arena/shared (stepWorld), drawing in the small modules imported here.

import Phaser from 'phaser';
import {
  angleOf,
  createArenaMap,
  createFixedStepper,
  createInputRecorder,
  createTrainingWorld,
  DEPTH_GROUND_OVERLAY,
  DEPTH_OVERLAY,
  findFighter,
  keysToLabel,
  SIM_DT,
  SIM_HZ,
  stepWorld,
  worldToScreen,
  type ArenaMap,
  type CombatEvent,
  type CombatWorld,
  type Fighter,
  type FixedStepper,
  type InputRecorder,
  type PlayerInput,
  type Recording,
} from '@arena/shared';
import { CameraController } from '../camera/CameraController';
import { clientToGame, isoToGame } from '../camera/viewport';
import { COLORS, DEBUG, RECORDING_SEGMENT_SECONDS } from '../config/gameConfig';
import { FighterView } from '../entities/FighterView';
import { KeyboardInput, type KeyState } from '../input/KeyboardInput';
import { pickHoverTarget, SPRITE_BOXES, type HoverCandidate } from '../input/hoverTarget';
import { PointerTracker } from '../input/PointerTracker';
import { diamond, strokePolygon } from '../isometric/isoShapes';
import { CombatEffects, ProjectileLayer } from '../systems/combatRenderer';
import { createGround, type GroundLayers } from '../systems/groundRenderer';
import { createObstacles } from '../systems/obstacleRenderer';
import { DebugOverlay } from '../../ui/debugOverlay';
import { Hud } from '../../ui/hud';

export const PLAYER_ID = 'p1';

/** Read-only snapshot for tests and tooling (exposed on window.__arena in main.ts). */
export interface ArenaSnapshot {
  player: {
    x: number;
    y: number;
    vx: number;
    vy: number;
    hp: number;
    alive: boolean;
    kills: number;
    deaths: number;
    attackReadyAt: number;
    skillReadyAt: number;
    dashReadyAt: number;
  };
  fighters: Array<{ id: string; kind: string; x: number; y: number; hp: number; alive: boolean }>;
  projectiles: number;
  time: number;
  mouseWorld: { x: number; y: number } | null;
  /** Fighter under the cursor (aim snaps to its feet), or null. */
  hoverTargetId: string | null;
  aimAngle: number | null;
  zoom: number;
  playerDepth: number;
  /** Totals since the page loaded, from simulation events. */
  totals: { hits: number; deaths: number; attacks: number; slashes: number; dashes: number };
}

const NAMES: Record<string, string> = {
  turret: 'the turret',
  'dummy-still': 'a dummy',
  'dummy-patrol': 'a dummy',
};

export class ArenaScene extends Phaser.Scene {
  private map!: ArenaMap;
  private world!: CombatWorld;
  private views = new Map<string, FighterView>();
  private projectiles!: ProjectileLayer;
  private effects!: CombatEffects;
  private keyboard!: KeyboardInput;
  private pointer!: PointerTracker;
  private camera!: CameraController;
  private stepper!: FixedStepper;
  private recorder!: InputRecorder;
  private ground!: GroundLayers;
  private overlay!: Phaser.GameObjects.Graphics;
  private airOverlay!: Phaser.GameObjects.Graphics;
  private debug!: DebugOverlay;
  private hud!: Hud;
  private debugGeometry = false;
  private lastDebugAt = 0;
  private seq = 0;
  private lastKillerId: string | null = null;
  private mouseWorld: { x: number; y: number } | null = null;
  private hoverTargetId: string | null = null;
  private aimAngle: number | null = null;
  private readonly totals = { hits: 0, deaths: 0, attacks: 0, slashes: 0, dashes: 0 };

  constructor() {
    super('arena');
  }

  create(): void {
    this.map = createArenaMap();
    this.ground = createGround(this, this.map);
    createObstacles(this, this.map);

    this.world = createTrainingWorld(this.map, PLAYER_ID);
    for (const f of this.world.fighters) this.views.set(f.id, new FighterView(this, f.id, f.kind));
    this.projectiles = new ProjectileLayer(this);

    this.overlay = this.add.graphics().setDepth(DEPTH_GROUND_OVERLAY + 2);
    this.airOverlay = this.add.graphics().setDepth(DEPTH_OVERLAY - 1);
    this.effects = new CombatEffects(this, this.overlay, this.airOverlay);
    this.keyboard = new KeyboardInput(this);
    this.pointer = new PointerTracker(window);
    this.camera = new CameraController(this, this.map);
    const me = this.me();
    const spawnIso = worldToScreen(me.x, me.y);
    this.camera.snapTo(spawnIso.x, spawnIso.y);
    this.stepper = createFixedStepper(SIM_DT);
    this.recorder = createInputRecorder(SIM_DT, RECORDING_SEGMENT_SECONDS * SIM_HZ);
    this.debug = new DebugOverlay();
    this.hud = new Hud();

    this.setDebugGeometry(false);
    this.input.keyboard?.on('keydown-G', () => this.setDebugGeometry(!this.debugGeometry));
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.pointer.destroy());
  }

  override update(_time: number, deltaMs: number): void {
    const keys = this.keyboard.read();
    const me = this.me();

    // Aim used by the simulation: the fighter under the cursor (its feet) or else the ground point under the
    // mouse, with the camera as it is now, measured from the player's simulated position.
    const aimTarget = this.aimPoint();
    let simAim = this.aimAngle ?? 0;
    if (aimTarget) {
      const dx = aimTarget.x - me.x;
      const dy = aimTarget.y - me.y;
      if (Math.hypot(dx, dy) > 1e-6) simAim = angleOf(dx, dy);
    }

    const stepEvents: CombatEvent[] = [];
    const alpha = this.stepper.advance(deltaMs / 1000, (dt) => {
      const input = this.buildInput(keys, simAim, aimTarget !== null);
      const inputs = { [PLAYER_ID]: input };
      this.recorder.record(this.world, inputs);
      stepWorld(this.world, inputs, dt, this.map);
      stepEvents.push(...this.world.events);
    });

    for (const f of this.world.fighters) this.views.get(f.id)?.sync(f, alpha, this.world.time);
    this.projectiles.sync(this.world.projectiles, alpha, PLAYER_ID);

    const view = this.views.get(PLAYER_ID)!;
    const p = view.renderPos;
    const playerIso = worldToScreen(p.x, p.y);
    this.camera.update(playerIso.x, playerIso.y, deltaMs / 1000);

    // Displayed aim is recomputed after this frame's camera move, so the aim line and hovered tile stay
    // exactly under the cursor while the camera scrolls (see docs/ARCHITECTURE.md).
    this.mouseWorld = this.camera.pointerWorld(this.pointer);
    const shownAim = this.aimPoint();
    if (shownAim) {
      const dx = shownAim.x - p.x;
      const dy = shownAim.y - p.y;
      this.aimAngle = Math.hypot(dx, dy) > 1e-6 ? angleOf(dx, dy) : this.aimAngle;
    }
    if (this.aimAngle !== null) {
      // Screen-x component of the world aim direction decides which way the placeholder faces.
      view.setAimScreenDx(Math.cos(this.aimAngle) - Math.sin(this.aimAngle));
    }

    this.countEvents(stepEvents);
    this.overlay.clear();
    this.airOverlay.clear();
    this.effects.handle(stepEvents, this.world, PLAYER_ID);
    this.effects.draw(this.world.time, (id) => this.views.get(id)?.renderPos);
    this.drawAimOverlay(me.alive);

    this.hud.update(me, this.world.time, me.alive ? null : this.killerName());
    this.updateDebug(keys);
  }

  /** For tests and tooling; values only, never live references. */
  snapshot(): ArenaSnapshot {
    const s = this.me();
    return {
      player: {
        x: s.x,
        y: s.y,
        vx: s.vx,
        vy: s.vy,
        hp: s.hp,
        alive: s.alive,
        kills: s.kills,
        deaths: s.deaths,
        attackReadyAt: s.attackReadyAt,
        skillReadyAt: s.skillReadyAt,
        dashReadyAt: s.dashReadyAt,
      },
      fighters: this.world.fighters.map((f) => ({
        id: f.id,
        kind: f.kind,
        x: f.x,
        y: f.y,
        hp: f.hp,
        alive: f.alive,
      })),
      projectiles: this.world.projectiles.length,
      time: this.world.time,
      mouseWorld: this.mouseWorld ? { ...this.mouseWorld } : null,
      hoverTargetId: this.hoverTargetId,
      aimAngle: this.aimAngle,
      zoom: this.camera.cam.zoom,
      playerDepth: this.views.get(PLAYER_ID)!.container.depth,
      totals: { ...this.totals },
    };
  }

  /** Client (CSS) position of a world point with the current camera — lets tests aim at things. */
  worldToClient(x: number, y: number): { x: number; y: number } {
    const iso = worldToScreen(x, y);
    const g = isoToGame(iso.x, iso.y, this.camera.view());
    const rect = this.game.canvas.getBoundingClientRect();
    const { width, height } = this.scale.gameSize;
    return { x: rect.left + (g.x * rect.width) / width, y: rect.top + (g.y * rect.height) / height };
  }

  /** The last 15–30 s of input plus the world it started from: replays exactly with replayRecording. */
  recording(note?: string): Recording | null {
    return this.recorder.export(note);
  }

  /**
   * Where the player is aiming, in world coordinates: the feet of the fighter whose sprite is under the
   * cursor, else the ground point under the cursor. Null before the mouse has moved. Also updates
   * hoverTargetId. See input/hoverTarget.ts for why.
   */
  private aimPoint(): { x: number; y: number } | null {
    if (!this.pointer.hasPosition) {
      this.hoverTargetId = null;
      return null;
    }
    const cam = this.camera.view();
    const rect = this.game.canvas.getBoundingClientRect();
    const { width, height } = this.scale.gameSize;
    const cursor = clientToGame(this.pointer.clientX, this.pointer.clientY, rect, width, height);
    const candidates: HoverCandidate[] = [];
    for (const f of this.world.fighters) {
      if (f.id === PLAYER_ID || !f.alive) continue;
      const v = this.views.get(f.id);
      if (!v) continue;
      const iso = worldToScreen(v.renderPos.x, v.renderPos.y);
      const g = isoToGame(iso.x, iso.y, cam);
      candidates.push({
        id: f.id,
        feetX: g.x,
        feetY: g.y,
        depth: v.container.depth,
        box: SPRITE_BOXES[f.kind],
      });
    }
    const hit = pickHoverTarget(cursor.x, cursor.y, candidates, cam.zoom);
    this.hoverTargetId = hit?.id ?? null;
    if (hit) {
      const f = findFighter(this.world, hit.id)!;
      return { x: f.x, y: f.y };
    }
    return this.camera.pointerWorld(this.pointer);
  }

  private me(): Fighter {
    const f = findFighter(this.world, PLAYER_ID);
    if (!f) throw new Error('player missing from world');
    return f;
  }

  private buildInput(keys: KeyState, aimAngle: number, hasAim: boolean): PlayerInput {
    this.seq += 1;
    return {
      seq: this.seq,
      up: keys.up,
      down: keys.down,
      left: keys.left,
      right: keys.right,
      aimAngle,
      attack: hasAim && this.pointer.primaryDown,
      skill: keys.skill,
      dash: keys.dash,
    };
  }

  private countEvents(events: CombatEvent[]): void {
    for (const e of events) {
      if (e.type === 'hit') this.totals.hits += 1;
      else if (e.type === 'death') {
        this.totals.deaths += 1;
        if (e.targetId === PLAYER_ID) this.lastKillerId = e.killerId;
      } else if (e.type === 'attack') this.totals.attacks += 1;
      else if (e.type === 'slash') this.totals.slashes += 1;
      else if (e.type === 'dash') this.totals.dashes += 1;
    }
  }

  private killerName(): string | null {
    if (!this.lastKillerId) return null;
    return NAMES[this.lastKillerId] ?? this.lastKillerId;
  }

  private setDebugGeometry(on: boolean): void {
    this.debugGeometry = on;
    this.ground.setDebugVisible(on);
    for (const v of this.views.values()) v.setCollisionVisible(on);
  }

  /** Ground-level overlays: hovered tile and the aim line. Drawn under all sorted objects. */
  private drawAimOverlay(alive: boolean): void {
    const g = this.overlay;
    if (this.hoverTargetId) {
      const v = this.views.get(this.hoverTargetId);
      if (v) {
        const c = worldToScreen(v.renderPos.x, v.renderPos.y);
        g.lineStyle(2, COLORS.telegraph, 0.9);
        g.strokeEllipse(c.x, c.y, 34, 16);
      }
    }
    if (this.mouseWorld) {
      const tx = Math.floor(this.mouseWorld.x);
      const ty = Math.floor(this.mouseWorld.y);
      if (tx >= 0 && ty >= 0 && tx < this.map.width && ty < this.map.height) {
        const c = worldToScreen(tx + 0.5, ty + 0.5);
        strokePolygon(g, diamond(c.x, c.y), COLORS.hoverTile, 2, 0.8);
      }
    }
    if (this.aimAngle !== null && alive) {
      const p = this.views.get(PLAYER_ID)!.renderPos;
      const from = worldToScreen(p.x, p.y);
      const len = DEBUG.aimLineLength;
      const tip = worldToScreen(p.x + Math.cos(this.aimAngle) * len, p.y + Math.sin(this.aimAngle) * len);
      g.lineStyle(2, COLORS.aimLine, 0.9);
      g.lineBetween(from.x, from.y, tip.x, tip.y);
      g.fillStyle(COLORS.aimLine, 0.9);
      g.fillCircle(tip.x, tip.y, 3);
    }
  }

  private updateDebug(keys: KeyState): void {
    const now = performance.now();
    if (now - this.lastDebugAt < DEBUG.refreshMs) return;
    this.lastDebugAt = now;
    const p = this.views.get(PLAYER_ID)!.renderPos;
    const iso = worldToScreen(p.x, p.y);
    const view = this.camera.view();
    const s = this.me();
    const t = this.world.time;
    const cd = (readyAt: number) => Math.max(0, readyAt - t).toFixed(1);
    this.debug.update({
      fps: this.game.loop.actualFps,
      playerWorld: { x: p.x, y: p.y },
      playerIso: iso,
      playerCanvas: isoToGame(iso.x, iso.y, view),
      mouseWorld: this.mouseWorld,
      aimAngleDeg: this.aimAngle === null ? null : (this.aimAngle * 180) / Math.PI,
      moveDir: keysToLabel(keys),
      speed: Math.hypot(s.vx, s.vy),
      zoom: view.zoom,
      cameraCheckPx: this.camera.crossCheck(view.width * 0.25, view.height * 0.75),
      viewport: { width: Math.round(view.width), height: Math.round(view.height) },
      combat:
        `hp ${s.hp}  ${s.cast ? 'casting ' : ''}${s.dash ? 'dashing ' : ''}` +
        `cd atk ${cd(s.attackReadyAt)} Q ${cd(s.skillReadyAt)} dash ${cd(s.dashReadyAt)}  ` +
        `proj ${this.world.projectiles.length}  rec ${(this.recorder.frameCount / SIM_HZ).toFixed(0)}s`,
    });
  }
}
