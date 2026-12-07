// Phase 6b: the four classes. Each skill of each class does what its card says; ultimates need charge;
// class changes wait for a respawn mid-fight; prediction moves the caster like the server does.

import { describe, expect, it } from 'vitest';
import { KITS, SLOW, ULT, type ClassId } from './classConfig';
import { SIM_DT, PLAYER_MOVEMENT } from './constants';
import { NO_INPUT, type PlayerInput } from './input';
import { createArenaMap, type ArenaMap } from './map';
import { resetForMatch } from './match';
import { parseInput } from './protocol';
import {
  applyPlayerStep,
  cloneWorld,
  createTrainingWorld,
  createWorld,
  findFighter,
  setClass,
  stepWorld,
  type CombatEvent,
  type CombatWorld,
  type FighterSpec,
  type InputsById,
} from './world';

function openMap(size = 30, blocked: Array<[number, number]> = []): ArenaMap {
  const b = new Uint8Array(size * size);
  for (const [x, y] of blocked) b[y * size + x] = 1;
  return {
    width: size,
    height: size,
    blocked: b,
    obstacles: [],
    spawns: [
      { x: 3.5, y: 3.5 },
      { x: 25.5, y: 25.5 },
    ],
  };
}
const input = (p: Partial<PlayerInput>): PlayerInput => ({ ...NO_INPUT, ...p });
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
const hero = (classId: ClassId, x = 10.5, y = 10.5): FighterSpec => ({
  id: 'p1',
  kind: 'player',
  x,
  y,
  classId,
});
const foe = (id: string, x: number, y: number): FighterSpec => ({
  id,
  kind: 'player',
  x,
  y,
  classId: 'knight',
});
const get = (w: CombatWorld, id: string) => findFighter(w, id)!;
const hitsOn = (events: CombatEvent[], id: string) =>
  events.filter((e): e is Extract<CombatEvent, { type: 'hit' }> => e.type === 'hit' && e.targetId === id);
const damageOn = (events: CombatEvent[], id: string) => hitsOn(events, id).reduce((s, e) => s + e.damage, 0);
const fullUlt = (w: CombatWorld) => {
  get(w, 'p1').ult = ULT.max;
};

describe('class stats', () => {
  it('each class starts with its own max HP', () => {
    for (const c of ['knight', 'ranger', 'mage', 'rogue'] as const) {
      const w = createWorld([hero(c)]);
      expect(get(w, 'p1').maxHp).toBe(KITS[c].maxHp);
      expect(get(w, 'p1').hp).toBe(KITS[c].maxHp);
    }
    expect(KITS.knight.maxHp).toBeGreaterThan(KITS.mage.maxHp);
  });

  it('walking speed follows the class (rogue fastest, knight slower)', () => {
    const speed = (c: ClassId) => {
      const map = openMap();
      const w = createWorld([hero(c)]);
      run(w, map, 1, { p1: input({ right: true }) });
      return Math.hypot(get(w, 'p1').vx, get(w, 'p1').vy);
    };
    expect(speed('rogue')).toBeCloseTo(PLAYER_MOVEMENT.maxSpeed * KITS.rogue.speedFactor, 5);
    expect(speed('knight')).toBeCloseTo(PLAYER_MOVEMENT.maxSpeed * KITS.knight.speedFactor, 5);
  });
});

describe('騎士 knight', () => {
  it('LMB sword: hits in front within reach, not behind', () => {
    const map = openMap();
    const w = createWorld([hero('knight'), foe('front', 11.7, 10.5), foe('back', 9.3, 10.5)]);
    const ev = run(w, map, 0.1, { p1: input({ attack: true, aimAngle: 0 }) });
    expect(damageOn(ev, 'front')).toBe(14);
    expect(damageOn(ev, 'back')).toBe(0);
    expect(ev.some((e) => e.type === 'slash' && e.skill === 'knight.sword')).toBe(true);
  });

  it('Q whirlwind: after a short wind-up, hits everyone around', () => {
    const map = openMap();
    const w = createWorld([hero('knight'), foe('a', 11.8, 10.5), foe('b', 9.2, 10.5), foe('far', 13, 10.5)]);
    const early = run(w, map, 0.1, { p1: input({ skill: true }) });
    expect(hitsOn(early, 'a')).toHaveLength(0); // still winding up
    const ev = run(w, map, 0.2);
    expect(damageOn(ev, 'a')).toBe(22);
    expect(damageOn(ev, 'b')).toBe(22);
    expect(damageOn(ev, 'far')).toBe(0);
  });

  it('E shield bash: charges along the aim, hits a fighter in the way once and shoves them', () => {
    const map = openMap();
    const w = createWorld([hero('knight'), foe('t', 13, 10.5)]);
    const ev = run(w, map, 0.6, (world) => ({ p1: input({ ability: world.time < 0.05, aimAngle: 0 }) }));
    expect(get(w, 'p1').x).toBeGreaterThan(14); // ~5 tiles
    expect(hitsOn(ev, 't')).toHaveLength(1);
    expect(hitsOn(ev, 't')[0]!.damage).toBe(16);
    expect(get(w, 't').x).toBeGreaterThan(13.5);
    expect(get(w, 'p1').abilityReadyAt).toBeGreaterThan(5);
  });

  it('R quake: needs a full charge, then a long line hits far along the aim but not beside it', () => {
    const map = openMap();
    const w = createWorld([hero('knight'), foe('line', 15.5, 10.5), foe('side', 13, 12.5)]);
    get(w, 'p1').ult = ULT.max - 20;
    const none = run(w, map, 0.7, { p1: input({ ult: true, aimAngle: 0 }) });
    expect(none.some((e) => e.type === 'cast')).toBe(false);
    fullUlt(w);
    const ev = run(w, map, 0.7, { p1: input({ ult: true, aimAngle: 0 }) });
    expect(damageOn(ev, 'line')).toBe(45);
    expect(damageOn(ev, 'side')).toBe(0);
    expect(get(w, 'p1').ult).toBeLessThan(5); // spent; its own damage doesn't refill it
  });

  it('Space shoulder charge damages whoever it runs into', () => {
    const map = openMap();
    const w = createWorld([hero('knight'), foe('t', 12.5, 10.5)]);
    const ev = run(w, map, 0.3, (world) => ({
      p1: input({ dash: world.time < 0.05, right: true, down: true }),
    }));
    // right+down on screen = world +x
    expect(damageOn(ev, 't')).toBe(KITS.knight.dash.hit!.damage);
  });
});

describe('遊俠 ranger', () => {
  it('LMB arrows deal 9', () => {
    const map = openMap();
    const w = createWorld([hero('ranger'), foe('t', 14.5, 10.5)]);
    const ev = run(w, map, 0.4, { p1: input({ attack: true, aimAngle: 0 }) });
    expect(hitsOn(ev, 't')[0]?.damage).toBe(9);
    expect(ev.find((e) => e.type === 'attack')).toMatchObject({ skill: 'ranger.arrow' });
  });

  it('Q piercing shot goes through the first target and hits the one behind', () => {
    const map = openMap();
    const w = createWorld([hero('ranger'), foe('a', 13, 10.5), foe('b', 16, 10.5)]);
    const ev = run(w, map, 0.8, (world) => ({ p1: input({ skill: world.time < 0.05, aimAngle: 0 }) }));
    expect(damageOn(ev, 'a')).toBe(24);
    expect(damageOn(ev, 'b')).toBe(24);
  });

  it('E arrow rain lands at the aimed distance after its delay', () => {
    const map = openMap();
    const w = createWorld([hero('ranger'), foe('t', 16.5, 10.5)]);
    const start = run(w, map, 0.05, { p1: input({ ability: true, aimAngle: 0, aimDist: 6 }) });
    const zone = start.find((e) => e.type === 'zone');
    expect(zone).toMatchObject({ skill: 'ranger.rain', x: 16.5 });
    const before = run(w, map, 0.45);
    expect(hitsOn(before, 't')).toHaveLength(0);
    const after = run(w, map, 0.2);
    expect(damageOn(after, 't')).toBe(26);
  });

  it('the aimed point is capped at the skill range', () => {
    const map = openMap();
    const w = createWorld([hero('ranger')]);
    const ev = run(w, map, 0.05, { p1: input({ ability: true, aimAngle: 0, aimDist: 50 }) });
    const zone = ev.find((e) => e.type === 'zone') as Extract<CombatEvent, { type: 'zone' }>;
    expect(zone.x).toBeCloseTo(10.5 + 8, 5); // ranger.rain maxRange
  });

  it('R frenzy: basic attacks fire three arrows, faster, for a few seconds', () => {
    const map = openMap();
    const normal = createWorld([hero('ranger')]);
    const n = run(normal, map, 1, { p1: input({ attack: true }) }).filter((e) => e.type === 'attack').length;
    const w = createWorld([hero('ranger')]);
    fullUlt(w);
    run(w, map, 0.05, { p1: input({ ult: true }) });
    const f = run(w, map, 1, { p1: input({ attack: true }) }).filter((e) => e.type === 'attack').length;
    expect(f).toBeGreaterThanOrEqual(n * 3 * 1.5); // 3 arrows a shot, 2.5× the rate (discrete steps)
  });

  it('Space back-flip leaps away from the aim when no direction is held', () => {
    const map = openMap();
    const w = createWorld([hero('ranger')]);
    run(w, map, 0.3, (world) => ({ p1: input({ dash: world.time < 0.05, aimAngle: 0 }) }));
    expect(get(w, 'p1').x).toBeLessThan(10.5 - 3);
  });
});

describe('法師 mage', () => {
  it('Q blink teleports up to its range toward the aim', () => {
    const map = openMap();
    const w = createWorld([hero('mage')]);
    const ev = run(w, map, 0.05, { p1: input({ skill: true, aimAngle: 0 }) });
    expect(get(w, 'p1').x).toBeCloseTo(15, 1);
    expect(ev.find((e) => e.type === 'blink')).toMatchObject({ skill: 'mage.blink', fromX: 10.5 });
  });

  it('Q blink stops at a wall instead of passing through it', () => {
    const map = openMap(30, [[13, 10]]);
    const w = createWorld([hero('mage')]);
    run(w, map, 0.05, { p1: input({ skill: true, aimAngle: 0 }) });
    expect(get(w, 'p1').x).toBeLessThan(13);
  });

  it('E frost ring damages and slows everyone around', () => {
    const map = openMap();
    const w = createWorld([hero('mage'), foe('t', 12, 10.5)]);
    const ev = run(w, map, 0.3, { p1: input({ ability: true }) });
    expect(damageOn(ev, 't')).toBe(16);
    expect(get(w, 't').slowUntil).toBeGreaterThan(w.time);
    run(w, map, 0.5, { t: input({ down: true }) });
    expect(Math.hypot(get(w, 't').vx, get(w, 't').vy)).toBeCloseTo(
      PLAYER_MOVEMENT.maxSpeed * KITS.knight.speedFactor * SLOW.factor,
      4,
    );
  });

  it('R meteor crashes down on the aimed point after a second', () => {
    const map = openMap();
    const w = createWorld([hero('mage'), foe('t', 17.5, 10.5)]);
    fullUlt(w);
    run(w, map, 0.05, { p1: input({ ult: true, aimAngle: 0, aimDist: 7 }) });
    expect(hitsOn(run(w, map, 0.85), 't')).toHaveLength(0);
    expect(damageOn(run(w, map, 0.2), 't')).toBe(55);
  });

  it('Space glide: a very fast, short slide', () => {
    const map = openMap();
    const w = createWorld([hero('mage')]);
    run(w, map, 0.15, (world) => ({ p1: input({ dash: world.time < 0.02, aimAngle: 0 }) }));
    expect(get(w, 'p1').x - 10.5).toBeGreaterThan(3);
  });
});

describe('盜賊 rogue', () => {
  it('Q shadow step lands behind the enemy near the aimed point and empowers the next dagger', () => {
    const map = openMap();
    const w = createWorld([hero('rogue'), foe('t', 15.5, 10.5)]);
    get(w, 't').facing = Math.PI; // facing the rogue
    run(w, map, 0.05, { p1: input({ skill: true, aimAngle: 0, aimDist: 5 }) });
    const p = get(w, 'p1');
    expect(p.x).toBeGreaterThan(15.5); // behind = the far side
    const ev = run(w, map, 0.1, (world) => ({
      p1: input({
        attack: true,
        aimAngle: Math.atan2(get(world, 't').y - get(world, 'p1').y, get(world, 't').x - get(world, 'p1').x),
      }),
    }));
    expect(hitsOn(ev, 't')[0]?.damage).toBe(22); // 11 × 2
  });

  it('Q shadow step with nobody near blinks a short way', () => {
    const map = openMap();
    const w = createWorld([hero('rogue')]);
    run(w, map, 0.05, { p1: input({ skill: true, aimAngle: 0 }) });
    expect(get(w, 'p1').x).toBeCloseTo(14.5, 1);
  });

  it('E knife fan throws five knives', () => {
    const map = openMap();
    const w = createWorld([hero('rogue')]);
    const ev = run(w, map, 0.05, { p1: input({ ability: true }) });
    expect(ev.filter((e) => e.type === 'attack' && e.skill === 'rogue.fan')).toHaveLength(5);
  });

  it('R blade storm keeps cutting everyone close for its duration', () => {
    const map = openMap();
    const w = createWorld([hero('rogue'), foe('t', 11.5, 10.5)]);
    fullUlt(w);
    const ev = run(w, map, 1.7, { p1: input({ ult: true }) });
    expect(damageOn(ev, 't')).toBeGreaterThanOrEqual(8 * 8);
    expect(damageOn(ev, 't')).toBeLessThanOrEqual(8 * 11);
  });

  it('Space shadow dash: stealthed afterwards, turrets ignore you, attacking reveals you', () => {
    const map = openMap();
    const w = createWorld([hero('rogue'), { id: 'tur', kind: 'turret', x: 14.5, y: 10.5 }]);
    run(w, map, 0.25, (world) => ({ p1: input({ dash: world.time < 0.02, aimAngle: 0 }) }));
    const p = get(w, 'p1');
    expect(p.stealthUntil).toBeGreaterThan(w.time);
    const quiet = run(w, map, 0.5);
    expect(quiet.some((e) => e.type === 'attack' && e.fighterId === 'tur')).toBe(false);
    run(w, map, 0.05, { p1: input({ attack: true, aimAngle: Math.PI }) });
    expect(get(w, 'p1').stealthUntil).toBeLessThanOrEqual(w.time);
  });
});

describe('ultimate charge', () => {
  it('fills from damage dealt and slowly over time', () => {
    const map = openMap();
    const w = createWorld([hero('ranger'), foe('t', 13.5, 10.5)]);
    const ev = run(w, map, 1, { p1: input({ attack: true, aimAngle: 0 }) });
    const dealt = damageOn(ev, 't');
    expect(dealt).toBeGreaterThan(0);
    expect(get(w, 'p1').ult).toBeCloseTo(dealt * ULT.perDamage + ULT.perSecond * 1, 3);
    expect(get(w, 't').ult).toBeCloseTo(ULT.perSecond * 1, 3);
  });
});

describe('training ground', () => {
  it('charges the ultimate fast enough to try it, and only offline training does', () => {
    const map = createArenaMap();
    const w = createTrainingWorld(map, 'p1');
    run(w, map, 1);
    expect(get(w, 'p1').ult).toBeCloseTo(ULT.perSecond * ULT.trainingRate, 3);
    const online = createWorld([hero('mage')]);
    expect(online.fighters[0]!.ultRate).toBeUndefined();
  });
});

describe('choosing a class', () => {
  it('now: switches straight away with full HP for the new class', () => {
    const w = createWorld([hero('mage')]);
    setClass(w, 'p1', 'knight', true);
    expect(get(w, 'p1')).toMatchObject({ classId: 'knight', hp: 130, maxHp: 130, nextClassId: null });
    expect(w.events).toContainEqual({ type: 'classChange', fighterId: 'p1', classId: 'knight' });
  });

  it('mid-fight: waits for the next respawn', () => {
    const map = openMap();
    const w = createWorld([hero('mage'), foe('k', 11.5, 10.5)]);
    setClass(w, 'p1', 'rogue', false);
    expect(get(w, 'p1').classId).toBe('mage');
    get(w, 'p1').hp = 5;
    run(w, map, 4, (world) => ({ k: input({ attack: world.time < 0.5, aimAngle: Math.PI }) }));
    expect(get(w, 'p1').deaths).toBe(1);
    expect(get(w, 'p1')).toMatchObject({ classId: 'rogue', alive: true, hp: KITS.rogue.maxHp });
  });

  it('a pick made during a match takes over at the next match start', () => {
    const map = openMap();
    const w = createWorld([hero('mage')]);
    setClass(w, 'p1', 'ranger', false);
    resetForMatch(w, map);
    expect(get(w, 'p1')).toMatchObject({ classId: 'ranger', hp: KITS.ranger.maxHp, ult: 0 });
  });
});

describe('prediction and network', () => {
  it('blink and dashes move the predicted player exactly like the server', () => {
    const map = openMap(30, [[14, 12]]);
    for (const c of ['knight', 'ranger', 'mage', 'rogue'] as const) {
      const w = createWorld([hero(c)]);
      const predicted = cloneWorld(w).fighters[0]!;
      const script = (i: number) =>
        input({
          skill: i === 2 && c === 'mage',
          dash: i === 20,
          ability: i === 40 && c === 'knight',
          right: i > 10,
          aimAngle: 0.4,
        });
      for (let i = 0; i < 90; i++) {
        stepWorld(w, { p1: script(i) }, SIM_DT, map);
        applyPlayerStep(predicted, script(i), SIM_DT, w.time, map, null);
        expect(predicted.x, `${c} step ${i}`).toBeCloseTo(get(w, 'p1').x, 9);
        expect(predicted.y, `${c} step ${i}`).toBeCloseTo(get(w, 'p1').y, 9);
      }
    }
  });

  it('worlds with every kind of skill in flight stay JSON-safe', () => {
    const map = openMap();
    const w = createWorld([hero('ranger'), foe('t', 14, 10.5)]);
    fullUlt(w);
    run(w, map, 0.2, { p1: input({ ability: true, ult: true, skill: true, attack: true, aimAngle: 0 }) });
    expect(cloneWorld(w)).toEqual(w);
  });

  it('parseInput accepts E, R and aim distance and rejects bad values', () => {
    const base = {
      seq: 1,
      aimAngle: 0,
      up: false,
      down: false,
      left: false,
      right: false,
      attack: false,
      skill: false,
      dash: false,
    };
    expect(parseInput({ ...base, ability: true, ult: true, aimDist: 5 })).toMatchObject({
      ability: true,
      ult: true,
      aimDist: 5,
    });
    expect(parseInput(base)).toMatchObject({ ability: false, ult: false });
    expect(parseInput({ ...base, aimDist: 999 })!.aimDist).toBe(20);
    expect(parseInput({ ...base, ability: 'yes' })).toBeNull();
    expect(parseInput({ ...base, aimDist: -1 })).toBeNull();
    expect(parseInput({ ...base, aimDist: Number.NaN })).toBeNull();
  });
});
