// The arena scene: draws a game session and feeds it input. The session is either offline training (the
// simulation runs here) or online play (the game server runs it; we predict the local player and
// interpolate the rest). Game rules live in @arena/shared; this scene only wires things together.

import Phaser from 'phaser';
import {
  angleOf,
  isClassId,
  ULT,
  type ClassId,
  createArenaMap,
  createFixedStepper,
  DEPTH_GROUND_OVERLAY,
  DEPTH_OVERLAY,
  keysToLabel,
  SIM_DT,
  worldToScreen,
  type ArenaMap,
  type CombatEvent,
  type FixedStepper,
  type PlayerInput,
  type RankRow,
  type Recording,
} from '@arena/shared';
import { CameraController } from '../camera/CameraController';
import { rememberClass, shouldOfferPicker } from '../classes/classChoice';
import { CLASS_INFO } from '../classes/classInfo';
import { ClassPicker } from '../../ui/classPicker';
import { reactTo } from '../feel/feelRules';
import { Sfx } from '../feel/Sfx';
import { clientToGame, isoToGame } from '../camera/viewport';
import { COLORS, DEBUG } from '../config/gameConfig';
import { FighterView } from '../entities/FighterView';
import { pickHoverTarget, SPRITE_BOXES, type HoverCandidate } from '../input/hoverTarget';
import { KeyboardInput, type KeyState } from '../input/KeyboardInput';
import { PointerTracker } from '../input/PointerTracker';
import { TouchControls, wantsTouchControls } from '../input/TouchControls';
import { assistAim, screenDirToWorldAngle } from '../input/touchMath';
import { diamond, strokePolygon } from '../isometric/isoShapes';
import { chooseSession } from '../session/chooseSession';
import type { NetSession } from '../session/NetSession';
import type { Frame, GameSession } from '../session/types';
import { CombatEffects, ProjectileLayer } from '../systems/combatRenderer';
import { createGround, TILES_TEXTURE_KEY, type GroundLayers } from '../systems/groundRenderer';
import { FLOOR_TILE } from '../systems/floorTiles';
import { createCharacterAnims, preloadCharacterArt } from '../entities/characterArt';
import { createObstacles, OBSTACLE_CELL, OBSTACLES_TEXTURE_KEY } from '../systems/obstacleRenderer';
import { DebugOverlay } from '../../ui/debugOverlay';
import { Hud } from '../../ui/hud';
import { KillFeedModel, KillFeedView } from '../../ui/killFeed';
import { LandscapeGuard } from '../../ui/landscape';
import { liveRanking, MatchHud } from '../../ui/matchHud';

/** Read-only snapshot for tests and tooling (exposed on window.__arena in main.ts). */
export interface ArenaSnapshot {
  mode: 'offline' | 'online';
  status: string;
  statusText: string;
  playerId: string;
  player: {
    x: number;
    y: number;
    vx: number;
    vy: number;
    hp: number;
    maxHp: number;
    alive: boolean;
    kills: number;
    deaths: number;
    attackReadyAt: number;
    skillReadyAt: number;
    abilityReadyAt: number;
    dashReadyAt: number;
    classId: string;
    nextClassId: string | null;
    ult: number;
    stealthed: boolean;
  } | null;
  fighters: Array<{
    id: string;
    kind: string;
    x: number;
    y: number;
    hp: number;
    alive: boolean;
    kills: number;
    deaths: number;
    away: boolean;
    classId: string;
    /** Hidden from this viewer (an enemy in stealth). */
    hidden: boolean;
    /** Sprite animation playing (players), e.g. "char-knight-front-walk". */
    animation: string;
  }>;
  /** Class picker on screen. */
  classPickerOpen: boolean;
  /** Kill feed lines on screen now, oldest first. */
  killFeed: string[];
  /** Online match (null offline): phase, seconds left in it, match number, final ranking at results. */
  match: {
    phase: 'waiting' | 'countdown' | 'playing' | 'results';
    secondsLeft: number;
    number: number;
    results: RankRow[] | null;
  } | null;
  /** Live ranking of the players in the room, and whether the scoreboard / results are on screen. */
  scoreboard: RankRow[];
  scoreboardVisible: boolean;
  /** Touch controls shown (phone / tablet), and input blocked because the screen is in portrait. */
  touch: { enabled: boolean; portraitBlocked: boolean };
  names: Record<string, string>;
  projectiles: number;
  time: number;
  mouseWorld: { x: number; y: number } | null;
  /** Fighter under the cursor (aim snaps to its feet), or null. */
  hoverTargetId: string | null;
  aimAngle: number | null;
  zoom: number;
  playerDepth: number;
  /** Totals since the page loaded, from simulation events. */
  /** `casts`: Q / E / R skills started. */
  totals: { hits: number; deaths: number; attacks: number; slashes: number; dashes: number; casts: number };
  /** Game feel since the page loaded: hit-stops and shakes started, sounds played, effects alive now. */
  feel: {
    muted: boolean;
    hitStops: number;
    frozen: boolean;
    shakes: number;
    shaking: boolean;
    sounds: number;
    bursts: number;
    ghosts: number;
    /** Dash afterimages drawn since the page loaded. */
    ghostsMade: number;
  };
  /** Online only: last reconciliation correction (tiles), inputs in flight, last ack, round trip. */
  net: { correction: number; pending: number; ackSeq: number; rttMs: number | null } | null;
}

export class ArenaScene extends Phaser.Scene {
  private map!: ArenaMap;
  private session!: GameSession;
  private views = new Map<string, FighterView>();
  private projectiles!: ProjectileLayer;
  private effects!: CombatEffects;
  private keyboard!: KeyboardInput;
  private pointer!: PointerTracker;
  private camera!: CameraController;
  private stepper!: FixedStepper;
  private ground!: GroundLayers;
  private overlay!: Phaser.GameObjects.Graphics;
  private airOverlay!: Phaser.GameObjects.Graphics;
  private debug!: DebugOverlay;
  private hud!: Hud;
  private readonly killFeed = new KillFeedModel();
  private killFeedView!: KillFeedView;
  private matchHud!: MatchHud;
  /** Phones / tablets only. */
  private touch: TouchControls | null = null;
  private landscape: LandscapeGuard | null = null;
  private frame: Frame = { time: 0, fighters: [], projectiles: [], events: [] };
  private debugGeometry = false;
  private cameraPlaced = false;
  private lastDebugAt = 0;
  private seq = 0;
  private lastKillerId: string | null = null;
  private mouseWorld: { x: number; y: number } | null = null;
  private hoverTargetId: string | null = null;
  private aimAngle: number | null = null;
  private readonly totals = { hits: 0, deaths: 0, attacks: 0, slashes: 0, dashes: 0, casts: 0 };
  private sfx!: Sfx;
  private picker!: ClassPicker;
  private touchClassKey = '';
  private muteBadge!: HTMLDivElement;
  /** Hit-stop: fighters and projectiles stay put on screen until this time (performance.now ms). */
  private freezeUntilMs = 0;
  private readonly feelCounts = { hitStops: 0, shakes: 0 };

  constructor() {
    super('arena');
  }

  /** Pixel art: character sheets and the map's tiles and obstacles (tools/art/). */
  preload(): void {
    preloadCharacterArt(this);
    this.load.spritesheet(TILES_TEXTURE_KEY, 'assets/world/tiles.png', {
      frameWidth: FLOOR_TILE.width,
      frameHeight: FLOOR_TILE.height,
    });
    this.load.spritesheet(OBSTACLES_TEXTURE_KEY, 'assets/world/obstacles.png', {
      frameWidth: OBSTACLE_CELL.width,
      frameHeight: OBSTACLE_CELL.height,
    });
  }

  create(): void {
    createCharacterAnims(this);
    this.map = createArenaMap();
    this.ground = createGround(this, this.map);
    createObstacles(this, this.map);

    this.session = chooseSession(this.map);
    this.projectiles = new ProjectileLayer(this);
    this.overlay = this.add.graphics().setDepth(DEPTH_GROUND_OVERLAY + 2);
    this.airOverlay = this.add.graphics().setDepth(DEPTH_OVERLAY - 1);
    this.effects = new CombatEffects(this, this.overlay, this.airOverlay);
    this.keyboard = new KeyboardInput(this);
    this.pointer = new PointerTracker(window);
    this.camera = new CameraController(this, this.map);
    const spawn = this.map.spawns[0]!;
    const spawnIso = worldToScreen(spawn.x, spawn.y);
    this.camera.snapTo(spawnIso.x, spawnIso.y);
    this.stepper = createFixedStepper(SIM_DT);
    this.debug = new DebugOverlay();
    if (wantsTouchControls()) {
      this.touch = new TouchControls();
      this.landscape = new LandscapeGuard();
      document.body.classList.add('touch');
      if (!new URLSearchParams(window.location.search).has('debug')) this.debug.hide();
    }
    this.hud = new Hud();
    this.killFeedView = new KillFeedView();
    this.matchHud = new MatchHud();

    this.setDebugGeometry(false);
    this.input.keyboard?.on('keydown-G', () => this.setDebugGeometry(!this.debugGeometry));
    this.picker = new ClassPicker(
      (c) => this.pickClass(c),
      () => this.togglePicker(),
    );
    if (shouldOfferPicker(window.location.search)) this.togglePicker();
    this.sfx = new Sfx();
    this.muteBadge = document.createElement('div');
    this.muteBadge.className = 'mute-badge';
    this.muteBadge.textContent = '🔇 M';
    this.muteBadge.title = 'Sound off — press M';
    document.body.appendChild(this.muteBadge);
    this.muteBadge.hidden = !this.sfx.muted;
    this.input.keyboard?.on('keydown-M', () => {
      this.muteBadge.hidden = !this.sfx.toggleMute();
    });
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.pointer.destroy();
      this.sfx.destroy();
      this.picker.destroy();
      this.muteBadge.remove();
      this.session.destroy();
      this.matchHud.destroy();
      this.touch?.destroy();
      this.landscape?.destroy();
    });
  }

  override update(_time: number, deltaMs: number): void {
    const me = this.session.me();
    const playerId = this.session.playerId();
    // Phones in portrait: show the rotate prompt and ignore every input.
    this.landscape?.update();
    // The class picker takes the keys (1–4) and covers the screen: no game input meanwhile.
    const blocked = (this.landscape?.blocked ?? false) || this.picker.isOpen;
    if (blocked) this.touch?.release();
    const kb = this.keyboard.read();
    const touch = this.touch?.read() ?? null;
    if (this.touch?.takeClassTap()) this.togglePicker();
    const keys: KeyState = {
      up: !blocked && (kb.up || !!touch?.keys.up),
      down: !blocked && (kb.down || !!touch?.keys.down),
      left: !blocked && (kb.left || !!touch?.keys.left),
      right: !blocked && (kb.right || !!touch?.keys.right),
      skill: !blocked && (kb.skill || !!touch?.skill),
      dash: !blocked && (kb.dash || !!touch?.dash),
      ability: !blocked && (kb.ability || !!touch?.ability),
      ult: !blocked && (kb.ult || !!touch?.ult),
    };

    // Aim used by the simulation. Touch: the aim stick's direction (with aim assist), firing while pushed.
    // Mouse: the fighter under the cursor (its feet) or else the ground point under the mouse, with the camera
    // as it is now, measured from the player's simulated position.
    const touchAim = !blocked && touch?.aim && me ? this.touchAimAngle(me, touch.aim, playerId) : null;
    const aimTarget = touchAim === null ? this.aimPoint(playerId) : null;
    let simAim = this.aimAngle ?? 0;
    // How far the aimed point is (targeted skills: blink, arrow rain, meteor). Touch: as far as it reaches.
    let aimDist: number | undefined;
    if (touchAim !== null) simAim = touchAim;
    else if (aimTarget && me) {
      const dx = aimTarget.x - me.x;
      const dy = aimTarget.y - me.y;
      if (Math.hypot(dx, dy) > 1e-6) simAim = angleOf(dx, dy);
      aimDist = Math.hypot(dx, dy);
    }
    const attack =
      !blocked && (touchAim !== null ? !!touch?.firing : aimTarget !== null && this.pointer.primaryDown);

    const alpha = this.stepper.advance(deltaMs / 1000, (dt) => {
      this.session.step(this.buildInput(keys, simAim, attack, aimDist), dt);
    });

    this.frame = this.session.frame(performance.now() / 1000, alpha, deltaMs / 1000);
    const names = this.session.names();
    const nowMs = performance.now();
    this.react(playerId, nowMs);
    const frozen = nowMs < this.freezeUntilMs;
    this.syncViews(playerId, names, frozen);
    this.applyStealth(playerId);
    this.projectiles.sync(this.frame.projectiles, playerId, frozen);

    const myView = this.views.get(playerId);
    if (myView) {
      const p = myView.renderPos;
      const iso = worldToScreen(p.x, p.y);
      if (!this.cameraPlaced) {
        this.camera.snapTo(iso.x, iso.y);
        this.cameraPlaced = true;
      } else {
        this.camera.update(iso.x, iso.y, deltaMs / 1000, nowMs);
      }
    }

    // Displayed aim is recomputed after this frame's camera move, so the aim line and hovered tile stay
    // exactly under the cursor while the camera scrolls (see docs/ARCHITECTURE.md).
    this.mouseWorld = this.camera.pointerWorld(this.pointer);
    const shownAim = touchAim === null ? this.aimPoint(playerId) : null;
    if (touchAim !== null) {
      this.aimAngle = touchAim;
      this.hoverTargetId = null;
    } else if (shownAim && myView) {
      const dx = shownAim.x - myView.renderPos.x;
      const dy = shownAim.y - myView.renderPos.y;
      this.aimAngle = Math.hypot(dx, dy) > 1e-6 ? angleOf(dx, dy) : this.aimAngle;
    }

    this.countEvents(this.frame.events, playerId);
    const now = performance.now() / 1000;
    this.killFeed.push(this.frame.events, names, playerId, now);
    this.killFeedView.render(this.killFeed.visible(now));
    const present = this.frame.fighters.filter(({ f }) => f.kind === 'player' && !f.away).length;
    this.matchHud.update(
      this.session.match(),
      this.session.matchSecondsLeft(),
      present,
      liveRanking(
        this.frame.fighters.map((ff) => ff.f),
        names,
      ),
      playerId,
    );
    this.overlay.clear();
    this.airOverlay.clear();
    this.effects.handle(
      this.frame.events,
      this.frame.fighters.map((ff) => ff.f),
      this.frame.time,
      playerId,
    );
    this.effects.draw(this.frame.time, (id) => this.views.get(id)?.renderPos);
    this.startAttackAnims(this.frame.events);
    this.drawAimOverlay(playerId, me?.alive ?? false);

    if (this.touch) {
      this.matchHud.setScoreboardHeld(touch?.scores ?? false);
      if (me) {
        const t = this.frame.time;
        this.touch.setCooldowns(me.skillReadyAt - t, me.dashReadyAt - t, (me.abilityReadyAt ?? 0) - t);
        this.touch.setUltCharge((me.ult ?? 0) / ULT.max);
        if (me.classId !== this.touchClassKey && isClassId(me.classId)) {
          this.touchClassKey = me.classId;
          const info = CLASS_INFO[me.classId];
          this.touch.setLabels({
            skill: info.q.name,
            ability: info.e.name,
            ult: info.r.name,
            dash: info.dash.name,
          });
        }
      }
    }
    this.hud.update(me, this.frame.time, this.killerName(names), this.session.statusText());
    this.updateDebug(keys, playerId);
  }

  /** For tests and tooling; values only, never live references. */
  snapshot(): ArenaSnapshot {
    const s = this.session.me();
    const playerId = this.session.playerId();
    return {
      mode: this.session.mode,
      status: this.session.status(),
      statusText: this.session.statusText(),
      playerId,
      player: s
        ? {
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
            abilityReadyAt: s.abilityReadyAt ?? 0,
            dashReadyAt: s.dashReadyAt,
            maxHp: s.maxHp,
            classId: s.classId,
            nextClassId: s.nextClassId ?? null,
            ult: s.ult ?? 0,
            stealthed: this.frame.time < (s.stealthUntil ?? -1),
          }
        : null,
      fighters: this.frame.fighters.map(({ f, x, y }) => ({
        id: f.id,
        kind: f.kind,
        x,
        y,
        hp: f.hp,
        alive: f.alive,
        kills: f.kills,
        deaths: f.deaths,
        away: f.away === true,
        classId: f.classId,
        hidden: this.views.get(f.id)?.hidden ?? false,
        animation: this.views.get(f.id)?.animation ?? '',
      })),
      classPickerOpen: this.picker.isOpen,
      killFeed: this.killFeed.visible(performance.now() / 1000).map((l) => l.text),
      match: (() => {
        const m = this.session.match();
        return m
          ? {
              phase: m.phase,
              secondsLeft: this.session.matchSecondsLeft(),
              number: m.number,
              results: m.results,
            }
          : null;
      })(),
      scoreboard: liveRanking(
        this.frame.fighters.map((ff) => ff.f),
        this.session.names(),
      ),
      scoreboardVisible: this.matchHud.scoreboardVisible,
      touch: { enabled: this.touch !== null, portraitBlocked: this.landscape?.blocked ?? false },
      names: { ...this.session.names() },
      projectiles: this.frame.projectiles.length,
      time: this.frame.time,
      mouseWorld: this.mouseWorld ? { ...this.mouseWorld } : null,
      hoverTargetId: this.hoverTargetId,
      aimAngle: this.aimAngle,
      zoom: this.camera.cam.zoom,
      playerDepth: this.views.get(playerId)?.container.depth ?? 0,
      totals: { ...this.totals },
      feel: {
        muted: this.sfx.muted,
        hitStops: this.feelCounts.hitStops,
        frozen: performance.now() < this.freezeUntilMs,
        shakes: this.feelCounts.shakes,
        shaking: this.camera.shaking,
        sounds: this.sfx.played,
        ...this.effects.active,
      },
      net: this.session.mode === 'online' ? (this.session as NetSession).netStats() : null,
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

  /** Offline: the last 15–30 s of input plus the world it started from (replays exactly). Online: null. */
  recording(note?: string): Recording | null {
    return this.session.recording(note);
  }

  /** Hit-stop, screen shake and sounds for this frame's events. */
  private react(playerId: string, nowMs: number): void {
    if (this.frame.events.length === 0) return;
    const byId = new Map(this.frame.fighters.map(({ f, x, y }) => [f.id, { x, y }]));
    const r = reactTo(this.frame.events, playerId, (id) => byId.get(id));
    if (r.hitStopMs > 0) {
      this.freezeUntilMs = Math.max(this.freezeUntilMs, nowMs + r.hitStopMs);
      this.feelCounts.hitStops += 1;
    }
    if (r.shake) {
      this.camera.shake(r.shake.amp, r.shake.ms, nowMs);
      this.feelCounts.shakes += 1;
    }
    for (const sound of r.sounds) this.sfx.play(sound);
  }

  /**
   * Creates views for new fighters, removes views of fighters that left, and places every view.
   * `frozen` (hit-stop): views keep their on-screen positions but still show flashes and HP.
   */
  private syncViews(playerId: string, names: Record<string, string>, frozen = false): void {
    const seen = new Set<string>();
    for (const { f, x, y } of this.frame.fighters) {
      seen.add(f.id);
      let v = this.views.get(f.id);
      if (!v) {
        v = new FighterView(this, f.id, f.kind);
        v.setCollisionVisible(this.debugGeometry);
        this.views.set(f.id, v);
      }
      if (frozen) v.sync(f, v.renderPos.x, v.renderPos.y, this.frame.time);
      else v.sync(f, x, y, this.frame.time);
      const label = this.session.mode === 'online' && f.kind === 'player' ? (names[f.id] ?? '') : '';
      v.setName(label && f.away ? `${label} (away)` : label);
    }
    for (const [id, v] of this.views) {
      if (!seen.has(id)) {
        v.destroy();
        this.views.delete(id);
      }
    }
    if (playerId && !this.views.has(playerId)) this.cameraPlaced = false;
  }

  /**
   * Where the player is aiming, in world coordinates: the feet of the fighter whose sprite is under the
   * cursor, else the ground point under the cursor. Null before the mouse has moved. Also updates
   * hoverTargetId. See input/hoverTarget.ts for why.
   */
  private aimPoint(playerId: string): { x: number; y: number } | null {
    if (!this.pointer.hasPosition) {
      this.hoverTargetId = null;
      return null;
    }
    const cam = this.camera.view();
    const rect = this.game.canvas.getBoundingClientRect();
    const { width, height } = this.scale.gameSize;
    const cursor = clientToGame(this.pointer.clientX, this.pointer.clientY, rect, width, height);
    const candidates: HoverCandidate[] = [];
    for (const { f } of this.frame.fighters) {
      if (f.id === playerId || !f.alive || f.away) continue;
      const v = this.views.get(f.id);
      if (!v || v.hidden) continue; // can't hover what you can't see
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
      // Aim at the target's drawn position: online, remote players are drawn where the server last saw them.
      const v = this.views.get(hit.id)!;
      return { x: v.renderPos.x, y: v.renderPos.y };
    }
    return this.camera.pointerWorld(this.pointer);
  }

  /** World aim from the touch aim stick, snapped onto a drawn enemy within the assist cone. */
  private touchAimAngle(
    me: { x: number; y: number },
    stick: { dx: number; dy: number },
    playerId: string,
  ): number {
    const enemies: Array<{ x: number; y: number }> = [];
    for (const { f } of this.frame.fighters) {
      if (f.id === playerId || !f.alive || f.away) continue;
      const v = this.views.get(f.id);
      if (v && !v.hidden) enemies.push(v.renderPos);
    }
    return assistAim(me, screenDirToWorldAngle(stick.dx, stick.dy), enemies);
  }

  /** Attack swings: a shot, a melee / skill strike or a wind-up by that fighter. */
  private startAttackAnims(events: CombatEvent[]): void {
    for (const e of events) {
      const id =
        e.type === 'attack' || e.type === 'cast'
          ? e.fighterId
          : e.type === 'slash' &&
              e.skill !== 'rogue.bladeStorm' &&
              !e.skill?.endsWith('.rain') &&
              e.skill !== 'mage.meteor'
            ? e.fighterId
            : null;
      if (id) this.views.get(id)?.playAttack(this.frame.time);
    }
  }

  /** Stealthed fighters: see-through to themselves, invisible to everyone else. */
  private applyStealth(playerId: string): void {
    const t = this.frame.time;
    for (const { f } of this.frame.fighters) {
      const v = this.views.get(f.id);
      if (!v) continue;
      const stealthed = f.alive && t < (f.stealthUntil ?? -1);
      v.setStealth(!stealthed ? 'none' : f.id === playerId ? 'self' : 'hidden');
    }
  }

  private togglePicker(): void {
    const me = this.session.me();
    const midMatch = this.session.mode === 'online' && this.session.match()?.phase === 'playing';
    this.picker.toggle(me?.classId ?? '', midMatch ? '比賽中：下次重生時換成新職業' : '立即生效');
  }

  private pickClass(c: ClassId): void {
    rememberClass(c);
    this.session.chooseClass(c);
  }

  private buildInput(keys: KeyState, aimAngle: number, attack: boolean, aimDist?: number): PlayerInput {
    this.seq += 1;
    return {
      seq: this.seq,
      up: keys.up,
      down: keys.down,
      left: keys.left,
      right: keys.right,
      aimAngle,
      attack,
      skill: keys.skill,
      dash: keys.dash,
      ability: keys.ability,
      ult: keys.ult,
      ...(aimDist !== undefined ? { aimDist } : {}),
    };
  }

  private countEvents(events: CombatEvent[], playerId: string): void {
    for (const e of events) {
      if (e.type === 'hit') this.totals.hits += 1;
      else if (e.type === 'death') {
        this.totals.deaths += 1;
        if (e.targetId === playerId) this.lastKillerId = e.killerId;
      } else if (e.type === 'attack') this.totals.attacks += 1;
      else if (e.type === 'slash') this.totals.slashes += 1;
      else if (e.type === 'dash') this.totals.dashes += 1;
      else if (e.type === 'cast') this.totals.casts += 1;
    }
  }

  private killerName(names: Record<string, string>): string | null {
    if (!this.lastKillerId) return null;
    return names[this.lastKillerId] ?? this.lastKillerId;
  }

  private setDebugGeometry(on: boolean): void {
    this.debugGeometry = on;
    this.ground.setDebugVisible(on);
    for (const v of this.views.values()) v.setCollisionVisible(on);
  }

  /** Ground-level overlays: hover ring, hovered tile and the aim line. Drawn under all sorted objects. */
  private drawAimOverlay(playerId: string, alive: boolean): void {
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
    const view = this.views.get(playerId);
    if (this.aimAngle !== null && alive && view) {
      const p = view.renderPos;
      const from = worldToScreen(p.x, p.y);
      const len = DEBUG.aimLineLength;
      const tip = worldToScreen(p.x + Math.cos(this.aimAngle) * len, p.y + Math.sin(this.aimAngle) * len);
      g.lineStyle(2, COLORS.aimLine, 0.9);
      g.lineBetween(from.x, from.y, tip.x, tip.y);
      g.fillStyle(COLORS.aimLine, 0.9);
      g.fillCircle(tip.x, tip.y, 3);
    }
  }

  private updateDebug(keys: KeyState, playerId: string): void {
    const now = performance.now();
    if (now - this.lastDebugAt < DEBUG.refreshMs) return;
    this.lastDebugAt = now;
    const view = this.views.get(playerId);
    const p = view?.renderPos ?? { x: 0, y: 0 };
    const iso = worldToScreen(p.x, p.y);
    const cam = this.camera.view();
    const s = this.session.me();
    const t = this.frame.time;
    const cd = (readyAt: number) => Math.max(0, readyAt - t).toFixed(1);
    const net = this.session.mode === 'online' ? (this.session as NetSession).netStats() : null;
    this.debug.update({
      fps: this.game.loop.actualFps,
      playerWorld: { x: p.x, y: p.y },
      playerIso: iso,
      playerCanvas: isoToGame(iso.x, iso.y, cam),
      mouseWorld: this.mouseWorld,
      aimAngleDeg: this.aimAngle === null ? null : (this.aimAngle * 180) / Math.PI,
      moveDir: keysToLabel(keys),
      speed: s ? Math.hypot(s.vx, s.vy) : 0,
      zoom: cam.zoom,
      cameraCheckPx: this.camera.crossCheck(cam.width * 0.25, cam.height * 0.75),
      viewport: { width: Math.round(cam.width), height: Math.round(cam.height) },
      combat: s
        ? `hp ${s.hp}  ${s.cast ? 'casting ' : ''}${s.dash ? 'dashing ' : ''}` +
          `cd atk ${cd(s.attackReadyAt)} Q ${cd(s.skillReadyAt)} dash ${cd(s.dashReadyAt)}  ` +
          `proj ${this.frame.projectiles.length}`
        : '—',
      net: net
        ? `ack ${net.ackSeq}  in flight ${net.pending}  correction ${net.correction.toFixed(3)}  ` +
          `rtt ${net.rttMs === null ? '—' : Math.round(net.rttMs)} ms`
        : this.session.statusText(),
    });
  }
}
