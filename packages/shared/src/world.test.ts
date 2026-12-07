import { describe, expect, it } from 'vitest';
import { resolveCircle } from './collision';
import {
  BASIC_ATTACK,
  DASH,
  FIGHTER,
  RESPAWN_SECONDS,
  SLASH_SKILL,
  SPAWN_PROTECTION_SECONDS,
  TURRET,
  KNOCKBACK,
} from './combatConfig';
import { SIM_DT } from './constants';
import { NO_INPUT, type PlayerInput } from './input';
import { createArenaMap, isBlocked, type ArenaMap } from './map';
import {
  applyDamage,
  cloneWorld,
  createTrainingWorld,
  createWorld,
  findFighter,
  pickRespawnPoint,
  setAway,
  stepWorld,
  type CombatEvent,
  type CombatWorld,
  type FighterSpec,
  type InputsById,
} from './world';

function openMap(size = 30, blocked: Array<[number, number]> = []): ArenaMap {
  const b = new Uint8Array(size * size);
  for (const [x, y] of blocked) b[y * size + x] = 1;
  return { width: size, height: size, blocked: b, obstacles: [], spawns: [] };
}

const input = (p: Partial<PlayerInput>): PlayerInput => ({ ...NO_INPUT, ...p });

/** Steps `seconds` worth of fixed steps, collecting every event. */
function run(
  world: CombatWorld,
  map: ArenaMap,
  seconds: number,
  inputs: InputsById | ((w: CombatWorld) => InputsById) = {},
): CombatEvent[] {
  const events: CombatEvent[] = [];
  const steps = Math.round(seconds / SIM_DT);
  for (let i = 0; i < steps; i++) {
    stepWorld(world, typeof inputs === 'function' ? inputs(world) : inputs, SIM_DT, map);
    events.push(...world.events);
  }
  return events;
}

const player = (x = 5.5, y = 5.5): FighterSpec => ({ id: 'p1', kind: 'player', x, y });
const dummy = (id: string, x: number, y: number): FighterSpec => ({ id, kind: 'dummy', x, y });
const get = (w: CombatWorld, id: string) => {
  const f = findFighter(w, id);
  if (!f) throw new Error(`no fighter ${id}`);
  return f;
};

describe('basic attack (projectile)', () => {
  it('hits a target in the aim direction for BASIC_ATTACK.damage, crediting the shooter', () => {
    const map = openMap();
    const w = createWorld([player(5.5, 5.5), dummy('d', 9.5, 5.5)]);
    const events = run(w, map, 0.5, { p1: input({ attack: true, aimAngle: 0 }) });
    const hits = events.filter((e) => e.type === 'hit');
    expect(hits.length).toBeGreaterThanOrEqual(1);
    expect(hits[0]).toMatchObject({ targetId: 'd', sourceId: 'p1', damage: BASIC_ATTACK.damage });
    expect(get(w, 'p1').damageDealt).toBe(BASIC_ATTACK.damage * hits.length);
  });

  it('respects the fire interval while the button is held', () => {
    const map = openMap();
    const w = createWorld([player()]);
    const events = run(w, map, 2, { p1: input({ attack: true, aimAngle: 0 }) });
    const shots = events.filter((e) => e.type === 'attack').length;
    // Shots at t = dt, then every interval: floor((2 - dt) / interval) + 1.
    expect(shots).toBe(Math.floor((2 - SIM_DT) / BASIC_ATTACK.interval + 1e-9) + 1);
  });

  it('never hits its own shooter and fizzles after its lifetime', () => {
    const map = openMap();
    const w = createWorld([player()]);
    const events = run(w, map, 0.05, { p1: input({ attack: true, aimAngle: 1.2 }) });
    expect(events.filter((e) => e.type === 'hit')).toHaveLength(0);
    const end = run(w, map, BASIC_ATTACK.projectileLifetime + 0.1).find((e) => e.type === 'projectileEnd');
    expect(end).toMatchObject({ reason: 'expired' });
    expect(w.projectiles).toHaveLength(0);
  });

  it('stops at walls (does not pass through a blocked tile)', () => {
    const map = openMap(30, [[8, 5]]);
    const w = createWorld([player(5.5, 5.5), dummy('d', 10.5, 5.5)]);
    const events = run(w, map, 0.6, (world) => ({ p1: input({ attack: world.tick === 0, aimAngle: 0 }) }));
    expect(events.find((e) => e.type === 'projectileEnd')).toMatchObject({ reason: 'wall' });
    expect(events.filter((e) => e.type === 'hit')).toHaveLength(0);
    expect(get(w, 'd').hp).toBe(FIGHTER.maxHp);
  });

  it('does not tunnel through a target even at a coarse server tick (30 Hz)', () => {
    const map = openMap();
    const w = createWorld([player(5.5, 5.5), dummy('d', 8.5, 5.5)]);
    let hits = 0;
    for (let i = 0; i < 30; i++) {
      stepWorld(w, { p1: input({ attack: i === 0, aimAngle: 0 }) }, 1 / 30, map);
      hits += w.events.filter((e) => e.type === 'hit').length;
    }
    expect(hits).toBe(1);
  });
});

describe('damage, death and respawn', () => {
  it('kills at 0 HP, credits the killer and respawns at home with full HP after RESPAWN_SECONDS', () => {
    const map = openMap();
    const w = createWorld([player(5.5, 5.5), dummy('d', 8.5, 5.5)]);
    const p = get(w, 'p1');
    const d = get(w, 'd');
    // Hold attack until the dummy dies.
    let deathTime = -1;
    let hits = 0;
    for (let i = 0; i < 600 && deathTime < 0; i++) {
      stepWorld(w, { p1: input({ attack: d.alive, aimAngle: 0 }) }, SIM_DT, map);
      hits += w.events.filter((e) => e.type === 'hit' && e.targetId === 'd').length;
      const death = w.events.find((e) => e.type === 'death');
      if (death) {
        expect(death).toMatchObject({ targetId: 'd', killerId: 'p1' });
        deathTime = w.time;
      }
    }
    expect(deathTime).toBeGreaterThan(0);
    expect(hits).toBe(FIGHTER.maxHp / BASIC_ATTACK.damage); // 100 HP / 10 per shot
    expect(p.kills).toBe(1);
    expect(d.deaths).toBe(1);
    expect(d.hp).toBe(0);

    const events = run(w, map, RESPAWN_SECONDS + 0.05);
    const respawn = events.find((e) => e.type === 'respawn');
    expect(respawn).toMatchObject({ fighterId: 'd' });
    expect(d.alive).toBe(true);
    expect(d.hp).toBe(FIGHTER.maxHp);
    expect(d.x).toBe(8.5);
    expect(d.y).toBe(5.5);
  });

  it('respawns exactly RESPAWN_SECONDS after death', () => {
    const map = openMap();
    const w = createWorld([player(), dummy('d', 9.5, 9.5)]);
    const d = get(w, 'd');
    applyDamage(w, d, get(w, 'p1'), 1000);
    expect(d.alive).toBe(false);
    expect(d.respawnAt).toBeCloseTo(RESPAWN_SECONDS, 12);
    run(w, map, RESPAWN_SECONDS - 0.05);
    expect(d.alive).toBe(false);
    run(w, map, 0.1);
    expect(d.alive).toBe(true);
    // Spawn protection: immune right after respawning.
    expect(applyDamage(w, d, get(w, 'p1'), 10)).toBe(false);
    run(w, map, SPAWN_PROTECTION_SECONDS + 0.02);
    expect(applyDamage(w, d, get(w, 'p1'), 10)).toBe(true);
  });

  it('a dead fighter cannot act or be hit', () => {
    const map = openMap();
    const w = createWorld([player(), dummy('d', 9.5, 5.5)]);
    const p = get(w, 'p1');
    applyDamage(w, p, get(w, 'd'), 1000);
    const events = run(w, map, 1, { p1: input({ attack: true, dash: true, skill: true, right: true }) });
    expect(events.filter((e) => e.type === 'attack' || e.type === 'dash' || e.type === 'cast')).toHaveLength(
      0,
    );
    expect(p.x).toBe(5.5);
    expect(applyDamage(w, p, undefined, 10)).toBe(false);
  });

  it('never takes HP below zero and reports actual damage dealt', () => {
    const w = createWorld([player(), dummy('d', 9.5, 5.5)]);
    const d = get(w, 'd');
    d.hp = 5;
    applyDamage(w, d, get(w, 'p1'), 25);
    expect(d.hp).toBe(0);
    expect(get(w, 'p1').damageDealt).toBe(5);
    expect(w.events.find((e) => e.type === 'hit')).toMatchObject({ damage: 5, hpAfter: 0 });
  });
});

describe('slash skill (Q)', () => {
  it('telegraphs, then hits targets inside the arc after the wind-up — and not outside it', () => {
    const map = openMap();
    const w = createWorld([
      player(10.5, 10.5),
      dummy('front', 11.7, 10.5), // in range, in arc
      dummy('side', 10.5, 11.7), // in range, 90° off aim → outside a 120° arc
      dummy('far', 13.5, 10.5), // in arc, out of range
    ]);
    const before = run(w, map, SLASH_SKILL.windup - 0.05, (world) => ({
      p1: input({ skill: world.tick === 0, aimAngle: 0 }),
    }));
    expect(before.find((e) => e.type === 'cast')).toMatchObject({ fighterId: 'p1', angle: 0 });
    expect(before.filter((e) => e.type === 'hit')).toHaveLength(0);

    const after = run(w, map, 0.1);
    const slash = after.find((e) => e.type === 'slash');
    expect(slash).toMatchObject({ hits: 1 });
    expect(get(w, 'front').hp).toBe(FIGHTER.maxHp - SLASH_SKILL.damage);
    expect(get(w, 'side').hp).toBe(FIGHTER.maxHp);
    expect(get(w, 'far').hp).toBe(FIGHTER.maxHp);
  });

  it('has a cooldown', () => {
    const map = openMap();
    const w = createWorld([player()]);
    const events = run(w, map, SLASH_SKILL.cooldown + 0.5, { p1: input({ skill: true }) });
    expect(events.filter((e) => e.type === 'cast')).toHaveLength(2);
  });

  it('slows movement during the wind-up', () => {
    const map = openMap();
    const w = createWorld([player()]);
    run(w, map, 1, { p1: input({ right: true }) });
    const fullSpeed = Math.hypot(get(w, 'p1').vx, get(w, 'p1').vy);
    run(w, map, 0.2, { p1: input({ right: true, skill: true }) });
    const castingSpeed = Math.hypot(get(w, 'p1').vx, get(w, 'p1').vy);
    expect(castingSpeed).toBeLessThan(fullSpeed * SLASH_SKILL.windupMoveFactor + 0.3);
  });
});

describe('dash (Space)', () => {
  it('moves ~speed × duration in the movement direction and has a cooldown', () => {
    const map = openMap();
    const w = createWorld([player(5.5, 5.5)]);
    const p = get(w, 'p1');
    // D+S is mostly world +x; use the key direction.
    const events = run(w, map, DASH.duration + 0.05, { p1: input({ dash: true, down: true, right: true }) });
    expect(events.filter((e) => e.type === 'dash')).toHaveLength(1);
    const travelled = Math.hypot(p.x - 5.5, p.y - 5.5);
    const expected = DASH.speed * DASH.duration;
    expect(travelled).toBeGreaterThan(expected * 0.85);
    expect(travelled).toBeLessThan(expected * 1.25);
    const more = run(w, map, DASH.cooldown - 0.3, { p1: input({ dash: true }) });
    expect(more.filter((e) => e.type === 'dash')).toHaveLength(0);
    const later = run(w, map, 0.4, { p1: input({ dash: true }) });
    expect(later.filter((e) => e.type === 'dash')).toHaveLength(1);
  });

  it('dashes toward the aim when no movement key is held', () => {
    const map = openMap();
    const w = createWorld([player(5.5, 5.5)]);
    run(w, map, 0.3, { p1: input({ dash: true, aimAngle: Math.PI / 2 }) });
    const p = get(w, 'p1');
    expect(p.y - 5.5).toBeGreaterThan(2);
    expect(Math.abs(p.x - 5.5)).toBeLessThan(1e-6);
  });

  it('stops at walls', () => {
    const map = openMap(30, [[7, 5]]);
    const w = createWorld([player(5.5, 5.5)]);
    run(w, map, 0.3, { p1: input({ dash: true, aimAngle: 0 }) });
    expect(get(w, 'p1').x).toBeLessThanOrEqual(7 - FIGHTER.radius + 1e-9);
  });

  it('gives i-frames: a projectile passes through a dashing target', () => {
    const map = openMap();
    const w = createWorld([player(5.5, 5.5), { id: 'p2', kind: 'player', x: 6.6, y: 5.5 }]);
    let hits = 0;
    for (let i = 0; i < 12; i++) {
      stepWorld(
        w,
        {
          p1: input({ attack: i === 0, aimAngle: 0 }),
          p2: input({ dash: i === 0, aimAngle: Math.PI / 2 }),
        },
        SIM_DT,
        map,
      );
      hits += w.events.filter((e) => e.type === 'hit').length;
    }
    expect(hits).toBe(0);
  });
});

describe('turret', () => {
  it('shoots the nearest player in range and can kill them', () => {
    const map = openMap();
    const w = createWorld([player(5.5, 5.5), { id: 't', kind: 'turret', x: 9.5, y: 5.5 }]);
    const events = run(w, map, 25);
    const hits = events.filter((e) => e.type === 'hit' && e.sourceId === 't');
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0]).toMatchObject({ targetId: 'p1', damage: TURRET.damage });
    expect(events.some((e) => e.type === 'death' && e.targetId === 'p1')).toBe(true);
  });

  it('ignores players out of range', () => {
    const map = openMap();
    const w = createWorld([player(2.5, 2.5), { id: 't', kind: 'turret', x: 2.5 + TURRET.range + 1, y: 2.5 }]);
    const events = run(w, map, 5);
    expect(events.filter((e) => e.type === 'attack')).toHaveLength(0);
  });
});

describe('patrolling dummy', () => {
  it('moves back and forth between its two points', () => {
    const map = openMap();
    const w = createWorld([
      { id: 'd', kind: 'dummy', x: 3.5, y: 6.5, patrol: { ax: 3.5, ay: 6.5, bx: 6.5, by: 6.5, speed: 2 } },
    ]);
    run(w, map, 1.5); // 3 tiles at 2 t/s → at b
    expect(get(w, 'd').x).toBeCloseTo(6.5, 1);
    run(w, map, 1.5); // back at a
    expect(get(w, 'd').x).toBeCloseTo(3.5, 1);
  });
});

describe('determinism and JSON safety', () => {
  it('same inputs give the same world, and a JSON round trip changes nothing', () => {
    const map = createArenaMap();
    const script = (w: CombatWorld): InputsById => ({
      p1: input({
        right: w.tick % 120 < 60,
        down: w.tick % 90 < 30,
        attack: w.tick % 7 < 3,
        skill: w.tick % 200 === 50,
        dash: w.tick % 150 === 10,
        aimAngle: (w.tick % 360) * (Math.PI / 180),
      }),
    });
    const a = createTrainingWorld(map);
    const b = cloneWorld(a);
    run(a, map, 8, script);
    run(b, map, 8, script);
    expect(b).toEqual(a);
    expect(JSON.parse(JSON.stringify(a))).toEqual(a);
  });
});

describe('training world', () => {
  it('puts every fighter and patrol point on a free tile of the real arena', () => {
    const map = createArenaMap();
    const w = createTrainingWorld(map);
    for (const f of w.fighters) {
      expect(isBlocked(map, Math.floor(f.x), Math.floor(f.y))).toBe(false);
      expect(resolveCircle(map, f.x, f.y, f.radius)).toEqual({ x: f.x, y: f.y });
      if (f.patrol) {
        for (const [x, y] of [
          [f.patrol.ax, f.patrol.ay],
          [f.patrol.bx, f.patrol.by],
        ] as const) {
          expect(resolveCircle(map, x, y, f.radius)).toEqual({ x, y });
        }
      }
    }
  });

  it('keeps the turret out of range of the spawn point', () => {
    const map = createArenaMap();
    const w = createTrainingWorld(map);
    const p = get(w, 'p1');
    const t = get(w, 'turret');
    expect(Math.hypot(t.x - p.x, t.y - p.y)).toBeGreaterThan(TURRET.range + 1);
  });
});

describe('player vs player (Phase 4)', () => {
  const pvp = (id: string, x: number, y: number): FighterSpec => ({ id, kind: 'player', x, y });
  /** Open map with the given spawn points. */
  function spawnMap(spawns: Array<[number, number]>): ArenaMap {
    return { ...openMap(), spawns: spawns.map(([x, y]) => ({ x, y })) };
  }

  it('players damage and kill each other; the server-side world credits the kill', () => {
    const map = openMap();
    const w = createWorld([pvp('a', 5.5, 5.5), pvp('b', 9.5, 5.5)]);
    run(w, map, 0.6); // past spawn protection
    for (let i = 0; i < 900 && get(w, 'b').alive; i++) {
      stepWorld(w, { a: input({ attack: true, aimAngle: 0 }) }, SIM_DT, map);
    }
    expect(get(w, 'b').alive).toBe(false);
    expect(get(w, 'a').kills).toBe(1);
    expect(get(w, 'b').deaths).toBe(1);
  });

  it('respawns a player at the spawn farthest from the other living players', () => {
    const map = spawnMap([
      [3.5, 3.5],
      [26.5, 3.5],
      [3.5, 26.5],
      [26.5, 26.5],
    ]);
    // b's home is (3.5,26.5). a camps near (3.5,3.5) and c near (26.5,26.5): the two free corners tie
    // (≈22 tiles from the nearest enemy each), and ties go to the lowest spawn index: (26.5,3.5).
    const w = createWorld([pvp('a', 4.5, 4.5), pvp('b', 3.5, 26.5), pvp('c', 25.5, 25.5)]);
    applyDamage(w, get(w, 'b'), get(w, 'a'), 1000);
    run(w, map, RESPAWN_SECONDS + 0.05);
    expect(get(w, 'b').alive).toBe(true);
    expect([get(w, 'b').x, get(w, 'b').y]).toEqual([26.5, 3.5]);
  });

  it('pickRespawnPoint maximises the distance to the nearest living, present enemy', () => {
    const map = spawnMap([
      [3.5, 3.5],
      [26.5, 3.5],
      [15.5, 15.5],
    ]);
    const w = createWorld([pvp('me', 1.5, 1.5), pvp('x', 4.5, 3.5), pvp('y', 25.5, 4.5)]);
    // Nearest-enemy distance: (3.5,3.5) ≈ 1, (26.5,3.5) ≈ 1.4, (15.5,15.5) ≈ 15 → the centre.
    expect(pickRespawnPoint(w, map, get(w, 'me'))).toEqual({ x: 15.5, y: 15.5 });
    // Dead and away players don't count.
    get(w, 'x').alive = false;
    setAway(w, 'y', true);
    expect(pickRespawnPoint(w, map, get(w, 'me'))).toEqual({ x: 1.5, y: 1.5 }); // home when alone
  });

  it('a player with no enemies around (offline training) respawns at home, as before', () => {
    const map = spawnMap([[26.5, 26.5]]);
    const w = createWorld([pvp('p1', 5.5, 5.5), dummy('d', 6.5, 5.5)]);
    applyDamage(w, get(w, 'p1'), get(w, 'd'), 1000);
    run(w, map, RESPAWN_SECONDS + 0.05);
    expect([get(w, 'p1').x, get(w, 'p1').y]).toEqual([5.5, 5.5]);
  });

  it('an away (disconnected) player takes no damage: projectiles and slashes pass, turrets ignore them', () => {
    const map = openMap();
    const w = createWorld([
      pvp('a', 5.5, 5.5),
      pvp('b', 8.5, 5.5),
      { id: 't', kind: 'turret', x: 10.5, y: 5.5 },
    ]);
    setAway(w, 'b', true);
    const events = run(w, map, 3.6, (world) => ({
      a: input({ attack: world.time > 0.6, aimAngle: 0, skill: world.time > 1.6 }),
    }));
    expect(get(w, 'b').hp).toBe(FIGHTER.maxHp);
    expect(events.some((e) => e.type === 'hit' && e.targetId === 'b')).toBe(false);
    // a's shots fly through b and hit the turret behind; the turret shoots a, not b.
    expect(events.some((e) => e.type === 'hit' && e.targetId === 't')).toBe(true);
    expect(events.some((e) => e.type === 'hit' && e.targetId === 'a' && e.sourceId === 't')).toBe(true);
    expect(applyDamage(w, get(w, 'b'), get(w, 'a'), 50)).toBe(false);

    setAway(w, 'b', false);
    expect(applyDamage(w, get(w, 'b'), get(w, 'a'), 50)).toBe(true);
  });

  it('a slash in range of an away player hits nothing', () => {
    const map = openMap();
    const w = createWorld([pvp('a', 5.5, 5.5), pvp('b', 6.5, 5.5)]);
    setAway(w, 'b', true);
    const events = run(w, map, 1, { a: input({ skill: true, aimAngle: 0 }) });
    expect(events.find((e) => e.type === 'slash')).toMatchObject({ fighterId: 'a', hits: 0 });
    setAway(w, 'b', false);
    run(w, map, SLASH_SKILL.cooldown);
    const again = run(w, map, 1, { a: input({ skill: true, aimAngle: 0 }) });
    expect(again.find((e) => e.type === 'slash')).toMatchObject({ hits: 1 });
  });

  it('an away flag survives a JSON round trip (the world stays JSON-safe)', () => {
    const w = createWorld([pvp('a', 5.5, 5.5)]);
    setAway(w, 'a', true);
    expect(cloneWorld(w)).toEqual(w);
    expect(get(cloneWorld(w), 'a').away).toBe(true);
  });
});

describe('knockback (Phase 6 game feel)', () => {
  const pvp = (id: string, x: number, y: number): FighterSpec => ({ id, kind: 'player', x, y });

  it('a slash shoves the target away from the attacker and their keys do nothing for a moment', () => {
    const map = openMap();
    const w = createWorld([pvp('a', 5.5, 5.5), pvp('b', 6.6, 5.5)]);
    run(w, map, SPAWN_PROTECTION_SECONDS + 0.05);
    const before = get(w, 'b').x;
    run(w, map, SLASH_SKILL.windup + 0.02, { a: input({ skill: true, aimAngle: 0 }) });
    expect(get(w, 'b').hp).toBe(FIGHTER.maxHp - SLASH_SKILL.damage);
    expect(get(w, 'b').staggerUntil).toBeGreaterThan(w.time);
    // For the stagger, b's attempt to walk back at a (screen up + left = world −x) does nothing: the shove wins.
    run(w, map, KNOCKBACK.seconds, { b: input({ up: true, left: true }) });
    expect(get(w, 'b').x - before).toBeGreaterThan(0.8);
  });

  it('a missile nudges the target along its flight', () => {
    const map = openMap();
    const w = createWorld([pvp('a', 5.5, 5.5), pvp('b', 8.5, 5.5)]);
    run(w, map, SPAWN_PROTECTION_SECONDS + 0.05);
    const before = get(w, 'b').x;
    for (let i = 0; i < 120 && get(w, 'b').hp === FIGHTER.maxHp; i++) {
      stepWorld(w, { a: input({ attack: true, aimAngle: 0 }) }, SIM_DT, map);
    }
    run(w, map, 0.3);
    expect(get(w, 'b').hp).toBeLessThan(FIGHTER.maxHp);
    expect(get(w, 'b').x - before).toBeGreaterThan(0.15);
  });

  it('training dummies are not knocked about (patrols stay on their line)', () => {
    const map = openMap();
    const w = createWorld([pvp('a', 5.5, 5.5), dummy('d', 6.6, 5.5)]);
    run(w, map, SPAWN_PROTECTION_SECONDS + 0.05);
    run(w, map, 0.6, { a: input({ skill: true, aimAngle: 0 }) });
    expect(get(w, 'd')).toMatchObject({ x: 6.6, y: 5.5 });
  });
});
