// The combat world: every fighter and projectile, advanced by one deterministic fixed step.
//
// Rules this file keeps (the server will run it unchanged from Phase 3):
//  - Pure and deterministic: same world + same inputs + same dt → same result. No Math.random, no clocks;
//    iteration is in array order; ids are sequential.
//  - JSON-safe state: no Map/Set/undefined/Infinity, so a world can be saved, sent and replayed exactly.
//  - Clients send intents (PlayerInput). Hits, damage and deaths are decided here.

import {
  kitOf,
  KITS,
  SLOW,
  ULT,
  WINDUP_MOVE_FACTOR,
  type ClassId,
  type DashDef,
  type FighterClass,
  type SkillDef,
  type SkillSlot,
} from './classConfig';
import { moveWithCollision } from './collision';
import {
  DASH,
  EVADE,
  DUMMY_PATROL_SPEED,
  FIGHTER,
  PROJECTILE_SUBSTEP,
  RESPAWN_SECONDS,
  SPAWN_PROTECTION_SECONDS,
  TURRET,
  KNOCKBACK,
} from './combatConfig';
import { PLAYER_MOVEMENT } from './constants';
import { inSector, segmentCircleHit, triangleWave } from './geometry';
import { keysToWorldDir, NO_INPUT, type PlayerInput, NO_KEYS } from './input';
import { isBlocked, type ArenaMap } from './map';
import { stepMovement } from './movement';

export type FighterKind = 'player' | 'dummy' | 'turret';

export interface Patrol {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  speed: number;
}

export interface Fighter {
  id: string;
  kind: FighterKind;
  x: number;
  y: number;
  /** Position before the latest step (render interpolation). */
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  /** Where it (re)spawns. */
  homeX: number;
  homeY: number;
  /** Aim / facing direction, world radians. */
  facing: number;
  radius: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  /** World time it comes back, or -1 while alive. */
  respawnAt: number;
  /** Class (players) and its kit; dummies and turrets are `classic`. */
  classId: FighterClass;
  /** Class chosen mid-fight: takes over at the next respawn or match start. */
  nextClassId: ClassId | null;
  attackReadyAt: number;
  /** Q. */
  skillReadyAt: number;
  /** E. */
  abilityReadyAt: number;
  dashReadyAt: number;
  /** Right-click hop (missing = ready). */
  evadeReadyAt?: number;
  /** Ultimate charge, 0..ULT.max. */
  ult: number;
  /** Skill wind-up in progress: which slot, where it was aimed. */
  cast: { slot?: SkillSlot; skill?: string; angle: number; tx?: number; ty?: number; endsAt: number } | null;
  /** Dash or charge in progress. `hit`: damages fighters run into (each once, listed in `hitIds`). */
  dash: {
    dirX: number;
    dirY: number;
    endsAt: number;
    speed?: number;
    skill?: string;
    hit?: { damage: number; knock: number; hitRadius: number } | null;
    hitIds?: string[];
  } | null;
  /** Status effects: each lasts until that world time (-1 = off). */
  slowUntil: number;
  stealthUntil: number;
  rapidUntil: number;
  stormUntil: number;
  stormNextAt: number;
  /** Next basic attack deals extra damage until then (rogue shadow step). */
  empoweredUntil: number;
  /** Multiplier on the ultimate's time trickle (offline training only; missing = 1). */
  ultRate?: number;
  invulnerableUntil: number;
  /** World time of the last hit taken, or -1. */
  lastHitAt: number;
  kills: number;
  deaths: number;
  damageDealt: number;
  patrol: Patrol | null;
  /** Knocked back until this world time: movement keys do nothing (missing in old recordings = never). */
  staggerUntil: number;
  /**
   * Disconnected but still in the room (resume grace): can't be hit, targeted or damaged, and doesn't act.
   * Missing in recordings made before Phase 4, which reads as false.
   */
  away: boolean;
}

export interface Projectile {
  id: string;
  ownerId: string;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  radius: number;
  damage: number;
  expiresAt: number;
  /** Skill that fired it (visuals); missing in old recordings. */
  skill?: string;
  /** Shove speed on hit (missing: KNOCKBACK.projectile). */
  knock?: number;
  /** Flies through fighters, hitting each once. */
  pierce?: boolean;
  hitIds?: string[];
}

/** A delayed area attack waiting to go off (arrow rain, meteor). */
export interface Zone {
  id: string;
  ownerId: string;
  skill: string;
  x: number;
  y: number;
  radius: number;
  /** World time it goes off. */
  at: number;
  damage: number;
  knock: number;
}

export type CombatEvent =
  | { type: 'attack'; fighterId: string; projectileId: string; skill?: string }
  | {
      type: 'cast';
      fighterId: string;
      angle: number;
      /** Wind-up end (equal to now for instant skills). */
      endsAt: number;
      skill?: string;
      slot?: SkillSlot;
      /** Aimed point. */
      x?: number;
      y?: number;
    }
  /** A melee or area attack went off (sector, circle, line, zone, blade-storm tick) at (x, y). */
  | { type: 'slash'; fighterId: string; angle: number; hits: number; skill?: string; x?: number; y?: number }
  | { type: 'dash'; fighterId: string; skill?: string }
  | {
      type: 'blink';
      fighterId: string;
      skill: string;
      fromX: number;
      fromY: number;
      toX: number;
      toY: number;
    }
  | {
      type: 'zone';
      zoneId: string;
      ownerId: string;
      skill: string;
      x: number;
      y: number;
      radius: number;
      at: number;
    }
  | { type: 'classChange'; fighterId: string; classId: ClassId }
  | { type: 'hit'; targetId: string; sourceId: string; damage: number; hpAfter: number; x: number; y: number }
  | { type: 'death'; targetId: string; killerId: string }
  | { type: 'respawn'; fighterId: string }
  | { type: 'projectileEnd'; projectileId: string; reason: 'wall' | 'expired' | 'hit'; x: number; y: number };

export interface CombatWorld {
  /** Seconds since the world started. */
  time: number;
  tick: number;
  fighters: Fighter[];
  projectiles: Projectile[];
  /** Missing in recordings made before classes. */
  zones?: Zone[];
  nextId: number;
  /** Events produced by the latest step only. */
  events: CombatEvent[];
}

/**
 * Inputs for this step by player id. Missing → idle (NO_INPUT). `null` → the player sits this step out:
 * no movement, no actions, velocity kept. The server uses that when a player's next input hasn't arrived,
 * so it never invents steps the client didn't predict.
 */
export type InputsById = Record<string, PlayerInput | null | undefined>;

export interface FighterSpec {
  id: string;
  kind: FighterKind;
  x: number;
  y: number;
  patrol?: Patrol;
  /** Defaults to `classic`. */
  classId?: FighterClass;
  ultRate?: number;
}

export function createFighter(spec: FighterSpec): Fighter {
  const classId = spec.classId ?? 'classic';
  const maxHp = spec.classId ? KITS[classId].maxHp : FIGHTER.maxHp;
  return {
    id: spec.id,
    kind: spec.kind,
    x: spec.x,
    y: spec.y,
    prevX: spec.x,
    prevY: spec.y,
    vx: 0,
    vy: 0,
    homeX: spec.x,
    homeY: spec.y,
    facing: 0,
    radius: FIGHTER.radius,
    hp: maxHp,
    maxHp,
    alive: true,
    respawnAt: -1,
    classId,
    nextClassId: null,
    attackReadyAt: 0,
    skillReadyAt: 0,
    abilityReadyAt: 0,
    dashReadyAt: 0,
    ult: 0,
    cast: null,
    dash: null,
    slowUntil: -1,
    stealthUntil: -1,
    rapidUntil: -1,
    stormUntil: -1,
    stormNextAt: -1,
    empoweredUntil: -1,
    invulnerableUntil: 0,
    lastHitAt: -1,
    kills: 0,
    deaths: 0,
    damageDealt: 0,
    ...(spec.ultRate !== undefined ? { ultRate: spec.ultRate } : {}),
    patrol: spec.patrol ?? null,
    staggerUntil: -1,
    away: false,
  };
}

export function createWorld(specs: FighterSpec[]): CombatWorld {
  return {
    time: 0,
    tick: 0,
    fighters: specs.map(createFighter),
    projectiles: [],
    zones: [],
    nextId: 1,
    events: [],
  };
}

/**
 * The Phase 2 training ground around the first spawn: the player, a still dummy, a patrolling dummy and a
 * turret just outside spawn range. Tile choices are checked against createArenaMap in the tests.
 */
export function createTrainingWorld(map: ArenaMap, playerId = 'p1'): CombatWorld {
  const spawn = map.spawns[0]!;
  return createWorld([
    { id: playerId, kind: 'player', x: spawn.x, y: spawn.y, ultRate: ULT.trainingRate },
    { id: 'dummy-still', kind: 'dummy', x: 6.5, y: 3.5 },
    {
      id: 'dummy-patrol',
      kind: 'dummy',
      x: 3.5,
      y: 6.5,
      patrol: { ax: 3.5, ay: 6.5, bx: 6.5, by: 6.5, speed: DUMMY_PATROL_SPEED },
    },
    { id: 'turret', kind: 'turret', x: 12.5, y: 5.5 },
  ]);
}

/** Adds a fighter (a player joining a room). Ids must be unique. */
export function addFighter(world: CombatWorld, spec: FighterSpec): Fighter {
  if (findFighter(world, spec.id)) throw new Error(`fighter ${spec.id} already exists`);
  const f = createFighter(spec);
  f.invulnerableUntil = world.time + SPAWN_PROTECTION_SECONDS;
  world.fighters.push(f);
  return f;
}

/** Removes a fighter (a player leaving) and the projectiles they own. */
export function removeFighter(world: CombatWorld, id: string): void {
  world.fighters = world.fighters.filter((f) => f.id !== id);
  world.projectiles = world.projectiles.filter((p) => p.ownerId !== id);
  if (world.zones) world.zones = world.zones.filter((z) => z.ownerId !== id);
}

/** Switches a fighter's class now: new kit, full health for that kit, statuses cleared. */
export function applyClass(world: CombatWorld, f: Fighter, classId: ClassId): void {
  const changed = f.classId !== classId;
  f.classId = classId;
  f.nextClassId = null;
  f.maxHp = KITS[classId].maxHp;
  if (f.alive) f.hp = f.maxHp;
  f.cast = null;
  f.dash = null;
  clearStatuses(f);
  if (changed) world.events.push({ type: 'classChange', fighterId: f.id, classId });
}

/**
 * A player picks a class. `now`: switch at once (free practice, between matches, training); otherwise it
 * takes over at their next respawn (or the next match), so nobody swaps kits mid-fight.
 */
export function setClass(world: CombatWorld, id: string, classId: ClassId, now: boolean): void {
  const f = findFighter(world, id);
  if (!f || f.kind !== 'player') return;
  if (now) applyClass(world, f, classId);
  else f.nextClassId = classId === f.classId ? null : classId;
}

function clearStatuses(f: Fighter): void {
  f.slowUntil = -1;
  f.stealthUntil = -1;
  f.rapidUntil = -1;
  f.stormUntil = -1;
  f.stormNextAt = -1;
  f.empoweredUntil = -1;
}

/** Marks a player away (disconnected, waiting to resume) or back. Away players take no part in combat. */
export function setAway(world: CombatWorld, id: string, away: boolean): void {
  const f = findFighter(world, id);
  if (!f) return;
  f.away = away;
  if (away) {
    f.cast = null;
    f.dash = null;
    clearStatuses(f);
  }
}

/** Alive and present: can be hit, damaged and targeted. */
function isTargetable(f: Fighter): boolean {
  return f.alive && !f.away;
}

/**
 * Where a player respawns: the map spawn farthest from the nearest other living, present player (no
 * spawning next to someone waiting for you). Ties go to the lowest spawn index. With nobody else around
 * (offline training) it's the player's home spawn, as before.
 */
export function pickRespawnPoint(world: CombatWorld, map: ArenaMap, f: Fighter): { x: number; y: number } {
  const enemies = world.fighters.filter((o) => o !== f && o.kind === 'player' && isTargetable(o));
  if (enemies.length === 0 || map.spawns.length === 0) return { x: f.homeX, y: f.homeY };
  let best = map.spawns[0]!;
  let bestDist = -1;
  for (const s of map.spawns) {
    let nearest = Infinity;
    for (const e of enemies) nearest = Math.min(nearest, (e.x - s.x) ** 2 + (e.y - s.y) ** 2);
    if (nearest > bestDist) {
      bestDist = nearest;
      best = s;
    }
  }
  return { x: best.x, y: best.y };
}

export function findFighter(world: CombatWorld, id: string): Fighter | undefined {
  return world.fighters.find((f) => f.id === id);
}

function newId(world: CombatWorld, prefix: string): string {
  return `${prefix}${world.nextId++}`;
}

function isInvulnerable(world: CombatWorld, f: Fighter): boolean {
  return world.time < f.invulnerableUntil;
}

/**
 * Applies damage from `source` to `target` (no effect if the target is dead or invulnerable).
 * Handles death, kill credit and the respawn timer. Returns whether damage was dealt.
 */
export function applyDamage(
  world: CombatWorld,
  target: Fighter,
  source: Fighter | undefined,
  damage: number,
  /** Shove direction (any length) and speed, tiles/s; players only. */
  knock?: { dx: number; dy: number; speed: number },
  /** False for damage from an ultimate: it doesn't charge the next one. */
  chargesUlt = true,
): boolean {
  if (!isTargetable(target) || isInvulnerable(world, target) || damage <= 0) return false;
  if (knock && target.kind === 'player') {
    const len = Math.hypot(knock.dx, knock.dy);
    if (len > 1e-9) {
      target.vx = (knock.dx / len) * knock.speed;
      target.vy = (knock.dy / len) * knock.speed;
      target.staggerUntil = world.time + KNOCKBACK.seconds;
    }
  }
  const dealt = Math.min(damage, target.hp);
  target.hp -= dealt;
  target.lastHitAt = world.time;
  if (source) {
    source.damageDealt += dealt;
    if (chargesUlt && source.kind === 'player' && source !== target)
      source.ult = Math.min(ULT.max, (source.ult ?? 0) + dealt * ULT.perDamage);
  }
  world.events.push({
    type: 'hit',
    targetId: target.id,
    sourceId: source?.id ?? '',
    damage: dealt,
    hpAfter: target.hp,
    x: target.x,
    y: target.y,
  });
  if (target.hp <= 0) {
    target.hp = 0;
    target.alive = false;
    target.deaths += 1;
    target.respawnAt = world.time + RESPAWN_SECONDS;
    target.cast = null;
    target.dash = null;
    clearStatuses(target);
    target.vx = 0;
    target.vy = 0;
    if (source && source !== target) source.kills += 1;
    world.events.push({ type: 'death', targetId: target.id, killerId: source?.id ?? '' });
  }
  return true;
}

function respawn(world: CombatWorld, f: Fighter, map: ArenaMap): void {
  const at = f.kind === 'player' ? pickRespawnPoint(world, map, f) : { x: f.homeX, y: f.homeY };
  if (f.nextClassId) applyClass(world, f, f.nextClassId);
  f.alive = true;
  f.hp = f.maxHp;
  f.respawnAt = -1;
  f.x = f.prevX = at.x;
  f.y = f.prevY = at.y;
  f.vx = f.vy = 0;
  f.cast = null;
  f.dash = null;
  f.invulnerableUntil = world.time + SPAWN_PROTECTION_SECONDS;
  world.events.push({ type: 'respawn', fighterId: f.id });
}

interface ProjectileSpec {
  speed: number;
  radius: number;
  damage: number;
  lifetime: number;
  skill?: string;
  knock?: number;
  pierce?: boolean;
}

function fireProjectile(world: CombatWorld, owner: Fighter, angle: number, spec: ProjectileSpec): void {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  // Start just outside the owner's body so it never hits its own owner on the first sub-step.
  const offset = owner.radius + spec.radius + 0.01;
  const x = owner.x + dx * offset;
  const y = owner.y + dy * offset;
  const id = newId(world, 'pr');
  const pr: Projectile = {
    id,
    ownerId: owner.id,
    x,
    y,
    prevX: x,
    prevY: y,
    vx: dx * spec.speed,
    vy: dy * spec.speed,
    radius: spec.radius,
    damage: spec.damage,
    expiresAt: world.time + spec.lifetime,
  };
  if (spec.skill !== undefined) pr.skill = spec.skill;
  if (spec.knock !== undefined) pr.knock = spec.knock;
  if (spec.pierce) {
    pr.pierce = true;
    pr.hitIds = [];
  }
  world.projectiles.push(pr);
  const ev: CombatEvent = { type: 'attack', fighterId: owner.id, projectileId: id };
  if (spec.skill !== undefined) ev.skill = spec.skill;
  world.events.push(ev);
}

const ULTIMATE_IDS: readonly string[] = Object.values(KITS).flatMap((k) => (k.r ? [k.r.id] : []));
function isUltimate(skillId: string | undefined): boolean {
  return skillId !== undefined && ULTIMATE_IDS.includes(skillId);
}

/** Whether target t (its body, not just its centre) is inside the skill's shape cast from (cx, cy). */
function inStrikeShape(skill: SkillDef, cx: number, cy: number, angle: number, t: Fighter): boolean {
  switch (skill.kind) {
    case 'sector':
      return inSector(cx, cy, skill.range + t.radius, angle, skill.arc, t.x, t.y);
    case 'circle':
    case 'zone':
      return (t.x - cx) ** 2 + (t.y - cy) ** 2 <= (skill.radius + t.radius) ** 2;
    case 'bladeStorm':
      return (t.x - cx) ** 2 + (t.y - cy) ** 2 <= (skill.radius + t.radius) ** 2;
    case 'line': {
      const dx = t.x - cx;
      const dy = t.y - cy;
      const along = dx * Math.cos(angle) + dy * Math.sin(angle);
      const across = -dx * Math.sin(angle) + dy * Math.cos(angle);
      return (
        along >= -t.radius &&
        along <= skill.length + t.radius &&
        Math.abs(across) <= skill.width / 2 + t.radius
      );
    }
    default:
      return false;
  }
}

/**
 * A melee / area attack goes off from (cx, cy): damages and shoves everyone inside, then records a
 * `slash` event (the client draws the shape from the skill id). Returns the number of fighters hit.
 */
function resolveStrike(
  world: CombatWorld,
  caster: Fighter | undefined,
  casterId: string,
  skill: SkillDef,
  cx: number,
  cy: number,
  angle: number,
  damage: number,
  knock: number,
  slowSeconds = 0,
): number {
  let hits = 0;
  const charges = !isUltimate(skill.id);
  for (const t of world.fighters) {
    if (t.id === casterId || !isTargetable(t)) continue;
    if (!inStrikeShape(skill, cx, cy, angle, t)) continue;
    // Lines and zones shove away from their centre line / centre; melee shoves away from the caster.
    const shove = { dx: t.x - cx, dy: t.y - cy, speed: knock };
    if (skill.kind === 'line') {
      shove.dx = Math.cos(angle);
      shove.dy = Math.sin(angle);
    }
    if (applyDamage(world, t, caster, damage, knock > 0 ? shove : undefined, charges)) {
      hits += 1;
      if (slowSeconds > 0 && t.alive) t.slowUntil = world.time + slowSeconds;
    }
  }
  const ev: CombatEvent = { type: 'slash', fighterId: casterId, angle, hits, skill: skill.id, x: cx, y: cy };
  world.events.push(ev);
  return hits;
}

/** Where a targeted skill lands: along the aim, `aimDist` away (missing → max), capped at `maxRange`. */
function aimedPoint(f: Fighter, input: PlayerInput, maxRange: number): { x: number; y: number } {
  const d = Math.min(maxRange, Math.max(0, input.aimDist ?? maxRange));
  return { x: f.x + Math.cos(input.aimAngle) * d, y: f.y + Math.sin(input.aimAngle) * d };
}

/** Moves f toward (tx, ty) in short collision-checked hops, so a blink stops at walls instead of passing. */
function blinkToward(f: Fighter, map: ArenaMap, tx: number, ty: number): void {
  const dx = tx - f.x;
  const dy = ty - f.y;
  const dist = Math.hypot(dx, dy);
  const hops = Math.max(1, Math.ceil(dist / 0.25));
  for (let i = 0; i < hops; i++) {
    const pos = moveWithCollision(map, f.x, f.y, dx / hops, dy / hops, f.radius);
    f.x = pos.x;
    f.y = pos.y;
  }
}

/** Side effects of a player step that only the authoritative world performs. */
export interface PlayerStepEffects {
  /** Fire `count` projectiles of a skill, fanned across `spread`. */
  projectiles(skill: SkillDef, angle: number, count: number, spread: number): void;
  /** A melee / area strike around the player (damage already scaled, e.g. empowered). */
  strike(skill: SkillDef, angle: number, damage: number): void;
  /** A delayed area attack at (x, y). */
  zone(skill: SkillDef, x: number, y: number): void;
  /** Where a shadow step should land behind an enemy near (x, y), or null for none. */
  shadowTarget(skill: SkillDef, x: number, y: number): { x: number; y: number; facing: number } | null;
  /** Check a damaging dash / charge for fighters it runs into. */
  dashContact(): void;
  /** One blade-storm tick around the player. */
  storm(skill: SkillDef): void;
  event(e: CombatEvent): void;
}

function skillOfSlot(f: Fighter, slot: SkillSlot): SkillDef | null {
  const kit = kitOf(f);
  return slot === 'basic' ? kit.basic : kit[slot];
}

/** Using any skill or attacking ends stealth. */
function breakStealth(f: Fighter, t: number): void {
  if (t < (f.stealthUntil ?? -1)) f.stealthUntil = t;
}

/**
 * A skill goes off (after its wind-up, if any). Changes to the player's own state (position, buffs,
 * charges) happen here, identically in prediction; everything touching others goes through `fx`.
 */
function useSkill(
  f: Fighter,
  skill: SkillDef,
  slot: SkillSlot,
  angle: number,
  tx: number,
  ty: number,
  t: number,
  map: ArenaMap,
  fx: PlayerStepEffects | null,
): void {
  switch (skill.kind) {
    case 'projectile': {
      const rapid = kitOf(f).r;
      const frenzy =
        slot === 'basic' && rapid?.kind === 'rapidFire' && t < (f.rapidUntil ?? -1) ? rapid : null;
      fx?.projectiles(
        skill,
        angle,
        frenzy ? frenzy.count : skill.count,
        frenzy ? frenzy.spread : skill.spread,
      );
      break;
    }
    case 'sector':
    case 'circle':
    case 'line': {
      let damage = skill.damage;
      if (slot === 'basic' && t < (f.empoweredUntil ?? -1)) {
        const step = kitOf(f).q;
        damage *= step?.kind === 'shadowStep' ? step.empowerFactor : 1;
        f.empoweredUntil = -1;
      }
      fx?.strike(skill, angle, damage);
      break;
    }
    case 'zone':
      fx?.zone(skill, tx, ty);
      break;
    case 'blink': {
      const fromX = f.x;
      const fromY = f.y;
      blinkToward(f, map, tx, ty);
      fx?.event({ type: 'blink', fighterId: f.id, skill: skill.id, fromX, fromY, toX: f.x, toY: f.y });
      break;
    }
    case 'shadowStep': {
      const fromX = f.x;
      const fromY = f.y;
      const dest = fx ? fx.shadowTarget(skill, tx, ty) : null;
      if (dest) {
        blinkToward(f, map, dest.x, dest.y);
        f.facing = dest.facing;
      } else {
        // No one to step behind (or predicting without the other fighters): a short blink along the aim.
        blinkToward(
          f,
          map,
          f.x + Math.cos(angle) * skill.fallbackRange,
          f.y + Math.sin(angle) * skill.fallbackRange,
        );
      }
      f.empoweredUntil = t + skill.empowerSeconds;
      fx?.event({ type: 'blink', fighterId: f.id, skill: skill.id, fromX, fromY, toX: f.x, toY: f.y });
      break;
    }
    case 'rush':
      f.dash = {
        dirX: Math.cos(angle),
        dirY: Math.sin(angle),
        endsAt: t + skill.duration,
        speed: skill.speed,
        skill: skill.id,
        hit: { damage: skill.damage, knock: skill.knock, hitRadius: skill.hitRadius },
        hitIds: [],
      };
      break;
    case 'rapidFire':
      f.rapidUntil = t + skill.seconds;
      break;
    case 'bladeStorm':
      f.stormUntil = t + skill.seconds;
      f.stormNextAt = t;
      break;
  }
}

/** Starts Q / E / R: cooldown (or spends the ultimate charge), then a wind-up or straight away. */
function startSkill(
  f: Fighter,
  skill: SkillDef,
  slot: SkillSlot,
  input: PlayerInput,
  t: number,
  map: ArenaMap,
  fx: PlayerStepEffects | null,
): void {
  if (slot === 'q') f.skillReadyAt = t + skill.cooldown;
  else if (slot === 'e') f.abilityReadyAt = t + skill.cooldown;
  else if (slot === 'r') f.ult = 0;
  breakStealth(f, t);
  const angle = input.aimAngle;
  const reach =
    skill.kind === 'zone' || skill.kind === 'blink' || skill.kind === 'shadowStep' ? skill.maxRange : 0;
  const p = aimedPoint(f, input, reach);
  const cast: CombatEvent = {
    type: 'cast',
    fighterId: f.id,
    angle,
    endsAt: t + skill.windup,
    skill: skill.id,
    slot,
    x: p.x,
    y: p.y,
  };
  if (skill.windup > 0) {
    f.cast = { slot, skill: skill.id, angle, tx: p.x, ty: p.y, endsAt: t + skill.windup };
    fx?.event(cast);
  } else {
    fx?.event(cast);
    useSkill(f, skill, slot, angle, p.x, p.y, t, map, fx);
  }
}

/** Starts the class dash. */
function startDash(
  f: Fighter,
  d: DashDef,
  input: PlayerInput,
  t: number,
  fx: PlayerStepEffects | null,
): void {
  let dir = keysToWorldDir(input);
  if (dir.x === 0 && dir.y === 0) {
    const sign = d.dir === 'back' ? -1 : 1;
    dir = { x: sign * Math.cos(input.aimAngle), y: sign * Math.sin(input.aimAngle) };
  }
  f.dash = { dirX: dir.x, dirY: dir.y, endsAt: t + d.duration };
  // Fields beyond the Phase 2 dash only when they matter, so `classic` worlds stay as they were.
  if (d.speed !== DASH.speed) f.dash.speed = d.speed;
  if (d.id !== 'classic.dash') f.dash.skill = d.id;
  if (d.hit) {
    f.dash.hit = { ...d.hit };
    f.dash.hitIds = [];
  }
  f.dashReadyAt = t + d.cooldown;
  f.invulnerableUntil = Math.max(f.invulnerableUntil, t + d.iframes);
  if (d.stealthSeconds > 0) f.stealthUntil = t + d.duration + d.stealthSeconds;
  const ev: CombatEvent = { type: 'dash', fighterId: f.id };
  if (d.id !== 'classic.dash') ev.skill = d.id;
  fx?.event(ev);
}

/** Walking speed limit right now: class, slow and wind-up multipliers. */
function walkSpeed(f: Fighter, t: number): number {
  let v = PLAYER_MOVEMENT.maxSpeed * kitOf(f).speedFactor;
  if (t < (f.slowUntil ?? -1)) v *= SLOW.factor;
  if (f.cast) v *= WINDUP_MOVE_FACTOR;
  return v;
}

/**
 * One player's step: starts actions (dash, skills, basic attack) and moves. Mutates `f`.
 *
 * `stepWorld` passes effects that spawn projectiles, resolve strikes and record events. Client-side
 * prediction passes `null`: the same code then changes only the player's own movement, cooldown and buff
 * state, so a predicted step and the server's step move the player identically (shadow step, which depends
 * on where enemies are, is corrected by reconciliation).
 */
export function applyPlayerStep(
  f: Fighter,
  input: PlayerInput,
  dt: number,
  t: number,
  map: ArenaMap,
  fx: PlayerStepEffects | null,
): void {
  const kit = kitOf(f);
  f.facing = input.aimAngle;
  f.ult = Math.min(ULT.max, (f.ult ?? 0) + ULT.perSecond * (f.ultRate ?? 1) * dt);

  if (f.cast && t >= f.cast.endsAt) {
    const c = f.cast;
    f.cast = null;
    const slot = c.slot ?? 'q';
    const skill = skillOfSlot(f, slot);
    if (skill) useSkill(f, skill, slot, c.angle, c.tx ?? f.x, c.ty ?? f.y, t, map, fx);
  }

  if (t < (f.stormUntil ?? -1) && t >= (f.stormNextAt ?? -1) && kit.r?.kind === 'bladeStorm') {
    f.stormNextAt = t + kit.r.tick;
    fx?.storm(kit.r);
  }

  if (input.dash && !f.dash && !f.cast && t >= f.dashReadyAt) startDash(f, kit.dash, input, t, fx);

  if (input.evade === true && !f.dash && !f.cast && t >= (f.evadeReadyAt ?? 0)) {
    const dir = keysToWorldDir(input);
    // Only with a direction held: a bare right click does nothing and costs nothing.
    if (dir.x !== 0 || dir.y !== 0) {
      const fromX = f.x;
      const fromY = f.y;
      f.evadeReadyAt = t + EVADE.cooldown;
      f.invulnerableUntil = Math.max(f.invulnerableUntil, t + EVADE.iframes);
      blinkToward(f, map, f.x + dir.x * EVADE.distance, f.y + dir.y * EVADE.distance);
      fx?.event({ type: 'blink', fighterId: f.id, skill: EVADE.id, fromX, fromY, toX: f.x, toY: f.y });
    }
  }

  if (input.skill && kit.q && !f.cast && !f.dash && t >= f.skillReadyAt)
    startSkill(f, kit.q, 'q', input, t, map, fx);
  if (input.ability === true && kit.e && !f.cast && !f.dash && t >= (f.abilityReadyAt ?? 0))
    startSkill(f, kit.e, 'e', input, t, map, fx);
  if (input.ult === true && kit.r && !f.cast && !f.dash && (f.ult ?? 0) >= ULT.max)
    startSkill(f, kit.r, 'r', input, t, map, fx);

  if (input.attack && !f.cast && !f.dash && t >= f.attackReadyAt) {
    const rapid = kit.r?.kind === 'rapidFire' && t < (f.rapidUntil ?? -1) ? kit.r.intervalFactor : 1;
    f.attackReadyAt = t + kit.basic.cooldown * rapid;
    breakStealth(f, t);
    const p = aimedPoint(f, input, 0);
    useSkill(f, kit.basic, 'basic', input.aimAngle, p.x, p.y, t, map, fx);
  }

  if (f.dash) {
    const d = f.dash;
    const speed = d.speed ?? DASH.speed;
    const pos = moveWithCollision(map, f.x, f.y, d.dirX * speed * dt, d.dirY * speed * dt, f.radius);
    f.x = pos.x;
    f.y = pos.y;
    if (d.hit) fx?.dashContact();
    // Leave the dash at normal top speed in the same direction (momentum), then normal movement takes over.
    const walk = PLAYER_MOVEMENT.maxSpeed * kit.speedFactor;
    f.vx = d.dirX * walk;
    f.vy = d.dirY * walk;
    if (t + dt >= d.endsAt) f.dash = null;
    return;
  }

  const staggered = t < (f.staggerUntil ?? -1);
  const config = staggered
    ? // the shove may be faster than walking: lift the speed cap while it bleeds off
      {
        ...PLAYER_MOVEMENT,
        maxSpeed: KNOCKBACK.maxShove,
        deceleration: KNOCKBACK.friction,
      }
    : { ...PLAYER_MOVEMENT, maxSpeed: walkSpeed(f, t) };
  const next = stepMovement(f, staggered ? NO_KEYS : input, dt, map, config, f.radius);
  f.x = next.x;
  f.y = next.y;
  f.vx = next.vx;
  f.vy = next.vy;
}

/** The enemy a shadow step lands behind: nearest to the aimed point, within reach. */
function findShadowTarget(
  world: CombatWorld,
  f: Fighter,
  skill: SkillDef,
  x: number,
  y: number,
  map: ArenaMap,
): { x: number; y: number; facing: number } | null {
  if (skill.kind !== 'shadowStep') return null;
  let best: Fighter | undefined;
  let bestD = skill.searchRadius ** 2;
  for (const o of world.fighters) {
    if (o === f || !isTargetable(o)) continue;
    const d2 = (o.x - x) ** 2 + (o.y - y) ** 2;
    const reach2 = (o.x - f.x) ** 2 + (o.y - f.y) ** 2;
    if (d2 <= bestD && reach2 <= (skill.maxRange + skill.searchRadius) ** 2) {
      bestD = d2;
      best = o;
    }
  }
  if (!best) return null;
  // Behind = opposite to where they face; if that's inside a wall, the side we came from instead.
  const gap = best.radius + f.radius + 0.15;
  let bx = best.x - Math.cos(best.facing) * gap;
  let by = best.y - Math.sin(best.facing) * gap;
  if (isBlocked(map, Math.floor(bx), Math.floor(by))) {
    const a = Math.atan2(f.y - best.y, f.x - best.x);
    bx = best.x + Math.cos(a) * gap;
    by = best.y + Math.sin(a) * gap;
  }
  return { x: bx, y: by, facing: Math.atan2(best.y - by, best.x - bx) };
}

function stepPlayer(world: CombatWorld, f: Fighter, input: PlayerInput, dt: number, map: ArenaMap): void {
  applyPlayerStep(f, input, dt, world.time, map, {
    projectiles: (skill, angle, count, spread) => {
      if (skill.kind !== 'projectile') return;
      for (let i = 0; i < count; i++) {
        const a = count > 1 ? angle - spread / 2 + (spread * i) / (count - 1) : angle;
        const spec: ProjectileSpec = {
          speed: skill.speed,
          radius: skill.radius,
          damage: skill.damage,
          lifetime: skill.lifetime,
        };
        // `classic` missiles stay exactly as recorded before classes (no extra fields).
        if (skill.id !== 'classic.missile') {
          spec.skill = skill.id;
          spec.knock = skill.knock;
          spec.pierce = skill.pierce;
        }
        fireProjectile(world, f, a, spec);
      }
    },
    strike: (skill, angle, damage) => {
      const knock = 'knock' in skill ? skill.knock : 0;
      const slow = skill.kind === 'circle' ? skill.slowSeconds : 0;
      resolveStrike(world, f, f.id, skill, f.x, f.y, angle, damage, knock, slow);
    },
    zone: (skill, x, y) => {
      if (skill.kind !== 'zone') return;
      const z: Zone = {
        id: newId(world, 'z'),
        ownerId: f.id,
        skill: skill.id,
        x,
        y,
        radius: skill.radius,
        at: world.time + skill.delay,
        damage: skill.damage,
        knock: skill.knock,
      };
      (world.zones ??= []).push(z);
      world.events.push({
        type: 'zone',
        zoneId: z.id,
        ownerId: f.id,
        skill: skill.id,
        x,
        y,
        radius: z.radius,
        at: z.at,
      });
    },
    shadowTarget: (skill, x, y) => findShadowTarget(world, f, skill, x, y, map),
    dashContact: () => {
      const d = f.dash;
      if (!d?.hit) return;
      d.hitIds ??= [];
      for (const t of world.fighters) {
        if (t === f || !isTargetable(t) || d.hitIds.includes(t.id)) continue;
        const reach = f.radius + t.radius + d.hit.hitRadius;
        if ((t.x - f.x) ** 2 + (t.y - f.y) ** 2 > reach * reach) continue;
        d.hitIds.push(t.id);
        applyDamage(world, t, f, d.hit.damage, { dx: d.dirX, dy: d.dirY, speed: d.hit.knock });
      }
    },
    storm: (skill) => {
      if (skill.kind !== 'bladeStorm') return;
      resolveStrike(world, f, f.id, skill, f.x, f.y, f.facing, skill.damage, 0);
    },
    event: (e) => world.events.push(e),
  });
}

function stepDummy(world: CombatWorld, f: Fighter, dt: number): void {
  const p = f.patrol;
  if (!p) return;
  const len = Math.hypot(p.bx - p.ax, p.by - p.ay);
  if (len < 1e-9) return;
  // Position is a pure function of world time: back and forth between a and b.
  const period = (2 * len) / p.speed;
  const k = triangleWave(world.time, period);
  const x = p.ax + (p.bx - p.ax) * k;
  const y = p.ay + (p.by - p.ay) * k;
  f.vx = dt > 0 ? (x - f.x) / dt : 0;
  f.vy = dt > 0 ? (y - f.y) / dt : 0;
  f.x = x;
  f.y = y;
}

function stepTurret(world: CombatWorld, f: Fighter): void {
  if (world.time < f.attackReadyAt) return;
  let target: Fighter | undefined;
  let best = TURRET.range * TURRET.range;
  for (const p of world.fighters) {
    if (p.kind !== 'player' || !isTargetable(p) || world.time < (p.stealthUntil ?? -1)) continue;
    const d2 = (p.x - f.x) ** 2 + (p.y - f.y) ** 2;
    if (d2 <= best) {
      best = d2;
      target = p;
    }
  }
  if (!target) return;
  f.facing = Math.atan2(target.y - f.y, target.x - f.x);
  f.attackReadyAt = world.time + TURRET.interval;
  fireProjectile(world, f, f.facing, {
    speed: TURRET.projectileSpeed,
    radius: TURRET.projectileRadius,
    damage: TURRET.damage,
    lifetime: TURRET.projectileLifetime,
  });
}

/** Moves one projectile through sub-steps. Returns why it ended, or null if it's still flying. */
function stepProjectile(
  world: CombatWorld,
  pr: Projectile,
  dt: number,
  map: ArenaMap,
): 'wall' | 'hit' | 'expired' | null {
  pr.prevX = pr.x;
  pr.prevY = pr.y;
  const dist = Math.hypot(pr.vx, pr.vy) * dt;
  const n = Math.max(1, Math.ceil(dist / PROJECTILE_SUBSTEP));
  const owner = findFighter(world, pr.ownerId);
  for (let i = 0; i < n; i++) {
    const x0 = pr.x;
    const y0 = pr.y;
    const x1 = x0 + (pr.vx * dt) / n;
    const y1 = y0 + (pr.vy * dt) / n;

    // Earliest target touched along this sub-step (ties: array order).
    let hitT = Infinity;
    let hit: Fighter | undefined;
    for (const f of world.fighters) {
      if (f.id === pr.ownerId || !isTargetable(f) || isInvulnerable(world, f)) continue;
      if (pr.hitIds?.includes(f.id)) continue;
      const tHit = segmentCircleHit(x0, y0, x1, y1, f.x, f.y, f.radius + pr.radius);
      if (tHit !== null && tHit < hitT) {
        hitT = tHit;
        hit = f;
      }
    }
    if (hit) {
      const knock = { dx: pr.vx, dy: pr.vy, speed: pr.knock ?? KNOCKBACK.projectile };
      if (pr.pierce) {
        // Goes on through: each fighter once. (One per sub-step; sub-steps are 0.1 tiles.)
        pr.hitIds = [...(pr.hitIds ?? []), hit.id];
        applyDamage(world, hit, owner, pr.damage, knock);
      } else {
        pr.x = x0 + (x1 - x0) * hitT;
        pr.y = y0 + (y1 - y0) * hitT;
        applyDamage(world, hit, owner, pr.damage, knock);
        return 'hit';
      }
    }

    pr.x = x1;
    pr.y = y1;
    if (isBlocked(map, Math.floor(x1), Math.floor(y1))) return 'wall';
  }
  return world.time >= pr.expiresAt ? 'expired' : null;
}

/**
 * Advances the world by `dt` seconds. Mutates `world` in place (cheap, and what the server will do);
 * clone first if you need the previous state. See InputsById for missing / null inputs.
 */
export function stepWorld(world: CombatWorld, inputs: InputsById, dt: number, map: ArenaMap): void {
  world.events = [];
  world.time += dt;
  world.tick += 1;

  for (const f of world.fighters) {
    f.prevX = f.x;
    f.prevY = f.y;
  }

  for (const f of world.fighters) {
    if (!f.alive) {
      if (world.time >= f.respawnAt) respawn(world, f, map);
      continue;
    }
    if (f.kind === 'player') {
      const input = inputs[f.id];
      if (input !== null) stepPlayer(world, f, input ?? NO_INPUT, dt, map);
    } else if (f.kind === 'dummy') stepDummy(world, f, dt);
    else stepTurret(world, f);
  }

  if (world.zones && world.zones.length > 0) {
    const waiting: Zone[] = [];
    for (const z of world.zones) {
      if (world.time < z.at) {
        waiting.push(z);
        continue;
      }
      // Resolved from the zone's own numbers: the owner may have changed class since.
      const def: SkillDef = {
        id: z.skill,
        kind: 'zone',
        windup: 0,
        cooldown: 0,
        damage: z.damage,
        radius: z.radius,
        delay: 0,
        maxRange: 0,
        knock: z.knock,
      };
      resolveStrike(world, findFighter(world, z.ownerId), z.ownerId, def, z.x, z.y, 0, z.damage, z.knock);
    }
    world.zones = waiting;
  }

  const flying: Projectile[] = [];
  for (const pr of world.projectiles) {
    const end = stepProjectile(world, pr, dt, map);
    if (end) world.events.push({ type: 'projectileEnd', projectileId: pr.id, reason: end, x: pr.x, y: pr.y });
    else flying.push(pr);
  }
  world.projectiles = flying;
}

/** Deep copy. Goes through JSON on purpose: the world must stay JSON-safe to be saved and replayed. */
export function cloneWorld(world: CombatWorld): CombatWorld {
  return JSON.parse(JSON.stringify(world)) as CombatWorld;
}
