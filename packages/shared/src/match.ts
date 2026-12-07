// Match flow for a room: waiting → countdown → playing → results → (countdown | waiting) …
// Pure and JSON-safe like the world: the server owns a MatchState per room and sends it in every snapshot;
// clients only display it (and stop predicting while actions are frozen).

import { SPAWN_PROTECTION_SECONDS } from './combatConfig';
import { MATCH } from './constants';
import type { ArenaMap } from './map';
import { applyClass, type CombatWorld } from './world';

export type MatchPhase = 'waiting' | 'countdown' | 'playing' | 'results';

/** Seconds spent in each timed phase. */
export interface MatchTimings {
  countdown: number;
  playing: number;
  results: number;
}

export const DEFAULT_MATCH_TIMINGS: MatchTimings = {
  countdown: MATCH.countdownSeconds,
  playing: MATCH.matchSeconds,
  results: MATCH.resultsSeconds,
};

export interface RankRow {
  playerId: string;
  name: string;
  kills: number;
  deaths: number;
  damage: number;
  /** 1 = best; players with identical kills, deaths and damage share a rank. */
  rank: number;
}

export interface MatchState {
  phase: MatchPhase;
  /** World time the current phase ends, or -1 while waiting. */
  phaseEndsAt: number;
  /** Matches started in this room so far (the current one, while playing). */
  number: number;
  /** Final ranking of the match that just ended (results phase only). */
  results: RankRow[] | null;
}

/** What changed in a step: the room reacts to 'start' (reset the world) and 'end' (record results). */
export type MatchTransition = 'countdown' | 'cancel' | 'start' | 'end' | 'next';

export function createMatch(): MatchState {
  return { phase: 'waiting', phaseEndsAt: -1, number: 0, results: null };
}

/** Moving and fighting are allowed while waiting (free practice) and while playing; frozen otherwise. */
export function matchActionsAllowed(m: MatchState): boolean {
  return m.phase === 'waiting' || m.phase === 'playing';
}

/**
 * Advances the match at world time `time` with `present` players connected (away players don't count).
 * Mutates `m`; returns the transition that happened, if any.
 */
export function stepMatch(
  m: MatchState,
  present: number,
  time: number,
  t: MatchTimings,
): MatchTransition | null {
  const enough = present >= MATCH.minPlayers;
  switch (m.phase) {
    case 'waiting':
      if (!enough) return null;
      enter(m, 'countdown', time + t.countdown);
      return 'countdown';
    case 'countdown':
      if (!enough) {
        enter(m, 'waiting', -1);
        return 'cancel';
      }
      if (time < m.phaseEndsAt) return null;
      enter(m, 'playing', time + t.playing);
      m.number += 1;
      return 'start';
    case 'playing':
      if (time < m.phaseEndsAt) return null;
      enter(m, 'results', time + t.results);
      return 'end';
    case 'results':
      if (time < m.phaseEndsAt) return null;
      m.results = null;
      if (enough) enter(m, 'countdown', time + t.countdown);
      else enter(m, 'waiting', -1);
      return 'next';
  }
}

function enter(m: MatchState, phase: MatchPhase, endsAt: number): void {
  m.phase = phase;
  m.phaseEndsAt = endsAt;
}

/** Ranking: most kills, then fewest deaths, then most damage dealt. Identical stats share a rank. */
export function rankPlayers(rows: ReadonlyArray<Omit<RankRow, 'rank'>>): RankRow[] {
  const sorted = [...rows].sort(
    (a, b) =>
      b.kills - a.kills ||
      a.deaths - b.deaths ||
      b.damage - a.damage ||
      (a.name < b.name ? -1 : a.name > b.name ? 1 : 0) ||
      (a.playerId < b.playerId ? -1 : 1),
  );
  const out: RankRow[] = [];
  sorted.forEach((r, i) => {
    const prev = out[i - 1];
    const tie = prev && prev.kills === r.kills && prev.deaths === r.deaths && prev.damage === r.damage;
    out.push({ ...r, rank: tie ? prev.rank : i + 1 });
  });
  return out;
}

/**
 * Start of a match: every player gets zeroed stats, full health, ready cooldowns, a moment of spawn
 * protection and a spawn point of their own (in join order, wrapping if there are more players than spawns).
 * In-flight projectiles vanish; training dummies are healed in place.
 */
export function resetForMatch(world: CombatWorld, map: ArenaMap): void {
  const now = world.time;
  let i = 0;
  for (const f of world.fighters) {
    if (f.kind !== 'player') {
      f.hp = f.maxHp;
      f.alive = true;
      f.respawnAt = -1;
      continue;
    }
    const spawn = map.spawns[i % map.spawns.length] ?? { x: f.homeX, y: f.homeY };
    i += 1;
    // A class picked during the last match takes over now; then everyone starts fresh.
    if (f.nextClassId) applyClass(world, f, f.nextClassId);
    Object.assign(f, {
      x: spawn.x,
      y: spawn.y,
      prevX: spawn.x,
      prevY: spawn.y,
      vx: 0,
      vy: 0,
      hp: f.maxHp,
      alive: true,
      respawnAt: -1,
      attackReadyAt: now,
      skillReadyAt: now,
      abilityReadyAt: now,
      dashReadyAt: now,
      ult: 0,
      cast: null,
      dash: null,
      slowUntil: -1,
      stealthUntil: -1,
      rapidUntil: -1,
      stormUntil: -1,
      stormNextAt: -1,
      empoweredUntil: -1,
      invulnerableUntil: now + SPAWN_PROTECTION_SECONDS,
      staggerUntil: -1,
      lastHitAt: -1,
      kills: 0,
      deaths: 0,
      damageDealt: 0,
    });
  }
  world.projectiles = [];
  world.zones = [];
}
