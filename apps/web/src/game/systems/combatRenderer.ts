// Projectiles and combat feedback, all read from the combat world and its events:
// slash wind-up telegraphs, slash flashes, projectile impacts and trails, hit sparks, death bursts, dash
// afterimages and floating damage numbers.

import Phaser from 'phaser';
import {
  DASH,
  DEPTH_GROUND_OVERLAY,
  DEPTH_OVERLAY,
  SLASH_SKILL,
  worldToScreen,
  type CombatEvent,
  type Fighter,
} from '@arena/shared';
import { COLORS, COMBAT_FX, FEEL } from '../config/gameConfig';
import { fillPolygon, strokePolygon, type Pt } from '../isometric/isoShapes';
import { applyDepth } from './depthSort';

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
}

interface ProjectileView {
  container: Phaser.GameObjects.Container;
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
    return { container: this.scene.add.container(0, 0, [shadow, orb]), trail: [], glow: colors.glow };
  }
}

interface Telegraph {
  fighterId: string;
  angle: number;
  startedAt: number;
  endsAt: number;
}
interface Flash {
  x: number;
  y: number;
  angle: number;
  until: number;
}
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
        case 'cast':
          this.telegraphs.push({
            fighterId: e.fighterId,
            angle: e.angle,
            startedAt: Math.min(time, e.endsAt),
            endsAt: e.endsAt,
          });
          break;
        case 'slash': {
          this.telegraphs = this.telegraphs.filter((t) => t.fighterId !== e.fighterId);
          const f = fighters.find((x) => x.id === e.fighterId);
          if (f)
            this.flashes.push({
              x: f.x,
              y: f.y,
              angle: e.angle,
              until: time + COMBAT_FX.slashFlashSeconds,
            });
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
        case 'dash':
          this.dashes.push({ fighterId: e.fighterId, until: time + DASH.duration + 0.04, lastGhostAt: -1 });
          break;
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
      const pts = sectorPoints(p.x, p.y, SLASH_SKILL.range, t.angle, SLASH_SKILL.arc);
      fillPolygon(g, pts, COLORS.telegraph, 0.12 + 0.28 * k);
      strokePolygon(g, pts, COLORS.telegraph, 1.5, 0.9);
    }
    this.flashes = this.flashes.filter((f) => worldTime < f.until);
    for (const f of this.flashes) {
      const k = (f.until - worldTime) / COMBAT_FX.slashFlashSeconds;
      fillPolygon(
        g,
        sectorPoints(f.x, f.y, SLASH_SKILL.range + 0.2, f.angle, SLASH_SKILL.arc),
        COLORS.slash,
        0.6 * k,
      );
      // Bright leading edge sweeping across the arc as the flash fades.
      const sweep = f.angle - SLASH_SKILL.arc / 2 + SLASH_SKILL.arc * (1 - k);
      const from = worldToScreen(f.x + Math.cos(sweep) * 0.3, f.y + Math.sin(sweep) * 0.3);
      const to = worldToScreen(
        f.x + Math.cos(sweep) * (SLASH_SKILL.range + 0.3),
        f.y + Math.sin(sweep) * (SLASH_SKILL.range + 0.3),
      );
      g.lineStyle(FEEL.slashEdgeWidth, 0xffffff, k);
      g.lineBetween(from.x, from.y, to.x, to.y);
      strokePolygon(
        g,
        sectorPoints(f.x, f.y, SLASH_SKILL.range + 0.2, f.angle, SLASH_SKILL.arc).slice(1),
        0xffffff,
        2,
        0.8 * k,
      );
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
