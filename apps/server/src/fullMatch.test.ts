// Phase 5 acceptance, at room level: 8 bot players play a complete 5-minute match (simulated time, so it
// runs in seconds) through the same input path as real clients, and the final ranking equals what the
// match's own kill/death events say.

import { describe, expect, it } from 'vitest';
import {
  createArenaMap,
  DEFAULT_MATCH_TIMINGS,
  findFighter,
  MAX_PLAYERS,
  NET,
  rankPlayers,
  type CombatEvent,
  type ServerMessage,
  CLASS_IDS,
} from '@arena/shared';
import { BotBrain } from './bots/brain';
import { Room, type ClientLink } from './room';

const DT = 1 / NET.simHz;

class CountingLink implements ClientLink {
  snapshots = 0;
  send(msg: ServerMessage) {
    if (msg.t === 'snapshot') this.snapshots += 1;
  }
  close() {}
}

describe('a full match with 8 bots', () => {
  it('runs waiting → countdown → 5 minutes → results, and the ranking matches the match events', () => {
    let n = 0;
    const room = new Room('bots', createArenaMap(), { withDummies: true, newToken: () => `tok${++n}` });
    const links: CountingLink[] = [];
    const bots = Array.from({ length: MAX_PLAYERS }, (_, i) => {
      const link = new CountingLink();
      links.push(link);
      // Two of each class, so every kit plays a whole match.
      const slot = room.join(`Bot${i + 1}`, link, CLASS_IDS[i % CLASS_IDS.length]);
      return { slot, brain: new BotBrain(1000 + i), seq: 0 };
    });

    const matchEvents: CombatEvent[] = [];
    const phases: string[] = [];
    const deadline = DEFAULT_MATCH_TIMINGS.countdown + DEFAULT_MATCH_TIMINGS.playing + 5;
    while (room.match.phase !== 'results') {
      for (const b of bots) {
        const input = b.brain.next(
          {
            me: findFighter(room.world, b.slot.playerId),
            fighters: room.world.fighters,
            time: room.world.time,
          },
          ++b.seq,
        );
        room.receiveInputs(b.slot.playerId, [input]);
      }
      room.tick(DT, room.world.time);
      if (phases.at(-1) !== room.match.phase) phases.push(room.match.phase);
      if (room.match.phase === 'playing') matchEvents.push(...room.world.events);
      if (room.world.time > deadline) throw new Error(`match never ended (phase ${room.match.phase})`);
    }

    expect(phases).toEqual(['countdown', 'playing', 'results']);
    expect(room.world.time).toBeCloseTo(DEFAULT_MATCH_TIMINGS.countdown + DEFAULT_MATCH_TIMINGS.playing, 1);

    // Tally kills and deaths from the match's events alone.
    const tally = new Map(bots.map((b) => [b.slot.playerId, { kills: 0, deaths: 0, damage: 0 }]));
    for (const e of matchEvents) {
      if (e.type === 'death') {
        const victim = tally.get(e.targetId);
        if (victim) victim.deaths += 1;
        const killer = tally.get(e.killerId);
        if (killer && e.killerId !== e.targetId) killer.kills += 1;
      } else if (e.type === 'hit') {
        const source = tally.get(e.sourceId);
        if (source) source.damage += e.damage;
      }
    }
    const expected = rankPlayers(
      bots.map((b) => ({ playerId: b.slot.playerId, name: b.slot.name, ...tally.get(b.slot.playerId)! })),
    );
    expect(room.match.results).toEqual(expected);
    if (process.env.SHOW_RESULTS) console.log(JSON.stringify({ time: room.world.time, results: expected }));

    // It was a real fight, not 8 bots standing still.
    const totalKills = expected.reduce((s, r) => s + r.kills, 0);
    expect(totalKills).toBeGreaterThan(20);
    expect(expected.every((r) => r.damage > 0)).toBe(true);
    // No dummies were fought during the match, and every bot kept getting snapshots.
    expect(matchEvents.some((e) => e.type === 'death' && e.targetId.startsWith('dummy'))).toBe(false);
    for (const l of links)
      expect(l.snapshots).toBeGreaterThan((DEFAULT_MATCH_TIMINGS.playing * NET.snapshotHz) / 2);
  });
});
