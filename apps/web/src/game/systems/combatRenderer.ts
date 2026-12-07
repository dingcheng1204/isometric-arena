// Projectiles and combat feedback, all read from the combat world and its events:
// slash wind-up telegraphs, slash flashes, projectile impacts and trails, hit sparks, death bursts, dash
// afterimages and floating damage numbers.

import Phaser from 'phaser';
import {
  DASH,
  DEPTH_GROUND_OVERLAY,
  DEPTH_OVERLAY,
  dashById,
  skillById,
  worldToScreen,
  type CombatEvent,
  type Fighter,
  type SkillDef,
} from '@arena/shared';
import { COLORS, COMBAT_FX, FEEL } from '../config/gameConfig';
import { fillPolygon, strokePolygon, type Pt } from '../isometric/isoShapes';
import { applyDepth } from './depthSort';

/** A world-space circle projected to iso screen points. */
export function circlePoints(cx: number, cy: number, radius: number, segments = 28): Pt[] {
  const pts: Pt[] = [];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    pts.push(worldToScreen(cx + Math.cos(a) * radius, cy + Math.sin(a) * radius));
  }
  return pts;
}

/** A world-space strip from (cx, cy) along `angle`, projected to iso screen points. */
export function linePoints(cx: number, cy: number, angle: number, length: number, width: number): Pt[] {
  const ux = Math.cos(angle);
  const uy = Math.sin(angle);
  const px = -uy * (width / 2);
  const py = ux * (width / 2);
  return [
    worldToScreen(cx + px, cy + py),
    worldToScreen(cx + ux * length + px, cy + uy * length + py),
    worldToScreen(cx + ux * length - px, cy + uy * length - py),
    worldToScreen(cx - px, cy - py),
  ];
}

/** The ground shape a skill covers (null for projectiles, blinks, buffs). `extra` widens it. */
export function shapePoints(
  skill: SkillDef,
  cx: number,
  cy: number,
  angle: number,
  extra: number,
): Pt[] | null {
  switch (skill.kind) {
    case 'sector':
      return sectorPoints(cx, cy, skill.range + extra, angle, skill.arc);
    case 'circle':
    case 'zone':
    case 'bladeStorm':
      return circlePoints(cx, cy, skill.radius + extra);
    case 'line':
      return linePoints(cx, cy, angle, skill.length + extra, skill.width);
    case 'rush':
      return linePoints(cx, cy, angle, skill.speed * skill.duration, 0.9);
    default:
      return null;
  }
}

/** A world-space circular sector projected to iso screen points (drawn on the ground). */
export function sectorPoints(
  cx: number,
  cy: number,
  radius: number,
  facing: number,
  arc: number,
  segments = 18,
): Pt[] {
  const pts: Pt[] = [worldToScreen(cx, cy)];
  for (let i = 0; i <= segments; i++) {
    const a = facing - arc / 2 + (arc * i) / segments;
    pts.push(worldToScreen(cx + Math.cos(a) * radius, cy + Math.sin(a) * radius));
  }
  return pts;
}

export interface ProjectileRender {
  id: string;
  ownerId: string;
  x: number;
  y: number;
  radius: number;
  skill?: string;
}

/** Projectiles drawn as something pointing along their flight (rotated each frame), not an orb. */
const POINTED: Record<string, { length: number; color: number; head: number; glow: number | null }> = {
  'ranger.arrow': { length: 16, color: 0xe8dcc0, head: 0xd0d6e0, glow: null },
  'ranger.pierce': { length: 24, color: 0xf4ffe8, head: 0xffffff, glow: 0x7dffa0 },
  'rogue.fan': { length: 9, color: 0xe8ecf2, head: 0xffffff, glow: null },
};

interface ProjectileView {
  container: Phaser.GameObjects.Container;
  /** Rotated to the flight direction (pointed projectiles only). */
  pointer: Phaser.GameObjects.Graphics | null;
  /** Recent screen positions of the orb, oldest first. */
  trail: Pt[];
  glow: number;
}

export class ProjectileLayer {
  private readonly views = new Map<string, ProjectileView>();
  private readonly trails: Phaser.GameObjects.Graphics;

  constructor(private readonly scene: Phaser.Scene) {
    this.trails = scene.add.graphics().setDepth(DEPTH_GROUND_OVERLAY + 3);
  }

  /**
   * Projectiles at their render positions (already interpolated / extrapolated by the session).
   * `frozen` (hit-stop): keep everything where it is this frame.
   */
  sync(projectiles: ProjectileRender[], playerId: string, frozen = false): void {
    if (frozen) return;
    this.trails.clear();
    const seen = new Set<string>();
    for (const pr of projectiles) {
      seen.add(pr.id);
      let v = this.views.get(pr.id);
      if (!v) {
        v = this.create(pr, pr.ownerId === playerId);
        this.views.set(pr.id, v);
      }
      const { x, y } = pr;
      const p = worldToScreen(x, y);
      v.container.setPosition(p.x, p.y);
      applyDepth(v.container, x, y);
      v.trail.push({ x: p.x, y: p.y - COMBAT_FX.projectileHeight });
      if (v.trail.length > FEEL.trail.points) v.trail.shift();
      if (v.pointer && v.trail.length >= 2) {
        const a = v.trail[v.trail.length - 2]!;
        const b = v.trail[v.trail.length - 1]!;
        if (Math.hypot(b.x - a.x, b.y - a.y) > 0.01) v.pointer.setRotation(Math.atan2(b.y - a.y, b.x - a.x));
      }
      this.drawTrail(v);
    }
    for (const [id, v] of this.views) {
      if (!seen.has(id)) {
        v.container.destroy();
        this.views.delete(id);
      }
    }
  }

  get count(): number {
    return this.views.size;
  }

  /** A tapering streak behind the orb: thin and faint at the tail, full width at the head. */
  private drawTrail(v: ProjectileView): void {
    const n = v.trail.length;
    for (let i = 1; i < n; i++) {
      const k = i / (n - 1);
      const a = v.trail[i - 1]!;
      const b = v.trail[i]!;
      this.trails.lineStyle(FEEL.trail.width * k, v.glow, 0.55 * k);
      this.trails.lineBetween(a.x, a.y, b.x, b.y);
    }
  }

  private create(pr: ProjectileRender, mine: boolean): ProjectileView {
    const pointed = pr.skill ? POINTED[pr.skill] : undefined;
    if (pointed) {
      const shadow = this.scene.add.ellipse(0, 0, pointed.length, 4, COLORS.shadow, 0.3);
      const g = this.scene.add.graphics();
      const L = pointed.length;
      if (pointed.glow !== null) {
        g.fillStyle(pointed.glow, 0.35);
        g.fillEllipse(0, 0, L * 1.6, 12);
      }
      g.lineStyle(pr.skill === 'ranger.pierce' ? 3 : 2, pointed.color, 1);
      g.lineBetween(-L / 2, 0, L / 2 - 3, 0);
      g.fillStyle(pointed.head, 1);
      g.fillTriangle(L / 2 + 2, 0, L / 2 - 4, -3, L / 2 - 4, 3);
      if (pr.skill !== 'rogue.fan') {
        g.lineStyle(2, mine ? 0x52c8ff : 0xb06bff, 1); // fletching in team colour
        g.lineBetween(-L / 2, -3, -L / 2 + 4, 0);
        g.lineBetween(-L / 2, 3, -L / 2 + 4, 0);
      }
      g.setY(-COMBAT_FX.projectileHeight);
      return {
        container: this.scene.add.container(0, 0, [shadow, g]),
        pointer: g,
        trail: [],
        glow: pointed.glow ?? (mine ? COLORS.missile.glow : COLORS.enemyMissile.glow),
      };
    }
    const colors = mine ? COLORS.missile : COLORS.enemyMissile;
    const px = Math.max(3, pr.radius * 32);
    const shadow = this.scene.add.ellipse(0, 0, px * 2, px, COLORS.shadow, 0.3);
    const orb = this.scene.add.graphics();
    const h = -COMBAT_FX.projectileHeight;
    orb.fillStyle(colors.glow, 0.35);
    orb.fillCircle(0, h, px * 1.8);
    orb.fillStyle(colors.glow, 1);
    orb.fillCircle(0, h, px);
    orb.fillStyle(colors.core, 1);
    orb.fillCircle(0, h, px * 0.5);
    return {
      container: this.scene.add.container(0, 0, [shadow, orb]),
      pointer: null,
      trail: [],
      glow: colors.glow,
    };
  }
}

interface Telegraph {
  fighterId: string;
  angle: number;
  startedAt: number;
  endsAt: number;
  skill: SkillDef;
}
interface Flash {
  x: number;
  y: number;
  angle: number;
  until: number;
  seconds: number;
  skill: SkillDef;
}
/** A delayed area attack's marker on the ground until it goes off. */
interface ZoneMark {
  zoneId: string;
  x: number;
  y: number;
  radius: number;
  startedAt: number;
  at: number;
  ult: boolean;
}
/** Blink / shadow step: a streak from where they were to where they are. */
interface BlinkMark {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  startedAt: number;
}

/** The pre-classes slash, for events from servers that don't name a skill. */
const CLASSIC_SLASH = skillById('classic.slash')!;
const FLASH_SECONDS = { melee: COMBAT_FX.slashFlashSeconds, area: 0.32, ult: 0.5, tick: 0.12 } as const;
const BLINK_SECONDS = 0.3;
/** Ultimates get bigger, longer effects. */
export const ULT_IDS: ReadonlySet<string> = new Set([
  'knight.quake',
  'ranger.frenzy',
  'mage.meteor',
  'rogue.bladeStorm',
]);
interface Impact {
  x: number;
  y: number;
  startedAt: number;
}
/** A spray of short streaks flying out from a point (hit sparks, death bursts). */
interface Burst {
  /** Screen position, px. */
  sx: number;
  sy: number;
  startedAt: number;
  seconds: number;
  count: number;
  speed: number;
  /** Rotates the spray so consecutive bursts don't look identical. */
  spin: number;
  color: number;
  ring: boolean;
}
interface Ghost {
  x: number;
  y: number;
  bornAt: number;
}
interface DashTrail {
  fighterId: string;
  until: number;
  lastGhostAt: number;
}

export class CombatEffects {
  private telegraphs: Telegraph[] = [];
  private flashes: Flash[] = [];
  private impacts: Impact[] = [];
  private bursts: Burst[] = [];
  private ghosts: Ghost[] = [];
  private dashes: DashTrail[] = [];
  private burstSerial = 0;
  private ghostsMade = 0;
  private zones: ZoneMark[] = [];
  private blinks: BlinkMark[] = [];

  constructor(
    private readonly scene: Phaser.Scene,
    /** Ground-level layer, cleared and redrawn every frame by the scene. */
    private readonly ground: Phaser.GameObjects.Graphics,
    /** Above-everything layer for impacts. */
    private readonly air: Phaser.GameObjects.Graphics,
  ) {}

  /** Turns the latest simulation events into visual effects. `time` is the simulation time now. */
  handle(events: CombatEvent[], fighters: Fighter[], time: number, playerId: string): void {
    for (const e of events) {
      switch (e.type) {
        case 'cast': {
          const skill = e.skill ? skillById(e.skill) : CLASSIC_SLASH;
          if (!skill) break;
          // Only skills with a wind-up get a telegraph; instant ones show when they go off.
          if (e.endsAt > time - 1e-6 && skill.windup > 0)
            this.telegraphs.push({
              fighterId: e.fighterId,
              angle: e.angle,
              startedAt: Math.min(time, e.endsAt),
              endsAt: e.endsAt,
              skill,
            });
          if (skill.kind === 'rapidFire') {
            const f = fighters.find((x) => x.id === e.fighterId);
            if (f) {
              const s = worldToScreen(f.x, f.y);
              this.burst(s.x, s.y - 24, time, FEEL.deathBurst, 0x7dffa0, true);
            }
          }
          break;
        }
        case 'slash': {
          const skill = e.skill ? skillById(e.skill) : CLASSIC_SLASH;
          if (!skill) break;
          if (skill.kind !== 'bladeStorm')
            this.telegraphs = this.telegraphs.filter((t) => t.fighterId !== e.fighterId);
          const f = fighters.find((x) => x.id === e.fighterId);
          const x = e.x ?? f?.x;
          const y = e.y ?? f?.y;
          if (x === undefined || y === undefined) break;
          const seconds =
            skill.kind === 'bladeStorm'
              ? FLASH_SECONDS.tick
              : ULT_IDS.has(skill.id)
                ? FLASH_SECONDS.ult
                : skill.kind === 'sector'
                  ? FLASH_SECONDS.melee
                  : FLASH_SECONDS.area;
          this.flashes.push({ x, y, angle: e.angle, until: time + seconds, seconds, skill });
          if (skill.kind === 'zone') {
            this.zones = this.zones.filter((z) => Math.hypot(z.x - x, z.y - y) > 1e-6);
            const s = worldToScreen(x, y);
            const big = ULT_IDS.has(skill.id);
            this.burst(
              s.x,
              s.y - 6,
              time,
              big ? { count: 22, speed: 220, seconds: 0.55 } : FEEL.deathBurst,
              big ? 0xffa040 : 0xe8e0c0,
              true,
            );
          }
          break;
        }
        case 'zone':
          this.zones.push({
            zoneId: e.zoneId,
            x: e.x,
            y: e.y,
            radius: e.radius,
            startedAt: time,
            at: e.at,
            ult: ULT_IDS.has(e.skill),
          });
          break;
        case 'blink': {
          this.blinks.push({ fromX: e.fromX, fromY: e.fromY, toX: e.toX, toY: e.toY, startedAt: time });
          const a = worldToScreen(e.fromX, e.fromY);
          const b = worldToScreen(e.toX, e.toY);
          const color = e.skill === 'rogue.shadowStep' ? 0xd06bff : 0x8fd8ff;
          this.burst(a.x, a.y - 20, time, FEEL.sparks, color, false);
          this.burst(b.x, b.y - 20, time, FEEL.sparks, color, true);
          break;
        }
        case 'projectileEnd':
          if (e.reason !== 'expired') this.impacts.push({ x: e.x, y: e.y, startedAt: time });
          break;
        case 'hit': {
          this.damageNumber(e.x, e.y, e.damage, e.targetId === playerId);
          const s = worldToScreen(e.x, e.y);
          this.burst(s.x, s.y - COMBAT_FX.projectileHeight, time, FEEL.sparks, COLORS.slash, false);
          break;
        }
        case 'death': {
          this.telegraphs = this.telegraphs.filter((t) => t.fighterId !== e.targetId);
          const f = fighters.find((x) => x.id === e.targetId);
          if (f) {
            const s = worldToScreen(f.x, f.y);
            this.burst(s.x, s.y - COMBAT_FX.projectileHeight, time, FEEL.deathBurst, COLORS.telegraph, true);
          }
          break;
        }
        case 'dash': {
          const d = e.skill ? dashById(e.skill) : undefined;
          this.dashes.push({
            fighterId: e.fighterId,
            until: time + (d?.duration ?? DASH.duration) + 0.04,
            lastGhostAt: -1,
          });
          break;
        }
        default:
          break;
      }
    }
  }

  /** Redraws the ground telegraphs/flashes and air impacts. `posOf` gives a fighter's render position. */
  draw(worldTime: number, posOf: (id: string) => { x: number; y: number } | undefined): void {
    const g = this.ground;
    this.telegraphs = this.telegraphs.filter((t) => worldTime < t.endsAt + 0.05);
    for (const t of this.telegraphs) {
      const p = posOf(t.fighterId);
      if (!p) continue;
      const k = Math.min(1, (worldTime - t.startedAt) / Math.max(1e-6, t.endsAt - t.startedAt));
      const pts = shapePoints(t.skill, p.x, p.y, t.angle, 0);
      if (pts) {
        fillPolygon(g, pts, COLORS.telegraph, 0.12 + 0.28 * k);
        strokePolygon(g, pts, COLORS.telegraph, 1.5, 0.9);
      } else {
        // Projectile wind-up (piercing shot): a charging aim line.
        const from = worldToScreen(p.x, p.y);
        const to = worldToScreen(p.x + Math.cos(t.angle) * 6, p.y + Math.sin(t.angle) * 6);
        g.lineStyle(2 + 3 * k, COLORS.telegraph, 0.3 + 0.6 * k);
        g.lineBetween(from.x, from.y, to.x, to.y);
      }
    }

    // Arrow rain / meteor markers: a ring that fills in until it lands.
    this.zones = this.zones.filter((z) => worldTime < z.at + 0.05);
    for (const z of this.zones) {
      const k = Math.min(1, (worldTime - z.startedAt) / Math.max(1e-6, z.at - z.startedAt));
      const ring = circlePoints(z.x, z.y, z.radius);
      const color = z.ult ? 0xff6a2a : COLORS.telegraph;
      fillPolygon(g, ring, color, 0.1 + 0.25 * k);
      strokePolygon(g, ring, color, 2, 0.95);
      strokePolygon(g, circlePoints(z.x, z.y, Math.max(0.05, z.radius * k)), 0xffffff, 1.5, 0.7);
      if (z.ult) {
        // The meteor itself, falling.
        const c = worldToScreen(z.x, z.y);
        const h = 220 * (1 - k);
        this.air.fillStyle(0xffb050, 0.95);
        this.air.fillCircle(c.x + h * 0.4, c.y - h, 9 + 5 * k);
        this.air.fillStyle(0xfff0c0, 0.9);
        this.air.fillCircle(c.x + h * 0.4, c.y - h, 4 + 2 * k);
      }
    }

    this.flashes = this.flashes.filter((f) => worldTime < f.until);
    for (const f of this.flashes) {
      const k = (f.until - worldTime) / f.seconds;
      const grow = f.skill.kind === 'zone' || f.skill.kind === 'circle' ? 1 - k : 0;
      const pts = shapePoints(f.skill, f.x, f.y, f.angle, 0.2 + grow * 0.3);
      if (!pts) continue;
      const color =
        f.skill.id === 'mage.frostRing' ? 0xbff0ff : f.skill.id === 'mage.meteor' ? 0xffa040 : COLORS.slash;
      fillPolygon(g, pts, color, 0.6 * k);
      strokePolygon(g, f.skill.kind === 'sector' ? pts.slice(1) : pts, 0xffffff, 2, 0.8 * k);
      if (f.skill.kind === 'sector') {
        // Bright leading edge sweeping across the arc as the flash fades.
        const reach = f.skill.range + 0.3;
        const sweep = f.angle - f.skill.arc / 2 + f.skill.arc * (1 - k);
        const from = worldToScreen(f.x + Math.cos(sweep) * 0.3, f.y + Math.sin(sweep) * 0.3);
        const to = worldToScreen(f.x + Math.cos(sweep) * reach, f.y + Math.sin(sweep) * reach);
        g.lineStyle(FEEL.slashEdgeWidth, 0xffffff, k);
        g.lineBetween(from.x, from.y, to.x, to.y);
      }
    }

    // Blinks: a fading streak between the two spots.
    this.blinks = this.blinks.filter((b) => worldTime - b.startedAt < BLINK_SECONDS);
    for (const b of this.blinks) {
      const k = 1 - (worldTime - b.startedAt) / BLINK_SECONDS;
      const a = worldToScreen(b.fromX, b.fromY);
      const c = worldToScreen(b.toX, b.toY);
      g.lineStyle(10 * k, 0x8fd8ff, 0.35 * k);
      g.lineBetween(a.x, a.y - 20, c.x, c.y - 20);
      g.lineStyle(2, 0xffffff, 0.8 * k);
      g.lineBetween(a.x, a.y - 20, c.x, c.y - 20);
    }

    // Dash afterimages: drop a ghost of the dasher every few ms, each fading out on the ground.
    this.dashes = this.dashes.filter((d) => worldTime < d.until);
    for (const d of this.dashes) {
      const p = posOf(d.fighterId);
      if (!p || worldTime - d.lastGhostAt < FEEL.afterimage.everySeconds) continue;
      d.lastGhostAt = worldTime;
      this.ghosts.push({ x: p.x, y: p.y, bornAt: worldTime });
      this.ghostsMade += 1;
    }
    this.ghosts = this.ghosts.filter((gh) => worldTime - gh.bornAt < FEEL.afterimage.fadeSeconds);
    for (const gh of this.ghosts) {
      const k = 1 - (worldTime - gh.bornAt) / FEEL.afterimage.fadeSeconds;
      const s = worldToScreen(gh.x, gh.y);
      g.fillStyle(FEEL.afterimage.color, FEEL.afterimage.alpha * k);
      g.fillEllipse(s.x, s.y, 22, 10);
      g.fillRoundedRect(s.x - 8, s.y - 40, 16, 38, 7);
      g.fillCircle(s.x, s.y - 44, 7);
    }

    const a = this.air;
    this.impacts = this.impacts.filter((i) => worldTime - i.startedAt < COMBAT_FX.impactSeconds);
    for (const i of this.impacts) {
      const k = (worldTime - i.startedAt) / COMBAT_FX.impactSeconds;
      const s = worldToScreen(i.x, i.y);
      a.lineStyle(2, COLORS.slash, 1 - k);
      a.strokeCircle(s.x, s.y - COMBAT_FX.projectileHeight, 4 + 10 * k);
    }

    this.bursts = this.bursts.filter((b) => worldTime - b.startedAt < b.seconds);
    for (const b of this.bursts) {
      const k = (worldTime - b.startedAt) / b.seconds;
      const ease = 1 - (1 - k) * (1 - k);
      const r = b.speed * b.seconds * ease;
      for (let i = 0; i < b.count; i++) {
        const ang = b.spin + (i / b.count) * Math.PI * 2;
        const cx = Math.cos(ang);
        const cy = Math.sin(ang) * 0.6; // flattened like the iso ground
        a.lineStyle(2, b.color, 1 - k);
        a.lineBetween(
          b.sx + cx * r,
          b.sy + cy * r,
          b.sx + cx * (r + FEEL.sparks.length * (1 - k)),
          b.sy + cy * (r + FEEL.sparks.length * (1 - k)),
        );
      }
      if (b.ring) {
        a.lineStyle(3, 0xffffff, 0.8 * (1 - k));
        a.strokeEllipse(
          b.sx,
          b.sy + COMBAT_FX.projectileHeight,
          FEEL.deathBurst.ringRadius * 2 * ease,
          FEEL.deathBurst.ringRadius * ease,
        );
      }
    }
  }

  /** Effects alive now (tests). */
  get active(): { bursts: number; ghosts: number; ghostsMade: number } {
    return { bursts: this.bursts.length, ghosts: this.ghosts.length, ghostsMade: this.ghostsMade };
  }

  private burst(
    sx: number,
    sy: number,
    time: number,
    spec: { count: number; speed: number; seconds: number },
    color: number,
    ring: boolean,
  ): void {
    this.burstSerial += 1;
    this.bursts.push({
      sx,
      sy,
      startedAt: time,
      seconds: spec.seconds,
      count: spec.count,
      speed: spec.speed,
      spin: this.burstSerial * 2.39996, // golden angle
      color,
      ring,
    });
  }

  private damageNumber(x: number, y: number, damage: number, onPlayer: boolean): void {
    const s = worldToScreen(x, y);
    const text = this.scene.add
      .text(s.x, s.y - 44, `${Math.round(damage)}`, {
        fontFamily: 'monospace',
        fontSize: '14px',
        fontStyle: 'bold',
        color: onPlayer ? COLORS.damageTextOnPlayer : COLORS.damageText,
        stroke: '#000000',
        strokeThickness: 3,
      })
      .setOrigin(0.5)
      .setDepth(DEPTH_OVERLAY);
    this.scene.tweens.add({
      targets: text,
      y: text.y - COMBAT_FX.damageTextRise,
      alpha: 0,
      duration: COMBAT_FX.damageTextSeconds * 1000,
      ease: 'Cubic.easeOut',
      onComplete: () => text.destroy(),
    });
  }
}
