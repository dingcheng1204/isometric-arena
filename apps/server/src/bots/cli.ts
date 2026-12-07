// Load test: N private rooms × 8 bot players each play one match against a game server, then report each
// room's ranking, whether the results match the events, and the server's tick times while they played.
//
//   npm run bots -w @arena/server -- --url ws://localhost:8787/play --rooms 4 --match 30
//   npm run bots -w @arena/server -- --url wss://<host>/play --origin https://isometric-arena.vercel.app
//
// Options: --url (required) --rooms 1 --players 8 --match 60 (seconds, 30–600) --origin <browser origin>

import { parseArgs } from 'node:util';
import { MATCH, MAX_PLAYERS } from '@arena/shared';
import { SocketBot, type BotOutcome } from './client';

const { values } = parseArgs({
  options: {
    url: { type: 'string' },
    rooms: { type: 'string', default: '1' },
    players: { type: 'string', default: String(MAX_PLAYERS) },
    match: { type: 'string', default: '60' },
    origin: { type: 'string' },
  },
});

if (!values.url) {
  console.error('usage: bots --url ws(s)://host/play [--rooms N] [--players 8] [--match 60] [--origin URL]');
  process.exit(2);
}
const url = values.url;
const rooms = Number(values.rooms);
const players = Math.min(MAX_PLAYERS, Number(values.players));
const matchSeconds = Math.min(MATCH.maxCustomSeconds, Math.max(MATCH.minCustomSeconds, Number(values.match)));
const health = new URL(url);
health.protocol = health.protocol === 'wss:' ? 'https:' : 'http:';
health.pathname = '/healthz';

const stamp = Date.now().toString(36);
console.log(`${rooms} room(s) × ${players} bots, ${matchSeconds} s matches → ${url}`);

// Sample the server's tick timing while the bots play.
const samples: Array<{ avgMs: number; maxMs: number; players: number }> = [];
const sampler = setInterval(async () => {
  try {
    const h = (await (await fetch(health)).json()) as {
      players: number;
      tick?: { avgMs: number; maxMs: number };
    };
    if (h.tick && h.tick.avgMs > 0) samples.push({ ...h.tick, players: h.players });
  } catch {
    /* server busy or asleep: skip this sample */
  }
}, 5_000);

let failures = 0;
const timeoutMs = (matchSeconds + 120) * 1000;
await Promise.all(
  Array.from({ length: rooms }, async (_, r) => {
    const room = `load-${stamp}-${r}`.slice(0, 24);
    const bots = Array.from(
      { length: players },
      (_, i) =>
        new SocketBot({
          url,
          name: `Bot${r + 1}-${i + 1}`,
          room,
          matchSeconds,
          seed: r * 100 + i,
          ...(values.origin ? { origin: values.origin } : {}),
        }),
    );
    try {
      const outcomes = await Promise.all(bots.map((b) => b.play(timeoutMs)));
      const ok = consistent(outcomes);
      if (!ok) failures += 1;
      console.log(`\nroom ${room}: results ${ok ? 'match the events ✓' : 'DO NOT match the events ✗'}`);
      for (const row of outcomes[0]!.results) {
        console.log(
          `  #${row.rank} ${row.name.padEnd(10)} K ${row.kills}  D ${row.deaths}  dmg ${row.damage}`,
        );
      }
    } catch (err) {
      failures += 1;
      console.error(`\nroom ${room}: ${(err as Error).message}`);
      for (const b of bots) b.stop();
    }
  }),
);
clearInterval(sampler);

if (samples.length) {
  const avg = samples.reduce((s, x) => s + x.avgMs, 0) / samples.length;
  const max = Math.max(...samples.map((x) => x.maxMs));
  console.log(
    `\nserver tick (all rooms, ${Math.max(...samples.map((s) => s.players))} players): ` +
      `avg ${avg.toFixed(3)} ms, worst ${max.toFixed(3)} ms of the ${(1000 / 60).toFixed(1)} ms budget`,
  );
}
process.exit(failures ? 1 : 0);

/** Every bot got the same results, and they equal the kills/deaths/damage each bot counted from events. */
function consistent(outcomes: BotOutcome[]): boolean {
  const results = JSON.stringify(outcomes[0]!.results);
  return outcomes.every(
    (o) =>
      JSON.stringify(o.results) === results &&
      o.results.every((r) => {
        const t = o.tally[r.playerId] ?? { kills: 0, deaths: 0, damage: 0 };
        return t.kills === r.kills && t.deaths === r.deaths && t.damage === r.damage;
      }),
  );
}
