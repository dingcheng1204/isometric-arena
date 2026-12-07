import { describe, expect, it } from 'vitest';
import { MAX_PLAYERS, type ServerMessage } from '@arena/shared';
import { RoomManager, RoomFullError } from './roomManager';
import type { ClientLink } from './room';

class Link implements ClientLink {
  send(_m: ServerMessage) {}
  close() {}
}

function manager() {
  let n = 0;
  return new RoomManager(() => `tok${++n}`);
}

describe('RoomManager', () => {
  it('fills public rooms first-free, opening a new one when full', () => {
    const m = manager();
    const placed = Array.from({ length: MAX_PLAYERS + 1 }, (_, i) => m.join(`P${i}`, new Link()));
    expect(new Set(placed.slice(0, MAX_PLAYERS).map((p) => p.room.id))).toEqual(new Set(['r1']));
    expect(placed[MAX_PLAYERS]!.room.id).toBe('r2');
  });

  it('a named room is private: only players asking for that name join it, and it starts empty', () => {
    const m = manager();
    m.join('Public', new Link());
    const a = m.join('Alice', new Link(), 'e2e-fight');
    const b = m.join('Bob', new Link(), 'e2e-fight');
    const other = m.join('Carol', new Link(), 'another');
    expect(a.room).toBe(b.room);
    expect(a.room.id).toBe('e2e-fight');
    expect(a.room.playerCount).toBe(2);
    expect(other.room).not.toBe(a.room);
    // Public joins never land in a named room, even when it has space.
    expect(m.join('Dave', new Link()).room.id).toBe('r1');
    // Fresh room → the first two map spawns, in order.
    const fa = a.room.world.fighters.find((f) => f.id === a.slot.playerId)!;
    const fb = a.room.world.fighters.find((f) => f.id === b.slot.playerId)!;
    expect([fa.x, fa.y, fb.x, fb.y]).toEqual([3.5, 3.5, 26.5, 3.5]);
  });

  it('a full named room refuses more players instead of overflowing elsewhere', () => {
    const m = manager();
    for (let i = 0; i < MAX_PLAYERS; i++) m.join(`P${i}`, new Link(), 'party');
    expect(() => m.join('late', new Link(), 'party')).toThrow(RoomFullError);
  });

  it('a private room uses the match length its first player asked for; public rooms the server default', () => {
    const m = new RoomManager(() => 'tok', { countdown: 1, results: 1 });
    const party = m.join('A', new Link(), 'party', 45);
    m.join('B', new Link(), 'party', 120); // the room exists already: its length stays
    const pub = m.join('C', new Link());
    for (let i = 0; i < 70; i++) m.tick(1 / 60, 0); // countdown (1 s) → playing
    expect(party.room.match.phase).toBe('playing');
    expect(party.room.match.phaseEndsAt - party.room.world.time).toBeCloseTo(45 - 1 / 6, 1);
    expect(pub.room.match.phase).toBe('waiting'); // alone in a public room
  });

  it('resume finds a player in a named room; empty rooms (named or not) are removed', () => {
    const m = manager();
    const a = m.join('Alice', new Link(), 'party');
    expect(m.resume(a.slot.resumeToken, new Link())?.room.id).toBe('party');
    a.room.leave(a.slot.playerId);
    m.tick(1 / 60, 0);
    expect(m.rooms.size).toBe(0);
  });
});
