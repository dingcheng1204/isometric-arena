// NetModel against a simulated authoritative server with network latency. The server here mirrors
// apps/server's Room: one queued input per tick, snapshots every simHz/snapshotHz ticks.

import { describe, expect, it } from 'vitest';
import {
  cloneWorld,
  createArenaMap,
  createWorld,
  NET,
  NO_INPUT,
  stepWorld,
  type CombatEvent,
  type PlayerInput,
  type ServerMessage,
  type SnapshotMessage,
} from '@arena/shared';
import { NetModel } from './netModel';

const map = createArenaMap();
const DT = 1 / NET.simHz;
const SNAP_EVERY = NET.simHz / NET.snapshotHz;

interface Sim {
  model: NetModel;
  corrections: number[];
  remoteXs: number[];
}

/**
 * Runs `ticks` steps of a client and a server connected by a link with `latencyTicks` one-way delay
 * (optionally jittered) and returns what the client saw.
 */
function simulate(opts: {
  ticks: number;
  latencyTicks: number;
  jitter?: (tick: number) => number;
  input: (seq: number) => PlayerInput;
  remoteWalks?: boolean;
  /** Server ticks during which the match freezes actions (countdown/results); told to the client in snapshots. */
  frozen?: (serverTick: number) => boolean;
}): Sim & { selfXs: number[] } {
  const world = createWorld([
    { id: 'p1', kind: 'player', x: 3.5, y: 3.5 },
    { id: 'p2', kind: 'player', x: 3.5, y: 20.5 },
  ]);
  const welcome: Extract<ServerMessage, { t: 'welcome' }> = {
    t: 'welcome',
    protocol: 1,
    playerId: 'p1',
    roomId: 'r1',
    resumeToken: 't',
    simHz: NET.simHz,
    snapshotHz: NET.snapshotHz,
    world: cloneWorld(world),
    names: { p1: 'Ann', p2: 'Bob' },
  };
  const model = new NetModel(welcome, map, DT, 0);
  const toServer: Array<{ at: number; input: PlayerInput }> = [];
  const toClient: Array<{ at: number; snap: SnapshotMessage }> = [];
  const queue: PlayerInput[] = [];
  let last: PlayerInput = NO_INPUT;
  let ack = 0;
  let events: CombatEvent[] = [];
  const corrections: number[] = [];
  const remoteXs: number[] = [];
  const selfXs: number[] = [];

  for (let tick = 1; tick <= opts.ticks; tick++) {
    const now = tick * DT;
    // Client: predict and send.
    const input = opts.input(tick);
    model.localStep(input);
    toServer.push({ at: tick + opts.latencyTicks + (opts.jitter?.(tick) ?? 0), input });
    // Network → server.
    for (const m of toServer.filter((x) => x.at <= tick)) queue.push(m.input);
    toServer.splice(0, toServer.length, ...toServer.filter((x) => x.at > tick));
    queue.sort((a, b) => a.seq - b.seq);
    // Server tick.
    const next = queue.shift();
    if (next) {
      last = next;
      ack = next.seq;
    }
    const frozen = opts.frozen?.(tick) ?? false;
    stepWorld(world, { p1: frozen ? null : last, p2: { ...NO_INPUT, right: !!opts.remoteWalks } }, DT, map);
    events.push(...world.events);
    if (tick % SNAP_EVERY === 0) {
      toClient.push({
        at: tick + opts.latencyTicks,
        snap: {
          t: 'snapshot',
          tick: world.tick,
          time: world.time,
          ackSeq: ack,
          fighters: cloneWorld(world).fighters,
          projectiles: cloneWorld(world).projectiles,
          events,
          ...(opts.frozen
            ? {
                match: {
                  phase: opts.frozen(tick + 1) ? ('countdown' as const) : ('playing' as const),
                  phaseEndsAt: -1,
                  number: 1,
                  results: null,
                },
              }
            : {}),
        },
      });
      events = [];
    }
    // Network → client.
    for (const m of toClient.filter((x) => x.at <= tick)) {
      model.onSnapshot(m.snap, now);
      corrections.push(model.lastCorrection);
    }
    toClient.splice(0, toClient.length, ...toClient.filter((x) => x.at > tick));
    const frame = model.frame(now, 1, DT);
    remoteXs.push(frame.fighters.find((f) => f.f.id === 'p2')!.x);
    selfXs.push(model.self.x);
  }
  return { model, corrections, remoteXs, selfXs };
}

const walk = (seq: number): PlayerInput => ({
  ...NO_INPUT,
  seq,
  right: seq % 240 < 120,
  down: seq % 180 < 80,
  left: seq % 240 >= 150,
  aimAngle: seq / 50,
});

const fight = (seq: number): PlayerInput => ({
  ...walk(seq),
  attack: seq % 10 < 5,
  dash: seq % 97 === 5,
  skill: seq % 151 === 20,
});

describe('NetModel prediction and reconciliation', () => {
  it('needs no correction at all under steady latency (prediction matches the server exactly)', () => {
    const { corrections } = simulate({ ticks: 600, latencyTicks: 6, input: walk });
    expect(corrections.length).toBeGreaterThan(20);
    expect(Math.max(...corrections)).toBe(0);
  });

  it('stays exact with dashes, slashes and attacks (cooldowns use the server’s clock)', () => {
    const { corrections } = simulate({ ticks: 900, latencyTicks: 5, input: fight });
    expect(Math.max(...corrections.slice(3))).toBe(0);
  });

  it('keeps corrections small under jittery latency and converges once inputs settle', () => {
    let s = 7;
    const jitter = () => ((s = (s * 48271) % 2147483647) % 5) - 2; // −2..+2 ticks
    const { corrections } = simulate({
      ticks: 900,
      latencyTicks: 8,
      jitter,
      input: (seq) => (seq < 700 ? walk(seq) : { ...NO_INPUT, seq }),
    });
    expect(Math.max(...corrections)).toBeLessThan(0.5);
    expect(corrections.at(-1)).toBe(0);
  });

  it('drops acknowledged inputs from the pending list', () => {
    const { model } = simulate({ ticks: 300, latencyTicks: 6, input: walk });
    // Roughly the round trip worth of inputs is in flight: 2 × latency + up to one snapshot interval.
    expect(model.pendingCount()).toBeLessThanOrEqual(2 * 6 + SNAP_EVERY + 1);
  });
});

describe('NetModel remote interpolation', () => {
  it('draws remote players smoothly behind the newest snapshot (never jumping back)', () => {
    const { remoteXs } = simulate({
      ticks: 240,
      latencyTicks: 4,
      input: (seq) => ({ ...NO_INPUT, seq }),
      remoteWalks: true,
    });
    const moving = remoteXs.slice(60);
    for (let i = 1; i < moving.length; i++) expect(moving[i]!).toBeGreaterThanOrEqual(moving[i - 1]! - 1e-9);
    // Per-frame steps stay small (no stutter): at most walking speed × 2 frames.
    const steps = moving.slice(1).map((x, i) => x - moving[i]!);
    expect(Math.max(...steps)).toBeLessThan(4.5 * DT * 2);
  });
});

describe('NetModel during a match freeze (countdown / results)', () => {
  it('stops predicting while frozen, corrects only briefly at the edges, and is exact again after', () => {
    const latencyTicks = 6;
    const sim = simulate({
      ticks: 480,
      latencyTicks,
      input: (seq) => ({ ...NO_INPUT, seq, right: true }),
      frozen: (t) => t >= 120 && t < 300,
    });
    // Well inside the freeze (once the client has heard about it), the local player doesn't move.
    expect(sim.selfXs[240]).toBeCloseTo(sim.selfXs[200]!, 9);
    // Edges cost at most about a round trip of walking.
    expect(Math.max(...sim.corrections)).toBeLessThan(2 * latencyTicks * 0.08 + 0.05);
    // After the freeze, prediction is exact again.
    expect(Math.max(...sim.corrections.slice(-20))).toBeLessThan(1e-9);
  });
});
