import { describe, expect, it } from 'vitest';
import { createMatch, createWorld, type Fighter, type MatchState } from '@arena/shared';
import { MATCH_UI } from '../game/config/gameConfig';
import { formatClock, liveRanking, matchBanner } from './matchHud';

const at = (phase: MatchState['phase']): MatchState => ({ ...createMatch(), phase });

describe('match HUD text', () => {
  it('formats the clock as m:ss, rounding up and never below 0:00', () => {
    expect([
      formatClock(300),
      formatClock(245),
      formatClock(59.2),
      formatClock(0.4),
      formatClock(-3),
    ]).toEqual(['5:00', '4:05', '1:00', '0:01', '0:00']);
  });

  it('shows waiting with the player count, the countdown number, the clock (urgent at the end), results', () => {
    expect(matchBanner(at('waiting'), 0, 1)).toEqual({
      text: 'Waiting for players (1/2) — free practice',
      kind: 'waiting',
      urgent: false,
    });
    expect(matchBanner(at('countdown'), 2.3, 2).text).toBe('3');
    expect(matchBanner(at('countdown'), 0.01, 2).text).toBe('1');
    expect(matchBanner(at('playing'), 125, 2)).toEqual({ text: '2:05', kind: 'clock', urgent: false });
    expect(matchBanner(at('playing'), MATCH_UI.urgentSeconds, 2).urgent).toBe(true);
    expect(matchBanner(at('results'), 9, 2).kind).toBe('results');
  });

  it('ranks the players in the room by name, ignoring dummies', () => {
    const w = createWorld([
      { id: 'p1', kind: 'player', x: 1, y: 1 },
      { id: 'p2', kind: 'player', x: 2, y: 2 },
      { id: 'dummy-still', kind: 'dummy', x: 3, y: 3 },
    ]);
    const [p1, p2] = w.fighters as [Fighter, Fighter];
    Object.assign(p2, { kills: 2, damageDealt: 50 });
    Object.assign(p1, { kills: 1, deaths: 1 });
    expect(liveRanking(w.fighters, { p1: 'Ann', p2: 'Bob' }).map((r) => [r.rank, r.name, r.kills])).toEqual([
      [1, 'Bob', 2],
      [2, 'Ann', 1],
    ]);
  });
});
