import { describe, expect, it } from 'vitest';
import { MATCH } from './constants';
import { SPAWN_PROTECTION_SECONDS } from './combatConfig';
import type { ArenaMap } from './map';
import {
  createMatch,
  matchActionsAllowed,
  rankPlayers,
  resetForMatch,
  stepMatch,
  type MatchState,
} from './match';
import { createWorld, findFighter, type CombatWorld, type Fighter } from './world';

const T = { countdown: 5, playing: 300, results: 12 };

function drive(m: MatchState, steps: Array<[time: number, present: number]>) {
  return steps.map(([time, present]) => stepMatch(m, present, time, T));
}

describe('match phases', () => {
  it('waits for two present players, counts down, plays the timer, shows results, then starts again', () => {
    const m = createMatch();
    expect(m).toEqual({ phase: 'waiting', phaseEndsAt: -1, number: 0, results: null });
    expect(drive(m, [[1, 1]])).toEqual([null]);
    expect(stepMatch(m, 2, 10, T)).toBe('countdown');
    expect(m).toMatchObject({ phase: 'countdown', phaseEndsAt: 15 });
    expect(stepMatch(m, 2, 14.9, T)).toBeNull();
    expect(stepMatch(m, 2, 15, T)).toBe('start');
    expect(m).toMatchObject({ phase: 'playing', phaseEndsAt: 315, number: 1 });
    // The timer runs even if players drop to one.
    expect(stepMatch(m, 1, 200, T)).toBeNull();
    expect(stepMatch(m, 1, 315, T)).toBe('end');
    expect(m).toMatchObject({ phase: 'results', phaseEndsAt: 327 });
    expect(stepMatch(m, 3, 327, T)).toBe('next');
    expect(m).toMatchObject({ phase: 'countdown', phaseEndsAt: 332, results: null });
    expect(stepMatch(m, 3, 332, T)).toBe('start');
    expect(m.number).toBe(2);
  });

  it('a countdown with fewer than two players goes back to waiting; results with one player too', () => {
    const m = createMatch();
    stepMatch(m, 2, 0, T);
    expect(stepMatch(m, 1, 2, T)).toBe('cancel');
    expect(m).toMatchObject({ phase: 'waiting', phaseEndsAt: -1 });
    stepMatch(m, 2, 3, T);
    stepMatch(m, 2, 8, T);
    stepMatch(m, 2, 308, T);
    expect(stepMatch(m, 1, 320, T)).toBe('next');
    expect(m.phase).toBe('waiting');
  });

  it('players may act while waiting (free practice) and while playing, not in the countdown or results', () => {
    const at = (phase: MatchState['phase']) => matchActionsAllowed({ ...createMatch(), phase });
    expect([at('waiting'), at('countdown'), at('playing'), at('results')]).toEqual([
      true,
      false,
      true,
      false,
    ]);
    expect(MATCH).toMatchObject({
      minPlayers: 2,
      countdownSeconds: 5,
      matchSeconds: 300,
      resultsSeconds: 12,
    });
  });
});

describe('rankPlayers', () => {
  const row = (
    playerId: string,
    kills: number,
    deaths: number,
    damage: number,
    name = playerId.toUpperCase(),
  ) => ({
    playerId,
    name,
    kills,
    deaths,
    damage,
  });

  it('ranks by kills, then fewer deaths, then damage; equal stats share a rank', () => {
    const ranked = rankPlayers([
      row('a', 3, 2, 300),
      row('b', 5, 4, 500),
      row('c', 3, 1, 200),
      row('d', 3, 2, 300),
      row('e', 0, 0, 0),
    ]);
    expect(ranked.map((r) => [r.playerId, r.rank])).toEqual([
      ['b', 1],
      ['c', 2],
      ['a', 3],
      ['d', 3],
      ['e', 5],
    ]);
  });
});

describe('resetForMatch', () => {
  const map = {
    width: 30,
    height: 30,
    spawns: [1, 2, 3].map((i) => ({ x: i * 5 + 0.5, y: 3.5 })),
  } as ArenaMap;

  function playedWorld(): CombatWorld {
    const w = createWorld([
      { id: 'p1', kind: 'player', x: 20, y: 20 },
      { id: 'p2', kind: 'player', x: 21, y: 20 },
      { id: 'd', kind: 'dummy', x: 9.5, y: 9.5 },
    ]);
    w.time = 100;
    const [p1, p2, d] = w.fighters as [Fighter, Fighter, Fighter];
    Object.assign(p1, { kills: 4, deaths: 1, damageDealt: 90, hp: 12, attackReadyAt: 101, vx: 3 });
    Object.assign(p2, { alive: false, hp: 0, respawnAt: 102, deaths: 4, cast: { angle: 0, endsAt: 101 } });
    Object.assign(d, { hp: 10 });
    w.projectiles.push({
      id: 'pr1',
      ownerId: 'p1',
      x: 1,
      y: 1,
      prevX: 1,
      prevY: 1,
      vx: 1,
      vy: 0,
      radius: 0.1,
      damage: 10,
      expiresAt: 103,
    });
    return w;
  }

  it('zeroes every player’s stats, heals, moves them to distinct spawns (join order) and clears projectiles', () => {
    const w = playedWorld();
    resetForMatch(w, map);
    const p1 = findFighter(w, 'p1')!;
    const p2 = findFighter(w, 'p2')!;
    for (const p of [p1, p2]) {
      expect(p).toMatchObject({
        kills: 0,
        deaths: 0,
        damageDealt: 0,
        hp: p.maxHp,
        alive: true,
        respawnAt: -1,
      });
      expect(p).toMatchObject({
        vx: 0,
        vy: 0,
        cast: null,
        dash: null,
        attackReadyAt: 100,
        skillReadyAt: 100,
      });
      expect(p.invulnerableUntil).toBe(100 + SPAWN_PROTECTION_SECONDS);
      expect([p.prevX, p.prevY]).toEqual([p.x, p.y]);
    }
    expect([p1.x, p1.y, p2.x, p2.y]).toEqual([5.5, 3.5, 10.5, 3.5]);
    expect(w.projectiles).toEqual([]);
    // Training dummies just heal.
    expect(findFighter(w, 'd')).toMatchObject({ hp: 100, x: 9.5, y: 9.5 });
  });

  it('wraps around the spawn list when there are more players than spawns', () => {
    const w = createWorld(['a', 'b', 'c', 'd'].map((id, i) => ({ id, kind: 'player' as const, x: i, y: i })));
    resetForMatch(w, map);
    expect(w.fighters.map((f) => f.x)).toEqual([5.5, 10.5, 15.5, 5.5]);
  });
});
