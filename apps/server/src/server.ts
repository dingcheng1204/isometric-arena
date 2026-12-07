// HTTP + WebSocket front end. GET /healthz for the host's health check; WebSocket upgrades on /play.
// Every client message goes through parseClientMessage (untrusted input). The simulation runs on a fixed
// 60 Hz loop driven by real time; rooms do the rest.

import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { WebSocketServer, type WebSocket } from 'ws';
import {
  createFixedStepper,
  NET,
  parseClientMessage,
  PROTOCOL_VERSION,
  SERVER_FEATURES,
  type MatchTimings,
  type ServerMessage,
} from '@arena/shared';
import { RoomManager, RoomFullError } from './roomManager';
import type { Room, ClientLink } from './room';

export interface GameServerOptions {
  port: number;
  host?: string;
  /** If non-empty, only these Origin headers may connect (browsers always send one). */
  allowedOrigins?: string[];
  version?: string;
  /** Injected for tests; defaults to crypto.randomUUID. */
  newToken?: () => string;
  /** Simulation loop interval, ms (the fixed stepper absorbs jitter). */
  loopIntervalMs?: number;
  /** Match phase lengths for every room (default 5 s / 5 min / 12 s); shorter in tests and local e2e. */
  matchTimings?: Partial<MatchTimings>;
}

/**
 * How long one simulation tick takes (all rooms), over the last full window — what load tests watch.
 * At 60 Hz a tick has 16.7 ms; well under that leaves room for more rooms.
 */
export class TickStats {
  private sum = 0;
  private count = 0;
  private max = 0;
  private windowStart: number;
  last = { avgMs: 0, maxMs: 0, ticks: 0, windowSeconds: 0 };

  constructor(
    private readonly windowSeconds: number,
    now: number,
  ) {
    this.windowStart = now;
  }

  record(ms: number, now: number): void {
    this.sum += ms;
    this.count += 1;
    this.max = Math.max(this.max, ms);
    if (now - this.windowStart >= this.windowSeconds) {
      this.last = {
        avgMs: Math.round((this.sum / this.count) * 1000) / 1000,
        maxMs: Math.round(this.max * 1000) / 1000,
        ticks: this.count,
        windowSeconds: Math.round((now - this.windowStart) * 10) / 10,
      };
      this.sum = this.count = this.max = 0;
      this.windowStart = now;
    }
  }
}

export interface GameServer {
  readonly http: Server;
  readonly manager: RoomManager;
  readonly port: number;
  close(): Promise<void>;
}

const PATH = '/play';
const HELLO_TIMEOUT_MS = 5000;
const MAX_BAD_MESSAGES = 20;

interface Conn {
  ws: WebSocket;
  alive: boolean;
  bad: number;
  room: Room | null;
  playerId: string | null;
}

/**
 * True if the browser origin may connect. Empty list = any origin. A `*` in a pattern matches one or more
 * letters, digits or dashes (never a dot), so `https://isometric-arena-*-ding-4ed7.vercel.app` allows every
 * Vercel preview of the project but not other sites.
 */
export function originAllowed(origin: string, patterns: readonly string[]): boolean {
  if (patterns.length === 0) return true;
  return patterns.some((p) => {
    if (!p.includes('*')) return p === origin;
    const re = p
      .split('*')
      .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('[a-z0-9-]+');
    return new RegExp(`^${re}$`).test(origin);
  });
}

export async function startGameServer(opts: GameServerOptions): Promise<GameServer> {
  const manager = new RoomManager(opts.newToken ?? (() => randomUUID()), opts.matchTimings);
  const startedAt = Date.now();
  const clock = () => performance.now() / 1000;
  const tickStats = new TickStats(10, clock());
  const allowed = (opts.allowedOrigins ?? []).filter(Boolean);

  const http = createServer((req, res) => {
    if (req.url === '/healthz' || req.url === '/') {
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(
        JSON.stringify({
          ok: true,
          protocol: PROTOCOL_VERSION,
          features: SERVER_FEATURES,
          version: opts.version ?? 'dev',
          rooms: manager.roomCount,
          players: manager.playerCount,
          tick: tickStats.last,
          uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
        }),
      );
      return;
    }
    res.writeHead(404).end();
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: NET.maxMessageBytes });

  http.on('upgrade', (req: IncomingMessage, socket, head) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const origin = req.headers.origin ?? '';
    if (url.pathname !== PATH || !originAllowed(origin, allowed)) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  });

  const conns = new Set<Conn>();

  wss.on('connection', (ws: WebSocket) => {
    const conn: Conn = { ws, alive: true, bad: 0, room: null, playerId: null };
    conns.add(conn);
    const send = (msg: ServerMessage) => {
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
    };
    const link: ClientLink = { send, close: (code, reason) => ws.close(code, reason) };
    const helloTimer = setTimeout(() => {
      if (!conn.playerId) ws.close(4001, 'no hello');
    }, HELLO_TIMEOUT_MS);

    ws.on('pong', () => {
      conn.alive = true;
    });
    ws.on('error', () => ws.terminate());
    ws.on('message', (data, isBinary) => {
      conn.alive = true;
      const msg = isBinary ? null : parseClientMessage(data.toString());
      if (!msg) {
        conn.bad += 1;
        send({ t: 'error', code: 'bad-message', message: 'malformed message' });
        if (conn.bad > MAX_BAD_MESSAGES) ws.close(4002, 'too many bad messages');
        return;
      }
      if (msg.t === 'ping') {
        send({ t: 'pong', clientTime: msg.clientTime, serverTime: conn.room?.world.time ?? 0 });
        return;
      }
      if (msg.t === 'hello') {
        if (conn.playerId) return; // already joined
        if (msg.protocol !== PROTOCOL_VERSION) {
          send({
            t: 'error',
            code: 'protocol',
            message: `server speaks protocol ${PROTOCOL_VERSION}, client ${msg.protocol}`,
          });
          ws.close(4003, 'protocol mismatch');
          return;
        }
        let placed;
        try {
          placed =
            (msg.resumeToken && manager.resume(msg.resumeToken, link)) ||
            manager.join(msg.name, link, msg.room, msg.matchSeconds, msg.classId);
        } catch (err) {
          if (!(err instanceof RoomFullError)) throw err;
          send({ t: 'error', code: 'full', message: `room ${err.roomName} is full` });
          ws.close(4004, 'room full');
          return;
        }
        conn.room = placed.room;
        conn.playerId = placed.slot.playerId;
        clearTimeout(helloTimer);
        return;
      }
      if (!conn.room || !conn.playerId) {
        send({ t: 'error', code: 'not-joined', message: 'send hello first' });
        return;
      }
      if (msg.t === 'class') conn.room.chooseClass(conn.playerId, msg.classId);
      else conn.room.receiveInputs(conn.playerId, msg.inputs);
    });
    ws.on('close', () => {
      clearTimeout(helloTimer);
      conns.delete(conn);
      if (conn.room && conn.playerId) conn.room.detach(conn.playerId, link, clock());
    });
  });

  // Heartbeat: a client that missed a whole interval is dropped (its fighter waits for a resume).
  const heartbeat = setInterval(() => {
    for (const c of conns) {
      if (!c.alive) {
        c.ws.terminate();
        continue;
      }
      c.alive = false;
      c.ws.ping();
    }
  }, NET.heartbeatMs);

  // Fixed-step simulation loop.
  const stepper = createFixedStepper(1 / NET.simHz);
  let last = clock();
  const loop = setInterval(
    () => {
      const now = clock();
      const elapsed = now - last;
      last = now;
      if (manager.roomCount === 0) return;
      stepper.advance(elapsed, (dt) => {
        const t0 = performance.now();
        manager.tick(dt, now);
        tickStats.record(performance.now() - t0, clock());
      });
    },
    opts.loopIntervalMs ?? 1000 / NET.simHz / 2,
  );

  await new Promise<void>((resolve) => http.listen(opts.port, opts.host ?? '0.0.0.0', resolve));
  const port = (http.address() as AddressInfo).port;

  return {
    http,
    manager,
    port,
    async close() {
      clearInterval(loop);
      clearInterval(heartbeat);
      for (const c of conns) c.ws.terminate();
      await new Promise<void>((resolve) => wss.close(() => resolve()));
      await new Promise<void>((resolve) => http.close(() => resolve()));
    },
  };
}
