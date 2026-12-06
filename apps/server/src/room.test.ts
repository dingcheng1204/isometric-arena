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
    const slots = Array.from({ length: MAX_PLAYERS }, (_, i) => room.join(`P${i}`, new FakeLink()));
    expect(room.isFull).toBe(true);
    expect(() => room.join('late', new FakeLink())).toThrow(/full/);
    room.receiveInputs(slots[0]!.playerId, [
      { ...NO_INPUT, seq: 1, attack: true },
      { ...NO_INPUT, seq: 2 },
    ]);
    room.tick(DT, 0);
    expect(room.world.projectiles.length).toBe(1);
    room.leave(slots[0]!.playerId);
    expect(room.world.projectiles.length).toBe(0);
    expect(room.isFull).toBe(false);
    // The freed spawn is reused.
    const again = room.join('new', new FakeLink());
    const f = findFighter(room.world, again.playerId)!;
    expect([f.x, f.y]).toEqual([map.spawns[0]!.x, map.spawns[0]!.y]);
  });
});
