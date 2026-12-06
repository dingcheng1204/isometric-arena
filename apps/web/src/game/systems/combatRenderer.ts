// Projectiles and combat feedback, all read from the combat world and its events:
// slash wind-up telegraphs, slash flashes, projectile impacts and floating damage numbers.

import Phaser from 'phaser';
import { DEPTH_OVERLAY, SLASH_SKILL, worldToScreen, type CombatEvent, type Fighter } from '@arena/shared';
import { COLORS, COMBAT_FX } from '../config/gameConfig';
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
}

export class ProjectileLayer {
  private readonly views = new Map<string, ProjectileView>();

  constructor(private readonly scene: Phaser.Scene) {}

  /** Projectiles at their render positions (already interpolated / extrapolated by the session). */
  sync(projectiles: ProjectileRender[], playerId: string): void {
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
    return { container: this.scene.add.container(0, 0, [shadow, orb]) };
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

export class CombatEffects {
  private telegraphs: Telegraph[] = [];
  private flashes: Flash[] = [];
  private impacts: Impact[] = [];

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
        case 'hit':
          this.damageNumber(e.x, e.y, e.damage, e.targetId === playerId);
          break;
        case 'death':
          this.telegraphs = this.telegraphs.filter((t) => t.fighterId !== e.targetId);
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
    }

    const a = this.air;
    this.impacts = this.impacts.filter((i) => worldTime - i.startedAt < COMBAT_FX.impactSeconds);
    for (const i of this.impacts) {
      const k = (worldTime - i.startedAt) / COMBAT_FX.impactSeconds;
      const s = worldToScreen(i.x, i.y);
      a.lineStyle(2, COLORS.slash, 1 - k);
      a.strokeCircle(s.x, s.y - COMBAT_FX.projectileHeight, 4 + 10 * k);
    }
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
