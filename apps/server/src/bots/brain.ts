// A bot player's decisions: given what it can see, the next PlayerInput — the same input a browser sends.
// Deterministic for a given seed (own PRNG, no Math.random), so whole bot matches replay exactly in tests.
// Used by the full-match test (room level), by socket bots (bots/client.ts) and by the load-test CLI.

import { kitOf, NO_INPUT, ULT, type Fighter, type PlayerInput, type SkillDef } from '@arena/shared';

export interface BotView {
  /** The bot's own fighter, or undefined before it appears. */
  me: Fighter | undefined;
  fighters: readonly Fighter[];
  /** Server world time, seconds. */
  time: number;
}

/** Small fast seeded PRNG (mulberry32): same seed, same bot. */
export function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Movement keys for a world direction. Keys are screen-relative (W = screen up); on screen a world step
 * (dx, dy) goes right by dx − dy and down by (dx + dy) / 2. Picks the closest of the 8 key directions.
 */
export function keysToward(dx: number, dy: number): Pick<PlayerInput, 'up' | 'down' | 'left' | 'right'> {
  const sx = dx - dy;
  const sy = (dx + dy) / 2;
  const len = Math.hypot(sx, sy);
  if (len < 1e-9) return { up: false, down: false, left: false, right: false };
  const k = Math.sin(Math.PI / 8); // within 22.5° of an axis → that axis only
  return { right: sx > k * len, left: sx < -k * len, down: sy > k * len, up: sy < -k * len };
}

/** How far a skill reaches, tiles (what the bot waits for before using it). */
export function skillReach(s: SkillDef | null): number {
  if (!s) return 0;
  switch (s.kind) {
    case 'projectile':
      return s.speed * s.lifetime * 0.9;
    case 'sector':
      return s.range;
    case 'circle':
    case 'bladeStorm':
      return s.radius;
    case 'line':
      return s.length;
    case 'zone':
    case 'blink':
    case 'shadowStep':
      return s.maxRange;
    case 'rush':
      return s.speed * s.duration;
    case 'rapidFire':
      return 8;
  }
}

const BOT = {
  /** Preferred fighting distance for ranged classes (tiles): close in when farther, back off when nearer. */
  far: 5.5,
  near: 3,
  /** Melee classes (sword, dagger) stay this close instead. */
  meleeFar: 1,
  meleeNear: 0.4,
  /** Chance per step to dash when far from the target. */
  dashChance: 0.004,
  /** Aim error, radians (± half of it). */
  aimJitter: 0.12,
  /** Barely moved for this long while trying to → stuck: walk somewhere random for unstickSeconds. */
  stuckSeconds: 0.5,
  unstickSeconds: 0.9,
} as const;

export class BotBrain {
  private readonly random: () => number;
  private strafe = 1;
  private nextStrafeFlip = 0;
  private unstickUntil = -1;
  private unstickAngle = 0;
  private lastCheck = { x: 0, y: 0, at: -1 };

  constructor(seed: number) {
    this.random = prng(seed);
  }

  next(view: BotView, seq: number): PlayerInput {
    const me = view.me;
    if (!me || !me.alive || me.away) return { ...NO_INPUT, seq };
    const t = view.time;

    const target = this.pickTarget(me, view.fighters);
    let moveX: number;
    let moveY: number;
    let aim = me.facing;
    let attack = false;
    let skill = false;
    let dash = false;
    let ability = false;
    let ult = false;
    let aimDist = 0;
    const kit = kitOf(me);
    const melee = kit.basic.kind === 'sector';
    const far = melee ? BOT.meleeFar : BOT.far;
    const near = melee ? BOT.meleeNear : BOT.near;

    if (target) {
      const dx = target.x - me.x;
      const dy = target.y - me.y;
      const dist = Math.hypot(dx, dy);
      aim = Math.atan2(dy, dx) + (this.random() - 0.5) * BOT.aimJitter;
      if (t >= this.nextStrafeFlip) {
        this.strafe = this.random() < 0.5 ? -1 : 1;
        this.nextStrafeFlip = t + 1 + this.random() * 1.5;
      }
      const ux = dx / (dist || 1);
      const uy = dy / (dist || 1);
      const along = dist > far ? 1 : dist < near ? -1 : 0;
      moveX = ux * along - uy * this.strafe * (melee ? 0.3 : 0.8);
      moveY = uy * along + ux * this.strafe * (melee ? 0.3 : 0.8);
      aimDist = dist;
      attack = dist < skillReach(kit.basic) + target.radius;
      skill = dist < skillReach(kit.q) + target.radius;
      ability = dist < skillReach(kit.e) + target.radius;
      ult = (me.ult ?? 0) >= ULT.max && dist < skillReach(kit.r) + target.radius;
      dash = dist > far + 2 && this.random() < BOT.dashChance;
    } else {
      // Nobody to fight: wander towards the middle.
      moveX = 15 - me.x;
      moveY = 15 - me.y;
    }

    // Stuck on a wall? Walk off in a random direction for a moment.
    if (this.lastCheck.at < 0 || t - this.lastCheck.at >= BOT.stuckSeconds) {
      const moved = Math.hypot(me.x - this.lastCheck.x, me.y - this.lastCheck.y);
      const trying = Math.hypot(moveX, moveY) > 0.1;
      if (this.lastCheck.at >= 0 && trying && moved < 0.3) {
        this.unstickUntil = t + BOT.unstickSeconds;
        this.unstickAngle = this.random() * Math.PI * 2;
      }
      this.lastCheck = { x: me.x, y: me.y, at: t };
    }
    if (t < this.unstickUntil) {
      moveX = Math.cos(this.unstickAngle);
      moveY = Math.sin(this.unstickAngle);
    }

    return { seq, ...keysToward(moveX, moveY), aimAngle: aim, aimDist, attack, skill, dash, ability, ult };
  }

  /** Nearest living, present enemy player; training dummies only if no players are around. */
  private pickTarget(me: Fighter, fighters: readonly Fighter[]): Fighter | undefined {
    let best: Fighter | undefined;
    let bestScore = Infinity;
    for (const f of fighters) {
      if (f.id === me.id || !f.alive || f.away || f.kind === 'turret') continue;
      const d = Math.hypot(f.x - me.x, f.y - me.y) + (f.kind === 'player' ? 0 : 1000);
      if (d < bestScore) {
        bestScore = d;
        best = f;
      }
    }
    return best;
  }
}
