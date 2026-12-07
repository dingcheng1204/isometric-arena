// Phase 5 acceptance over real sockets: 8 bot clients finish a (short) match on a running server, and every
// one of them gets the same results, which match the kill/death events it received.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MAX_PLAYERS } from '@arena/shared';
import { startGameServer, type GameServer } from '../server';
import { SocketBot } from './client';

let server: GameServer;

beforeAll(async () => {
  server = await startGameServer({
    port: 0,
    host: '127.0.0.1',
    version: 'test',
    matchTimings: { countdown: 0.5, playing: 6, results: 1 },
  });
});

afterAll(async () => {
  await server.close();
});

describe('socket bots', () => {
  it('8 bots finish a match together; all see the same results, matching the events they received', async () => {
    const url = `ws://127.0.0.1:${server.port}/play`;
    const bots = Array.from(
      { length: MAX_PLAYERS },
      (_, i) => new SocketBot({ url, name: `Bot${i + 1}`, room: 'bot-match', seed: 50 + i }),
    );
    const outcomes = await Promise.all(bots.map((b) => b.play(20_000)));

    const results = outcomes[0]!.results;
    expect(results).toHaveLength(MAX_PLAYERS);
    expect(new Set(results.map((r) => r.playerId))).toEqual(new Set(outcomes.map((o) => o.playerId)));
    for (const o of outcomes) {
      expect(o.results).toEqual(results);
      for (const r of results) {
        const seen = o.tally[r.playerId] ?? { kills: 0, deaths: 0, damage: 0 };
        expect({ kills: r.kills, deaths: r.deaths, damage: r.damage }).toEqual(seen);
      }
    }
    // Ranks are in order.
    expect(results.map((r) => r.rank)).toEqual([...results.map((r) => r.rank)].sort((a, b) => a - b));
  }, 30_000);
});
