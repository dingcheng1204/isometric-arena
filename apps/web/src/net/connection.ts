// WebSocket connection to the game server: hello/welcome, resume after a drop (exponential backoff),
// batched input sending and a ping for the round-trip time. Game logic lives in NetModel.

import {
  parseServerMessage,
  PROTOCOL_VERSION,
  type ClassId,
  type ClientMessage,
  type PlayerInput,
  type ServerMessage,
} from '@arena/shared';

export type ConnectionStatus = 'connecting' | 'online' | 'reconnecting' | 'failed';

export interface ConnectionHandlers {
  onMessage(msg: ServerMessage): void;
  onStatus(status: ConnectionStatus, detail?: string): void;
}

const RESUME_KEY = 'arena.resumeToken';
const MAX_BACKOFF_MS = 10_000;
const PING_MS = 2000;

export class Connection {
  private ws: WebSocket | null = null;
  private outbox: PlayerInput[] = [];
  private backoffMs = 500;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private closedByUser = false;
  private fatal = false;
  /** Smoothed round-trip time, ms (null until measured). */
  rttMs: number | null = null;

  constructor(
    private readonly url: string,
    private readonly name: string,
    private readonly handlers: ConnectionHandlers,
    /** Private room to join (?room=), or undefined for public play. */
    private readonly room?: string,
    /** Match length for the private room, if this page opens it (?match=). */
    private readonly matchSeconds?: number,
    /** Class to join as (updated by chooseClass, so a reconnect that joins anew keeps the pick). */
    private classId?: ClassId,
  ) {
    this.open();
  }

  /** Queues an input; sent with the rest on flush() (once per frame). */
  queueInput(input: PlayerInput): void {
    this.outbox.push(input);
  }

  flush(): void {
    if (!this.outbox.length || this.ws?.readyState !== WebSocket.OPEN) return;
    // Keep messages under the server's per-message limit.
    while (this.outbox.length) this.send({ t: 'input', inputs: this.outbox.splice(0, 30) });
  }

  /** Asks the server to switch class (and remembers it for the next hello). */
  chooseClass(classId: ClassId): void {
    this.classId = classId;
    if (this.ws?.readyState === WebSocket.OPEN) this.send({ t: 'class', classId });
  }

  close(): void {
    this.closedByUser = true;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.ws?.close(1000, 'bye');
  }

  private open(): void {
    this.handlers.onStatus(this.ws ? 'reconnecting' : 'connecting');
    const ws = new WebSocket(this.url);
    this.ws = ws;
    ws.addEventListener('open', () => {
      this.backoffMs = 500;
      const resumeToken = readToken();
      this.send({
        t: 'hello',
        protocol: PROTOCOL_VERSION,
        name: this.name,
        ...(resumeToken ? { resumeToken } : {}),
        ...(this.room ? { room: this.room } : {}),
        ...(this.room && this.matchSeconds ? { matchSeconds: this.matchSeconds } : {}),
        ...(this.classId ? { classId: this.classId } : {}),
      });
      this.pingTimer = setInterval(() => this.send({ t: 'ping', clientTime: performance.now() }), PING_MS);
    });
    ws.addEventListener('message', (ev) => {
      const msg = typeof ev.data === 'string' ? parseServerMessage(ev.data) : null;
      if (!msg) return;
      if (msg.t === 'welcome') {
        writeToken(msg.resumeToken);
        this.outbox = []; // inputs from before the (re)join are meaningless now
        this.handlers.onStatus('online');
      } else if (msg.t === 'pong') {
        const rtt = performance.now() - msg.clientTime;
        this.rttMs = this.rttMs === null ? rtt : this.rttMs * 0.8 + rtt * 0.2;
      } else if (msg.t === 'error' && msg.code === 'protocol') {
        this.fatal = true;
        this.handlers.onStatus('failed', 'This page is out of date for the game server — reload to update.');
      } else if (msg.t === 'error' && msg.code === 'full') {
        this.fatal = true;
        this.handlers.onStatus('failed', `Room "${this.room ?? ''}" is full (8 players).`);
      }
      this.handlers.onMessage(msg);
    });
    ws.addEventListener('close', () => {
      if (this.pingTimer) clearInterval(this.pingTimer);
      if (this.closedByUser || this.fatal) return;
      this.handlers.onStatus('reconnecting');
      this.retryTimer = setTimeout(() => this.open(), this.backoffMs);
      this.backoffMs = Math.min(this.backoffMs * 2, MAX_BACKOFF_MS);
    });
  }

  private send(msg: ClientMessage): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }
}

// The resume token is per tab (sessionStorage): two tabs are two players; a reload resumes the same one.
function readToken(): string | null {
  try {
    return sessionStorage.getItem(RESUME_KEY);
  } catch {
    return null;
  }
}

function writeToken(token: string): void {
  try {
    sessionStorage.setItem(RESUME_KEY, token);
  } catch {
    /* storage unavailable: resume just won't survive a reload */
  }
}
