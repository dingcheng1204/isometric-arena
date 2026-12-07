// The combat world: every fighter and projectile, advanced by one deterministic fixed step.
//
// Rules this file keeps (the server will run it unchanged from Phase 3):
//  - Pure and deterministic: same world + same inputs + same dt → same result. No Math.random, no clocks;
//    iteration is in array order; ids are sequential.
//  - JSON-safe state: no Map/Set/undefined/Infinity, so a world can be saved, sent and replayed exactly.
//  - Clients send intents (PlayerInput). Hits, damage and deaths are decided here.

import { moveWithCollision } from './collision';
import {
  BASIC_ATTACK,
  DASH,
  DUMMY_PATROL_SPEED,
  FIGHTER,
  PROJECTILE_SUBSTEP,
  RESPAWN_SECONDS,
  SLASH_SKILL,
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
  attackReadyAt: number;
  skillReadyAt: number;
  dashReadyAt: number;
  /** Slash wind-up in progress. */
  cast: { angle: number; endsAt: number } | null;
  dash: { dirX: number; dirY: number; endsAt: number } | null;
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
}

export type CombatEvent =
  | { type: 'attack'; fighterId: string; projectileId: string }
  | { type: 'cast'; fighterId: string; angle: number; endsAt: number }
  | { type: 'slash'; fighterId: string; angle: number; hits: number }
  | { type: 'dash'; fighterId: string }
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
}

export function createFighter(spec: FighterSpec): Fighter {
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
    hp: FIGHTER.maxHp,
    maxHp: FIGHTER.maxHp,
    alive: true,
    respawnAt: -1,
    attackReadyAt: 0,
    skillReadyAt: 0,
    dashReadyAt: 0,
    cast: null,
    dash: null,
    invulnerableUntil: 0,
    lastHitAt: -1,
    kills: 0,
    deaths: 0,
    damageDealt: 0,
    patrol: spec.patrol ?? null,
    staggerUntil: -1,
    away: false,
  };
}

export function createWorld(specs: FighterSpec[]): CombatWorld {
  return { time: 0, tick: 0, fighters: specs.map(createFighter), projectiles: [], nextId: 1, events: [] };
}

/**
 * The Phase 2 training ground around the first spawn: the player, a still dummy, a patrolling dummy and a
 * turret just outside spawn range. Tile choices are checked against createArenaMap in the tests.
 */
export function createTrainingWorld(map: ArenaMap, playerId = 'p1'): CombatWorld {
  const spawn = map.spawns[0]!;
  return createWorld([
    { id: playerId, kind: 'player', x: spawn.x, y: spawn.y },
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
}

/** Marks a player away (disconnected, waiting to resume) or back. Away players take no part in combat. */
export function setAway(world: CombatWorld, id: string, away: boolean): void {
  const f = findFighter(world, id);
  if (!f) return;
  f.away = away;
  if (away) {
    f.cast = null;
    f.dash = null;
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
  if (source) source.damageDealt += dealt;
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
    target.vx = 0;
    target.vy = 0;
    if (source && source !== target) source.kills += 1;
    world.events.push({ type: 'death', targetId: target.id, killerId: source?.id ?? '' });
  }
  return true;
}

function respawn(world: CombatWorld, f: Fighter, map: ArenaMap): void {
  const at = f.kind === 'player' ? pickRespawnPoint(world, map, f) : { x: f.homeX, y: f.homeY };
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
}

function fireProjectile(world: CombatWorld, owner: Fighter, angle: number, spec: ProjectileSpec): void {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  // Start just outside the owner's body so it never hits its own owner on the first sub-step.
  const offset = owner.radius + spec.radius + 0.01;
  const x = owner.x + dx * offset;
  const y = owner.y + dy * offset;
  const id = newId(world, 'pr');
  world.projectiles.push({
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
  });
  world.events.push({ type: 'attack', fighterId: owner.id, projectileId: id });
}

function resolveSlash(world: CombatWorld, caster: Fighter, angle: number): void {
  let hits = 0;
  for (const t of world.fighters) {
    if (t === caster || !isTargetable(t)) continue;
    if (inSector(caster.x, caster.y, SLASH_SKILL.range + t.radius, angle, SLASH_SKILL.arc, t.x, t.y)) {
      const knock = { dx: t.x - caster.x, dy: t.y - caster.y, speed: KNOCKBACK.slash };
      if (applyDamage(world, t, caster, SLASH_SKILL.damage, knock)) hits += 1;
    }
  }
  world.events.push({ type: 'slash', fighterId: caster.id, angle, hits });
}

/** Side effects of a player step that only the authoritative world performs. */
export interface PlayerStepEffects {
  slash(angle: number): void;
  fire(angle: number): void;
  event(e: CombatEvent): void;
}

/**
 * One player's step: starts actions (dash, slash wind-up, missile) and moves. Mutates `f`.
 *
 * `stepWorld` passes effects that spawn projectiles, resolve slashes and record events. Client-side
 * prediction passes `null`: the same code then changes only the player's own movement and cooldown state,
 * so a predicted step and the server's step move the player identically.
 */
export function applyPlayerStep(
  f: Fighter,
  input: PlayerInput,
  dt: number,
  t: number,
  map: ArenaMap,
  fx: PlayerStepEffects | null,
): void {
  f.facing = input.aimAngle;

  if (f.cast && t >= f.cast.endsAt) {
    const angle = f.cast.angle;
    f.cast = null;
    fx?.slash(angle);
  }

  if (input.dash && !f.dash && !f.cast && t >= f.dashReadyAt) {
    let dir = keysToWorldDir(input);
    if (dir.x === 0 && dir.y === 0) dir = { x: Math.cos(input.aimAngle), y: Math.sin(input.aimAngle) };
    f.dash = { dirX: dir.x, dirY: dir.y, endsAt: t + DASH.duration };
    f.dashReadyAt = t + DASH.cooldown;
    f.invulnerableUntil = Math.max(f.invulnerableUntil, t + DASH.iframes);
    fx?.event({ type: 'dash', fighterId: f.id });
  }

  if (input.skill && !f.cast && !f.dash && t >= f.skillReadyAt) {
    f.cast = { angle: input.aimAngle, endsAt: t + SLASH_SKILL.windup };
    f.skillReadyAt = t + SLASH_SKILL.cooldown;
    fx?.event({ type: 'cast', fighterId: f.id, angle: input.aimAngle, endsAt: f.cast.endsAt });
  }

  if (input.attack && !f.cast && !f.dash && t >= f.attackReadyAt) {
    f.attackReadyAt = t + BASIC_ATTACK.interval;
    fx?.fire(input.aimAngle);
  }

  if (f.dash) {
    const d = f.dash;
    const pos = moveWithCollision(
      map,
      f.x,
      f.y,
      d.dirX * DASH.speed * dt,
      d.dirY * DASH.speed * dt,
      f.radius,
    );
    f.x = pos.x;
    f.y = pos.y;
    // Leave the dash at normal top speed in the same direction (momentum), then normal movement takes over.
    f.vx = d.dirX * PLAYER_MOVEMENT.maxSpeed;
    f.vy = d.dirY * PLAYER_MOVEMENT.maxSpeed;
    if (t + dt >= d.endsAt) f.dash = null;
    return;
  }

  const staggered = t < (f.staggerUntil ?? -1);
  const config = staggered
    ? // the shove may be faster than walking: lift the speed cap while it bleeds off
      {
        ...PLAYER_MOVEMENT,
        maxSpeed: Math.max(KNOCKBACK.slash, KNOCKBACK.projectile),
        deceleration: KNOCKBACK.friction,
      }
    : f.cast
      ? { ...PLAYER_MOVEMENT, maxSpeed: PLAYER_MOVEMENT.maxSpeed * SLASH_SKILL.windupMoveFactor }
      : PLAYER_MOVEMENT;
  const next = stepMovement(f, staggered ? NO_KEYS : input, dt, map, config, f.radius);
  f.x = next.x;
  f.y = next.y;
  f.vx = next.vx;
  f.vy = next.vy;
}

function stepPlayer(world: CombatWorld, f: Fighter, input: PlayerInput, dt: number, map: ArenaMap): void {
  applyPlayerStep(f, input, dt, world.time, map, {
    slash: (angle) => resolveSlash(world, f, angle),
    fire: (angle) =>
      fireProjectile(world, f, angle, {
        speed: BASIC_ATTACK.projectileSpeed,
        radius: BASIC_ATTACK.projectileRadius,
        damage: BASIC_ATTACK.damage,
        lifetime: BASIC_ATTACK.projectileLifetime,
      }),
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
    if (p.kind !== 'player' || !isTargetable(p)) continue;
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
      const tHit = segmentCircleHit(x0, y0, x1, y1, f.x, f.y, f.radius + pr.radius);
      if (tHit !== null && tHit < hitT) {
        hitT = tHit;
        hit = f;
      }
    }
    if (hit) {
      pr.x = x0 + (x1 - x0) * hitT;
      pr.y = y0 + (y1 - y0) * hitT;
      applyDamage(world, hit, owner, pr.damage, { dx: pr.vx, dy: pr.vy, speed: KNOCKBACK.projectile });
      return 'hit';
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
