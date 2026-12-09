// Classes and their skills (Phase 6b), as data: the rules in world.ts read these, the client draws
// telegraphs and effects from the same numbers. Distances in tiles, times in seconds, angles in radians.
//
// Each class has a basic attack (LMB), Q, E, an ultimate R (charged by dealing damage) and its own dash
// (Space). `classic` is the original Phase 2–6a kit (missile, slash, dash). Nobody can pick it; it keeps
// recordings made before classes existed replaying exactly, and is the default in unit tests.

import { BASIC_ATTACK, DASH, SLASH_SKILL } from './combatConfig';

export type ClassId = 'knight' | 'ranger' | 'mage' | 'rogue';
export type FighterClass = ClassId | 'classic';

/** Selectable classes, in picker order. */
export const CLASS_IDS: readonly ClassId[] = ['knight', 'ranger', 'mage', 'rogue'];
/** A player who joins without choosing. */
export const DEFAULT_CLASS: ClassId = 'ranger';

export function isClassId(v: unknown): v is ClassId {
  return typeof v === 'string' && (CLASS_IDS as readonly string[]).includes(v);
}

export type SkillSlot = 'basic' | 'q' | 'e' | 'r';

interface SkillBase {
  /** Stable id, e.g. "knight.whirl": events carry it, the client keys visuals and sounds on it. */
  id: string;
  /** Telegraphed wind-up before it goes off (0 = instant). The caster moves slower meanwhile. */
  windup: number;
  /** Seconds before the slot can be used again (basic: time between attacks; ultimate: unused). */
  cooldown: number;
}

export interface ProjectileSkill extends SkillBase {
  kind: 'projectile';
  damage: number;
  speed: number;
  radius: number;
  lifetime: number;
  /** Shove speed on hit, tiles/s. */
  knock: number;
  /** Projectiles per use, fanned evenly across `spread` (total angle). */
  count: number;
  spread: number;
  /** Flies through fighters, hitting each once, instead of stopping at the first. */
  pierce: boolean;
}

/** A wedge in front of the caster (melee swings). */
export interface SectorSkill extends SkillBase {
  kind: 'sector';
  damage: number;
  range: number;
  arc: number;
  knock: number;
}

/** Everything around the caster. */
export interface CircleSkill extends SkillBase {
  kind: 'circle';
  damage: number;
  radius: number;
  knock: number;
  /** Targets hit move at SLOW.factor speed for this long (0 = no slow). */
  slowSeconds: number;
}

/** A long strip from the caster along the aim. */
export interface LineSkill extends SkillBase {
  kind: 'line';
  damage: number;
  length: number;
  width: number;
  knock: number;
}

/** A circle at the aimed point that goes off after `delay` (shown on the ground meanwhile). */
export interface ZoneSkill extends SkillBase {
  kind: 'zone';
  damage: number;
  radius: number;
  delay: number;
  /** The aimed point is pulled in to this distance from the caster. */
  maxRange: number;
  knock: number;
}

/** Instant teleport toward the aimed point; walls stop it. */
export interface BlinkSkill extends SkillBase {
  kind: 'blink';
  maxRange: number;
}

/**
 * Teleport behind the enemy nearest the aimed point (within `searchRadius` of it, and the point within
 * `maxRange`); otherwise a short blink. Empowers the next basic attack.
 */
export interface ShadowStepSkill extends SkillBase {
  kind: 'shadowStep';
  maxRange: number;
  searchRadius: number;
  fallbackRange: number;
  empowerSeconds: number;
  empowerFactor: number;
}

/** A charge along the aim that damages and shoves everyone it runs through (once each). */
export interface RushSkill extends SkillBase {
  kind: 'rush';
  speed: number;
  duration: number;
  damage: number;
  knock: number;
  /** Extra reach beyond the two bodies touching. */
  hitRadius: number;
}

/** Basic attacks fire faster and fan out several projectiles for a while. */
export interface RapidFireSkill extends SkillBase {
  kind: 'rapidFire';
  seconds: number;
  intervalFactor: number;
  count: number;
  spread: number;
}

/** Damages everyone around the caster every `tick` for a while; the caster keeps moving. */
export interface BladeStormSkill extends SkillBase {
  kind: 'bladeStorm';
  seconds: number;
  tick: number;
  radius: number;
  damage: number;
}

export type SkillDef =
  | ProjectileSkill
  | SectorSkill
  | CircleSkill
  | LineSkill
  | ZoneSkill
  | BlinkSkill
  | ShadowStepSkill
  | RushSkill
  | RapidFireSkill
  | BladeStormSkill;

export interface DashDef {
  id: string;
  speed: number;
  duration: number;
  cooldown: number;
  /** Projectiles pass through for this long from the start. */
  iframes: number;
  /** `move`: the held direction (else the aim). `none`: straight up and down, the fighter stays put. */
  dir: 'move' | 'none';
  /** Shoulder charge: damages and shoves fighters run into. */
  hit: { damage: number; knock: number; hitRadius: number } | null;
  /** Hidden from enemies for this long after the dash (attacking or using a skill ends it). */
  stealthSeconds: number;
}

export interface ClassKit {
  maxHp: number;
  /** Walking speed multiplier. */
  speedFactor: number;
  basic: SkillDef;
  q: SkillDef | null;
  e: SkillDef | null;
  r: SkillDef | null;
  dash: DashDef;
}

const DEG = Math.PI / 180;

export const KITS: Record<FighterClass, ClassKit> = {
  classic: {
    maxHp: 100,
    speedFactor: 1,
    basic: {
      id: 'classic.missile',
      kind: 'projectile',
      windup: 0,
      cooldown: BASIC_ATTACK.interval,
      damage: BASIC_ATTACK.damage,
      speed: BASIC_ATTACK.projectileSpeed,
      radius: BASIC_ATTACK.projectileRadius,
      lifetime: BASIC_ATTACK.projectileLifetime,
      knock: 3.5,
      count: 1,
      spread: 0,
      pierce: false,
    },
    q: {
      id: 'classic.slash',
      kind: 'sector',
      windup: SLASH_SKILL.windup,
      cooldown: SLASH_SKILL.cooldown,
      damage: SLASH_SKILL.damage,
      range: SLASH_SKILL.range,
      arc: SLASH_SKILL.arc,
      knock: 9,
    },
    e: null,
    r: null,
    dash: {
      id: 'classic.dash',
      speed: DASH.speed,
      duration: DASH.duration,
      cooldown: DASH.cooldown,
      iframes: DASH.iframes,
      dir: 'move',
      hit: null,
      stealthSeconds: 0,
    },
  },

  // 騎士 — tough melee bruiser: wide sword swings, spin, shield charge, a ground-splitting ultimate.
  knight: {
    maxHp: 130,
    speedFactor: 0.95,
    basic: {
      id: 'knight.sword',
      kind: 'sector',
      windup: 0,
      cooldown: 0.42,
      damage: 14,
      range: 1.45,
      arc: 110 * DEG,
      knock: 4,
    },
    // 旋風斬
    q: {
      id: 'knight.whirl',
      kind: 'circle',
      windup: 0.15,
      cooldown: 4,
      damage: 22,
      radius: 1.8,
      knock: 7,
      slowSeconds: 0,
    },
    // 盾衝
    e: {
      id: 'knight.shieldBash',
      kind: 'rush',
      windup: 0,
      cooldown: 6,
      speed: 20,
      duration: 0.25,
      damage: 16,
      knock: 9,
      hitRadius: 0.45,
    },
    // 裂地斬
    r: {
      id: 'knight.quake',
      kind: 'line',
      windup: 0.45,
      cooldown: 0,
      damage: 45,
      length: 6,
      width: 1.3,
      knock: 10,
    },
    // 肩撞衝鋒
    dash: {
      id: 'knight.charge',
      speed: 22,
      duration: 0.18,
      cooldown: 1.4,
      iframes: 0.1,
      dir: 'move',
      hit: { damage: 6, knock: 6, hitRadius: 0.3 },
      stealthSeconds: 0,
    },
  },

  // 遊俠 — fast archer: quick arrows, a piercing shot, arrow rain, a rapid-fire ultimate, a vertical jump.
  ranger: {
    maxHp: 90,
    speedFactor: 1.05,
    basic: {
      id: 'ranger.arrow',
      kind: 'projectile',
      windup: 0,
      cooldown: 0.3,
      damage: 9,
      speed: 22,
      radius: 0.12,
      lifetime: 0.5,
      knock: 3,
      count: 1,
      spread: 0,
      pierce: false,
    },
    // 貫穿射擊
    q: {
      id: 'ranger.pierce',
      kind: 'projectile',
      windup: 0.25,
      cooldown: 4,
      damage: 24,
      speed: 30,
      radius: 0.18,
      lifetime: 0.45,
      knock: 6,
      count: 1,
      spread: 0,
      pierce: true,
    },
    // 箭雨
    e: {
      id: 'ranger.rain',
      kind: 'zone',
      windup: 0,
      cooldown: 7,
      damage: 26,
      radius: 1.7,
      delay: 0.6,
      maxRange: 8,
      knock: 0,
    },
    // 狂嵐連射
    r: {
      id: 'ranger.frenzy',
      kind: 'rapidFire',
      windup: 0,
      cooldown: 0,
      seconds: 3,
      intervalFactor: 0.4,
      count: 3,
      spread: 20 * DEG,
    },
    // 垂直跳躍: in the air, projectiles pass through; time it against an incoming shot
    dash: {
      id: 'ranger.jump',
      speed: 0,
      duration: 0.5,
      cooldown: 1.2,
      iframes: 0.4,
      dir: 'none',
      hit: null,
      stealthSeconds: 0,
    },
  },

  // 法師 — fragile caster: missiles, blink, a slowing frost ring, a huge meteor.
  mage: {
    maxHp: 85,
    speedFactor: 0.95,
    basic: {
      id: 'mage.missile',
      kind: 'projectile',
      windup: 0,
      cooldown: 0.33,
      damage: 11,
      speed: 16,
      radius: 0.16,
      lifetime: 0.62,
      knock: 3.5,
      count: 1,
      spread: 0,
      pierce: false,
    },
    // 閃現
    q: { id: 'mage.blink', kind: 'blink', windup: 0, cooldown: 5, maxRange: 4.5 },
    // 冰環
    e: {
      id: 'mage.frostRing',
      kind: 'circle',
      windup: 0.2,
      cooldown: 7,
      damage: 16,
      radius: 2.3,
      knock: 0,
      slowSeconds: 1.6,
    },
    // 奧術隕星
    r: {
      id: 'mage.meteor',
      kind: 'zone',
      windup: 0,
      cooldown: 0,
      damage: 55,
      radius: 2.3,
      delay: 1,
      maxRange: 9,
      knock: 8,
    },
    // 瞬間滑行
    dash: {
      id: 'mage.glide',
      speed: 36,
      duration: 0.1,
      cooldown: 1.2,
      iframes: 0.12,
      dir: 'move',
      hit: null,
      stealthSeconds: 0,
    },
  },

  // 盜賊 — quick assassin: fast daggers, shadow step behind a target, a knife fan, a blade storm, stealth.
  rogue: {
    maxHp: 95,
    speedFactor: 1.12,
    basic: {
      id: 'rogue.dagger',
      kind: 'sector',
      windup: 0,
      cooldown: 0.28,
      damage: 11,
      range: 1.25,
      arc: 90 * DEG,
      knock: 2.5,
    },
    // 影步
    q: {
      id: 'rogue.shadowStep',
      kind: 'shadowStep',
      windup: 0,
      cooldown: 6,
      maxRange: 6,
      searchRadius: 2.5,
      fallbackRange: 4,
      empowerSeconds: 2.5,
      empowerFactor: 2,
    },
    // 飛刀扇
    e: {
      id: 'rogue.fan',
      kind: 'projectile',
      windup: 0,
      cooldown: 5,
      damage: 9,
      speed: 18,
      radius: 0.12,
      lifetime: 0.35,
      knock: 2.5,
      count: 5,
      spread: 50 * DEG,
      pierce: false,
    },
    // 千刃
    r: {
      id: 'rogue.bladeStorm',
      kind: 'bladeStorm',
      windup: 0,
      cooldown: 0,
      seconds: 1.5,
      tick: 0.15,
      radius: 2,
      damage: 8,
    },
    // 隱身衝刺
    dash: {
      id: 'rogue.shadowDash',
      speed: 26,
      duration: 0.16,
      cooldown: 1.4,
      iframes: 0.16,
      dir: 'move',
      hit: null,
      stealthSeconds: 1.5,
    },
  },
};

/** Ultimate charge, 0..ULT.max: from damage dealt plus a slow trickle over time. */
export const ULT = {
  max: 100,
  /** Charge per point of damage dealt (≈125 damage fills it). */
  perDamage: 0.8,
  /** Charge per second, always (≈83 s fills it). */
  perSecond: 1.2,
  /** Offline training ground: the trickle runs this many times faster, to try ultimates (≈5.5 s). */
  trainingRate: 15,
} as const;

/** Frost ring slow: movement speed multiplier. */
export const SLOW = { factor: 0.5 } as const;

/** Movement speed multiplier while winding up any skill. */
export const WINDUP_MOVE_FACTOR = SLASH_SKILL.windupMoveFactor;

/** The kit of a fighter (fighters saved before classes existed are `classic`). */
export function kitOf(f: { classId?: FighterClass }): ClassKit {
  return KITS[f.classId ?? 'classic'];
}

/** A skill definition by id (client visuals), or undefined. */
export function skillById(id: string): SkillDef | undefined {
  for (const kit of Object.values(KITS)) {
    for (const s of [kit.basic, kit.q, kit.e, kit.r]) if (s && s.id === id) return s;
  }
  return undefined;
}

export function dashById(id: string): DashDef | undefined {
  for (const kit of Object.values(KITS)) if (kit.dash.id === id) return kit.dash;
  return undefined;
}
