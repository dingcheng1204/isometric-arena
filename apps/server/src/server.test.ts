// End-to-end over real sockets: start the server on a free port, connect two clients, play a little.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import {
  NO_INPUT,
  parseServerMessage,
  PROTOCOL_VERSION,
  SERVER_FEATURES,
  type ServerMessage,
  type SnapshotMessage,
} from '@arena/shared';
import { originAllowed, startGameServer, type GameServer, TickStats } from './server';

let server: GameServer;
let url: string;

beforeAll(async () => {
  server = await startGameServer({
    port: 0,
    host: '127.0.0.1',
    version: 'test',
    loopIntervalMs: 5,
    matchTimings: { countdown: 0.2 },
  });
  url = `ws://127.0.0.1:${server.port}/play`;
});
afterAll(async () => {
  await server.close();
});

/** A tiny test client that collects messages and can wait for one matching a predicate. */
async function connect(path = url, origin?: string) {
  const ws = new WebSocket(path, origin ? { origin } : {});
  const messages: ServerMessage[] = [];
  const waiters: Array<{ pred: (m: ServerMessage) => boolean; resolve: (m: ServerMessage) => void }> = [];
  ws.on('message', (data) => {
    const m = parseServerMessage(data.toString());
    if (!m) return;
    messages.push(m);
    for (const w of [...waiters]) {
      if (w.pred(m)) {
        waiters.splice(waiters.indexOf(w), 1);
        w.resolve(m);
      }
    }
  });
  await new Promise<void>((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('error', reject);
  });
  const waitFor = <T extends ServerMessage>(pred: (m: ServerMessage) => boolean, timeoutMs = 3000) =>
    new Promise<T>((resolve, reject) => {
      const found = messages.find(pred);
      if (found) return resolve(found as T);
      const timer = setTimeout(() => reject(new Error('timed out waiting for message')), timeoutMs);
      waiters.push({
        pred,
        resolve: (m) => {
          clearTimeout(timer);
          resolve(m as T);
        },
      });
    });
  const send = (msg: unknown) => ws.send(JSON.stringify(msg));
  return { ws, messages, waitFor, send };
}

describe('game server over WebSocket', () => {
  it('serves /healthz', async () => {
    const res = await fetch(`http://127.0.0.1:${server.port}/healthz`);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      ok: true,
      protocol: PROTOCOL_VERSION,
      features: [...SERVER_FEATURES],
      version: 'test',
      tick: { avgMs: expect.any(Number), maxMs: expect.any(Number), ticks: expect.any(Number) },
    });
  });

  it('two players join the same room and each sees the other move', async () => {
    const a = await connect();
    const b = await connect();
    a.send({ t: 'hello', protocol: PROTOCOL_VERSION, name: 'Ann' });
    const wa = await a.waitFor<Extract<ServerMessage, { t: 'welcome' }>>((m) => m.t === 'welcome');
    b.send({ t: 'hello', protocol: PROTOCOL_VERSION, name: 'Bob' });
    const wb = await b.waitFor<Extract<ServerMessage, { t: 'welcome' }>>((m) => m.t === 'welcome');
    expect(wb.roomId).toBe(wa.roomId);
    expect(wb.playerId).not.toBe(wa.playerId);

    const startX = wa.world.fighters.find((f) => f.id === wa.playerId)!.x;
    // Two players start a match: wait out the countdown (inputs do nothing while it runs).
    await a.waitFor<SnapshotMessage>((m) => m.t === 'snapshot' && m.match?.phase === 'playing', 5000);
    // Ann walks for half a second (30 steps at 60 Hz), sent in batches like the browser does.
    for (let batch = 0; batch < 10; batch++) {
      const inputs = Array.from({ length: 3 }, (_, i) => ({
        ...NO_INPUT,
        seq: batch * 3 + i + 1,
        right: true,
        down: true,
      }));
      a.send({ t: 'input', inputs });
      await new Promise((r) => setTimeout(r, 50));
    }
    // Bob's snapshots show Ann further along, and Ann's own snapshots acknowledge her inputs.
    const seen = await b.waitFor<SnapshotMessage>(
      (m) => m.t === 'snapshot' && m.fighters.find((f) => f.id === wa.playerId)!.x > startX + 1,
      5000,
    );
    expect(seen.names).toBeUndefined(); // names came in an earlier snapshot
    const acked = await a.waitFor<SnapshotMessage>((m) => m.t === 'snapshot' && m.ackSeq === 30, 5000);
    expect(acked.ackSeq).toBe(30);
    expect(b.messages.some((m) => m.t === 'snapshot' && m.names?.[wa.playerId] === 'Ann')).toBe(true);
    a.ws.close();
    b.ws.close();
  });

  it('answers pings', async () => {
    const c = await connect();
    c.send({ t: 'ping', clientTime: 123 });
    expect(await c.waitFor((m) => m.t === 'pong')).toMatchObject({ clientTime: 123 });
    c.ws.close();
  });

  it('rejects a protocol mismatch and malformed messages', async () => {
    const c = await connect();
    c.send({ t: 'hello', protocol: PROTOCOL_VERSION + 99, name: 'x' });
    expect(await c.waitFor((m) => m.t === 'error')).toMatchObject({ code: 'protocol' });
    const d = await connect();
    d.ws.send('{"t":"teleport"}');
    expect(await d.waitFor((m) => m.t === 'error')).toMatchObject({ code: 'bad-message' });
    d.send({ t: 'input', inputs: [{ ...NO_INPUT, seq: 1 }] });
    expect(await d.waitFor((m) => m.t === 'error' && m.code === 'not-joined')).toBeTruthy();
    d.ws.close();
  });

  it('resumes the same fighter after a reconnect', async () => {
    const a = await connect();
    a.send({ t: 'hello', protocol: PROTOCOL_VERSION, name: 'Ann' });
    const w1 = await a.waitFor<Extract<ServerMessage, { t: 'welcome' }>>((m) => m.t === 'welcome');
    a.ws.close();
    await new Promise((r) => setTimeout(r, 100));
    const a2 = await connect();
    a2.send({ t: 'hello', protocol: PROTOCOL_VERSION, name: 'Ann', resumeToken: w1.resumeToken });
    const w2 = await a2.waitFor<Extract<ServerMessage, { t: 'welcome' }>>((m) => m.t === 'welcome');
    expect(w2.playerId).toBe(w1.playerId);
    expect(w2.roomId).toBe(w1.roomId);
    a2.ws.close();
  });
});

describe('originAllowed', () => {
  const patterns = ['https://isometric-arena.vercel.app', 'https://isometric-arena-*-ding-4ed7.vercel.app'];
  it('allows production and every preview of the project', () => {
    expect(originAllowed('https://isometric-arena.vercel.app', patterns)).toBe(true);
    expect(originAllowed('https://isometric-arena-git-phase-3-ding-4ed7.vercel.app', patterns)).toBe(true);
    expect(originAllowed('https://isometric-arena-a1b2c3d4e-ding-4ed7.vercel.app', patterns)).toBe(true);
  });
  it('refuses look-alikes and other sites; an empty list allows any', () => {
    expect(originAllowed('https://isometric-arena-x.evil.com-ding-4ed7.vercel.app', patterns)).toBe(false);
    expect(originAllowed('https://isometric-arena--ding-4ed7.vercel.app', patterns)).toBe(false);
    expect(originAllowed('https://isometric-arena.vercel.app.evil.com', patterns)).toBe(false);
    expect(originAllowed('http://isometric-arena.vercel.app', patterns)).toBe(false);
    expect(originAllowed('', patterns)).toBe(false);
    expect(originAllowed('https://anything', [])).toBe(true);
  });
});

describe('origin allowlist', () => {
  it('refuses browsers from origins that are not allowed', async () => {
    const strict = await startGameServer({
      port: 0,
      host: '127.0.0.1',
      allowedOrigins: ['https://isometric-arena.vercel.app'],
    });
    const base = `ws://127.0.0.1:${strict.port}/play`;
    await expect(connect(base, 'https://evil.example')).rejects.toThrow();
    const ok = await connect(base, 'https://isometric-arena.vercel.app');
    expect(ok.ws.readyState).toBe(WebSocket.OPEN);
    ok.ws.close();
    await strict.close();
  });
});

describe('TickStats', () => {
  it('reports average and peak tick time per finished window', () => {
    const stats = new TickStats(10, 0);
    stats.record(1, 1);
    stats.record(3, 5);
    expect(stats.last.ticks).toBe(0); // window not finished
    stats.record(2, 10);
    expect(stats.last).toEqual({ avgMs: 2, maxMs: 3, ticks: 3, windowSeconds: 10 });
    stats.record(5, 21);
    expect(stats.last).toEqual({ avgMs: 5, maxMs: 5, ticks: 1, windowSeconds: 11 });
  });
});
