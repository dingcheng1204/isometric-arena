import { describe, expect, it } from 'vitest';
import {
  applyPlayerStep,
  createArenaMap,
  findFighter,
  isBlocked,
  MAX_PLAYERS,
  NET,
  NO_INPUT,
  type Fighter,
  type PlayerInput,
  type ServerMessage,
  type SnapshotMessage,
} from '@arena/shared';
import { Room, type ClientLink } from './room';

const map = createArenaMap();
const DT = 1 / NET.simHz;

class FakeLink implements ClientLink {
  sent: ServerMessage[] = [];
  closed: { code: number; reason: string } | null = null;
  send(msg: ServerMessage) {
    this.sent.push(JSON.parse(JSON.stringify(msg)) as ServerMessage);
  }
  close(code: number, reason: string) {
    this.closed = { code, reason };
  }
  snapshots(): SnapshotMessage[] {
    return this.sent.filter((m): m is SnapshotMessage => m.t === 'snapshot');
  }
}

function newRoom(withDummies = false) {
  let n = 0;
  return new Room('r1', map, { withDummies, newToken: () => `tok${++n}` });
}

const right = (seq: number): PlayerInput => ({ ...NO_INPUT, seq, right: true, down: true });

describe('Room', () => {
  it('welcomes joining players with their id, token, world and names, at different spawns', () => {
    const room = newRoom();
    const a = new FakeLink();
    const b = new FakeLink();
    const sa = room.join('Ann', a);
    const sb = room.join('Bob', b);
    const wa = a.sent[0];
    expect(wa).toMatchObject({ t: 'welcome', playerId: 'p1', roomId: 'r1', resumeToken: 'tok1' });
    expect(b.sent[0]).toMatchObject({ t: 'welcome', playerId: 'p2' });
    if (wa?.t === 'welcome') expect(wa.names).toEqual({ p1: 'Ann' });
    const fa = findFighter(room.world, sa.playerId)!;
    const fb = findFighter(room.world, sb.playerId)!;
    expect([fa.x, fa.y]).toEqual([map.spawns[0]!.x, map.spawns[0]!.y]);
    expect([fb.x, fb.y]).toEqual([map.spawns[1]!.x, map.spawns[1]!.y]);
  });

  it('applies one queued input per tick and acknowledges it', () => {
    const room = newRoom();
    const link = new FakeLink();
    const slot = room.join('Ann', link);
    const start = findFighter(room.world, slot.playerId)!.x;
    room.receiveInputs(slot.playerId, [right(1), right(2), right(3)]);
    room.tick(DT, 0);
    expect(slot.ackSeq).toBe(1);
    room.tick(DT, 0);
    room.tick(DT, 0);
    expect(slot.ackSeq).toBe(3);
    expect(findFighter(room.world, slot.playerId)!.x).toBeGreaterThan(start);
  });

  it('sends a snapshot every simHz/snapshotHz ticks with the receiver’s ackSeq, events and names', () => {
    const room = newRoom(true);
    const a = new FakeLink();
    const slot = room.join('Ann', a);
    // Two inputs fill the jitter buffer, so the first is applied on the first tick.
    room.receiveInputs(slot.playerId, [
      { ...NO_INPUT, seq: 1, attack: true },
      { ...NO_INPUT, seq: 2 },
    ]);
    const ticks = NET.simHz / NET.snapshotHz;
    for (let i = 0; i < ticks; i++) room.tick(DT, 0);
    const snaps = a.snapshots();
    expect(snaps).toHaveLength(1);
    expect(snaps[0]).toMatchObject({ ackSeq: 2, tick: ticks });
    expect(snaps[0]!.events.some((e) => e.type === 'attack')).toBe(true);
    expect(snaps[0]!.names).toMatchObject({ p1: 'Ann', 'dummy-still': 'Training dummy' });
    expect(snaps[0]!.fighters.map((f) => f.id)).toContain('p1');
    // Names are only resent when they change.
    for (let i = 0; i < ticks; i++) room.tick(DT, 0);
    expect(a.snapshots()[1]!.names).toBeUndefined();
  });

  it('ignores stale or duplicate seqs and caps the queue', () => {
    const room = newRoom();
    const slot = room.join('Ann', new FakeLink());
    room.receiveInputs(slot.playerId, [right(5), right(4), right(5), right(6)]);
    expect(slot.queue.map((i) => i.seq)).toEqual([5, 6]);
    room.receiveInputs(
      slot.playerId,
      Array.from({ length: 20 }, (_, i) => right(7 + i)),
    );
    expect(slot.queue).toHaveLength(NET.maxQueuedInputs);
    expect(slot.queue.at(-1)!.seq).toBe(26);
  });

  it('waits for a small input buffer, and holds (no invented steps) when the queue runs dry', () => {
    const room = newRoom();
    const slot = room.join('Ann', new FakeLink());
    const start = { ...findFighter(room.world, slot.playerId)! };
    room.receiveInputs(slot.playerId, [right(1)]);
    room.tick(DT, 0);
    // One input is less than the jitter buffer: the player holds still and nothing is acked yet.
    expect(findFighter(room.world, slot.playerId)!.x).toBe(start.x);
    expect(slot.ackSeq).toBe(0);
    room.receiveInputs(slot.playerId, [right(2)]);
    room.tick(DT, 0);
    room.tick(DT, 0);
    expect(slot.ackSeq).toBe(2);
    const x2 = findFighter(room.world, slot.playerId)!.x;
    expect(x2).toBeGreaterThan(start.x);
    // Queue empty: hold, don't repeat the last input.
    room.tick(DT, 0);
    expect(findFighter(room.world, slot.playerId)!.x).toBe(x2);
  });

  it('applies every input exactly once, so the server matches client prediction under bursty delivery', () => {
    // Regression: the server used to repeat the last input when the queue ran dry, walking steps the client
    // never predicted (seen in e2e as a 0.15-tile correction on a local server).
    const room = newRoom();
    const slot = room.join('Ann', new FakeLink());
    const predicted = JSON.parse(JSON.stringify(findFighter(room.world, slot.playerId)!)) as Fighter;
    const inputs: PlayerInput[] = [];
    for (let seq = 1; seq <= 120; seq++) {
      const input = { ...NO_INPUT, seq, right: seq < 80, down: seq % 40 < 20, aimAngle: 0 };
      inputs.push(input);
      applyPlayerStep(predicted, input, DT, 0, map, null);
    }
    // Deliver in uneven bursts with gaps, on average one input per tick like a real client.
    const bursts = [3, 0, 0, 4, 1, 0, 2, 0, 0, 0, 2, 0];
    let next = 0;
    for (let i = 0; next < inputs.length || slot.queue.length > 0; i++) {
      const n = bursts[i % bursts.length]!;
      if (n) room.receiveInputs(slot.playerId, inputs.slice(next, next + n));
      next += n;
      room.tick(DT, 0);
      if (i > 1000) throw new Error('queue never drained');
    }
    expect(slot.ackSeq).toBe(120);
    const server = findFighter(room.world, slot.playerId)!;
    expect(server.x).toBeCloseTo(predicted.x, 9);
    expect(server.y).toBeCloseTo(predicted.y, 9);
    expect(server.vx).toBeCloseTo(predicted.vx, 9);
    expect(server.vy).toBeCloseTo(predicted.vy, 9);
  });

  it('a disconnected player stands still, can resume with the token, and is removed after the grace period', () => {
    const room = newRoom();
    const a = new FakeLink();
    const slot = room.join('Ann', a);
    room.receiveInputs(slot.playerId, [right(1)]);
    room.tick(DT, 0);
    room.detach(slot.playerId, a, 10);
    const x = findFighter(room.world, slot.playerId)!.x;
    for (let i = 0; i < 60; i++) room.tick(DT, 10.5);
    // Decelerates to a stop with idle input.
    const stopped = findFighter(room.world, slot.playerId)!;
    expect(stopped.vx).toBe(0);
    expect(stopped.x).toBeGreaterThanOrEqual(x);

    expect(findFighter(room.world, slot.playerId)!.away).toBe(true);
    const a2 = new FakeLink();
    expect(room.resume('tok1', a2)).toBe(slot);
    expect(findFighter(room.world, slot.playerId)!.away).toBe(false);
    expect(a2.sent[0]).toMatchObject({ t: 'welcome', playerId: slot.playerId });
    // The old socket closing late must not cut off the new one.
    room.detach(slot.playerId, a, 11);
    expect(slot.link).toBe(a2);

    room.detach(slot.playerId, a2, 20);
    room.tick(DT, 20 + NET.resumeGraceSeconds - 1);
    expect(room.playerCount).toBe(1);
    room.tick(DT, 20 + NET.resumeGraceSeconds);
    expect(room.playerCount).toBe(0);
    expect(findFighter(room.world, slot.playerId)).toBeUndefined();
    expect(room.resume('tok1', new FakeLink())).toBeNull();
  });

  it('after a page reload (resume with a fresh input sequence starting at 1) the player can move again', () => {
    // Regression: the slot kept the old connection's last seq, so a reloaded page — whose seq restarts at 1 —
    // had every input ignored until it caught up (minutes, after a long session).
    const room = newRoom();
    const a = new FakeLink();
    const slot = room.join('Ann', a);
    room.receiveInputs(
      slot.playerId,
      Array.from({ length: 10 }, (_, i) => ({ ...NO_INPUT, seq: 1000 + i })),
    );
    for (let i = 0; i < 12; i++) room.tick(DT, 0);
    expect(slot.ackSeq).toBe(1009);
    room.detach(slot.playerId, a, 1);

    const reloaded = new FakeLink();
    room.resume('tok1', reloaded);
    const before = findFighter(room.world, slot.playerId)!.x;
    room.receiveInputs(slot.playerId, [right(1), right(2), right(3)]);
    for (let i = 0; i < 3; i++) room.tick(DT, 2);
    expect(slot.ackSeq).toBe(3);
    expect(findFighter(room.world, slot.playerId)!.x).toBeGreaterThan(before);
  });

  it('online training dummies stand on free tiles, far from every spawn and its lanes', () => {
    const room = newRoom(true);
    const dummies = room.world.fighters.filter((f) => f.kind === 'dummy');
    expect(dummies.length).toBe(2);
    for (const d of dummies) {
      const points = [{ x: d.x, y: d.y }, ...(d.patrol ? [{ x: d.patrol.bx, y: d.patrol.by }] : [])];
      for (const p of points) {
        expect(isBlocked(map, Math.floor(p.x), Math.floor(p.y))).toBe(false);
        for (const s of map.spawns) expect(Math.hypot(p.x - s.x, p.y - s.y)).toBeGreaterThan(8);
      }
    }
  });

  it('removes a leaving player and their projectiles, and fills up to MAX_PLAYERS', () => {
    const room = newRoom();
    // P0 fires while alone (free practice; once others are in, the match countdown freezes everyone).
    const first = room.join('P0', new FakeLink());
    room.receiveInputs(first.playerId, [
      { ...NO_INPUT, seq: 1, attack: true },
      { ...NO_INPUT, seq: 2 },
    ]);
    room.tick(DT, 0);
    expect(room.world.projectiles.length).toBe(1);
    for (let i = 1; i < MAX_PLAYERS; i++) room.join(`P${i}`, new FakeLink());
    expect(room.isFull).toBe(true);
    expect(() => room.join('late', new FakeLink())).toThrow(/full/);
    room.leave(first.playerId);
    expect(room.world.projectiles.length).toBe(0);
    expect(room.isFull).toBe(false);
    // The freed spawn is reused.
    const again = room.join('new', new FakeLink());
    const f = findFighter(room.world, again.playerId)!;
    expect([f.x, f.y]).toEqual([map.spawns[0]!.x, map.spawns[0]!.y]);
  });
});

describe('Room matches (Phase 5)', () => {
  const timings = { countdown: 1, playing: 4, results: 2 };
  function matchRoom() {
    let n = 0;
    return new Room('m1', map, { withDummies: false, newToken: () => `t${++n}`, timings });
  }
  /** Ticks until `time` (world seconds), keeping every connected player's queue fed with idle inputs. */
  function runUntil(room: Room, time: number, seq: { n: number }) {
    while (room.world.time < time - 1e-9) {
      for (const s of room.players()) {
        if (s.link && s.queue.length < 3) room.receiveInputs(s.playerId, [{ ...NO_INPUT, seq: ++seq.n }]);
      }
      room.tick(DT, room.world.time);
    }
  }

  it('one player waits (free practice); a second starts the countdown; then play, results and the next countdown', () => {
    const room = matchRoom();
    const a = new FakeLink();
    room.join('Ann', a);
    const seq = { n: 0 };
    runUntil(room, 0.5, seq);
    expect(room.match.phase).toBe('waiting');
    room.join('Bob', new FakeLink());
    runUntil(room, 0.6, seq);
    expect(room.match).toMatchObject({ phase: 'countdown', number: 0 });
    runUntil(room, 1.7, seq);
    expect(room.match).toMatchObject({ phase: 'playing', number: 1 });
    runUntil(room, 5.7, seq);
    expect(room.match.phase).toBe('results');
    expect(room.match.results?.map((r) => r.name).sort()).toEqual(['Ann', 'Bob']);
    runUntil(room, 7.7, seq);
    expect(room.match).toMatchObject({ phase: 'countdown', results: null });
    // Every snapshot and the welcome carry the match state.
    expect(a.sent[0]).toMatchObject({ t: 'welcome', match: { phase: 'waiting' } });
    expect(a.snapshots().at(-1)!.match?.phase).toBe('countdown');
  });

  it('inputs are consumed and acked but have no effect during the countdown and results', () => {
    const room = matchRoom();
    const sa = room.join('Ann', new FakeLink());
    room.join('Bob', new FakeLink());
    room.tick(DT, 0); // → countdown
    expect(room.match.phase).toBe('countdown');
    expect(room.world.projectiles).toEqual([]);
    const start = { ...findFighter(room.world, sa.playerId)! };
    room.receiveInputs(sa.playerId, [
      right(1),
      right(2),
      right(3),
      { ...NO_INPUT, seq: 4, attack: true, aimAngle: 0 },
    ]);
    for (let i = 0; i < 6; i++) room.tick(DT, 0);
    expect(sa.ackSeq).toBe(4);
    expect(findFighter(room.world, sa.playerId)).toMatchObject({ x: start.x, y: start.y });
    expect(room.world.projectiles).toEqual([]);
  });

  it('the match start resets K/D from free practice and puts players on their spawns', () => {
    const room = matchRoom();
    const sa = room.join('Ann', new FakeLink());
    const f = findFighter(room.world, sa.playerId)!;
    f.kills = 7;
    f.x = 12.3;
    room.join('Bob', new FakeLink());
    runUntil(room, 1.1, { n: 0 });
    expect(room.match.phase).toBe('playing');
    expect(findFighter(room.world, sa.playerId)).toMatchObject({
      kills: 0,
      x: map.spawns[0]!.x,
      y: map.spawns[0]!.y,
    });
  });

  it('results rank everyone still in the room (away players too) from the match’s kills and deaths', () => {
    const room = matchRoom();
    const sa = room.join('Ann', new FakeLink());
    const bLink = new FakeLink();
    const sb = room.join('Bob', bLink);
    room.join('Cat', new FakeLink());
    runUntil(room, 1.1, { n: 0 });
    Object.assign(findFighter(room.world, sb.playerId)!, { kills: 2, deaths: 1, damageDealt: 40 });
    Object.assign(findFighter(room.world, sa.playerId)!, { kills: 1, deaths: 2, damageDealt: 30 });
    room.detach(sb.playerId, bLink, 2);
    runUntil(room, 5.1, { n: 100 });
    expect(room.match.results).toEqual([
      { playerId: sb.playerId, name: 'Bob', kills: 2, deaths: 1, damage: 40, rank: 1 },
      { playerId: sa.playerId, name: 'Ann', kills: 1, deaths: 2, damage: 30, rank: 2 },
      { playerId: 'p3', name: 'Cat', kills: 0, deaths: 0, damage: 0, rank: 3 },
    ]);
  });

  it('training dummies are there only while waiting, so nobody can farm them for match kills', () => {
    let n = 0;
    const room = new Room('m2', map, { withDummies: true, newToken: () => `t${++n}`, timings });
    const dummies = () => room.world.fighters.filter((f) => f.kind === 'dummy').length;
    room.join('Ann', new FakeLink());
    expect(dummies()).toBe(2);
    const bLink = new FakeLink();
    const sb = room.join('Bob', bLink);
    room.tick(DT, 0);
    expect(room.match.phase).toBe('countdown');
    expect(dummies()).toBe(0);
    room.detach(sb.playerId, bLink, 0); // countdown cancelled → back to free practice
    room.tick(DT, 0);
    expect(room.match.phase).toBe('waiting');
    expect(dummies()).toBe(2);
  });

  it('a countdown is cancelled when a player disconnects, and away players do not start one', () => {
    const room = matchRoom();
    room.join('Ann', new FakeLink());
    const bLink = new FakeLink();
    const sb = room.join('Bob', bLink);
    room.tick(DT, 0);
    expect(room.match.phase).toBe('countdown');
    room.detach(sb.playerId, bLink, 0);
    room.tick(DT, 0);
    expect(room.match.phase).toBe('waiting');
  });
});
