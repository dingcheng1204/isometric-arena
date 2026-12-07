// A bot that plays over a real WebSocket, like a browser: hello → welcome → snapshots in, inputs out
// (one per 60 Hz step, flushed in small batches). It keeps its own tally of the match's kills and deaths
// from the snapshot events, so tests and the load-test CLI can check the server's results against it.

import WebSocket from 'ws';
import {
  NET,
  PROTOCOL_VERSION,
  parseServerMessage,
  type ClientMessage,
  type CombatEvent,
  type Fighter,
  type MatchState,
  type PlayerInput,
  type RankRow,
  CLASS_IDS,
  type ClassId,
} from '@arena/shared';
import { BotBrain } from './brain';

export interface SocketBotOptions {
  url: string;
  name: string;
  /** Private room to join (bots normally play in their own room). */
  room?: string;
  /** Match length for the room, if this bot opens it. */
  matchSeconds?: number;
  /** Origin header (servers with an allowlist only accept known browser origins). */
  origin?: string;
  seed: number;
  /** Class to play (default: one picked from the seed). */
  classId?: ClassId;
}

export interface BotOutcome {
  playerId: string;
  results: RankRow[];
  /** Kills/deaths/damage per player id, counted from the events this bot saw during the match. */
  tally: Record<string, { kills: number; deaths: number; damage: number }>;
}

export class SocketBot {
  readonly brain: BotBrain;
  playerId = '';
  private ws: WebSocket | null = null;
  private fighters: Fighter[] = [];
  private time = 0;
  private match: MatchState | null = null;
  private seq = 0;
  private outbox: PlayerInput[] = [];
  private timer: NodeJS.Timeout | null = null;
  private tally: BotOutcome['tally'] = {};
  private countingMatch = false;

  constructor(private readonly opts: SocketBotOptions) {
    this.brain = new BotBrain(opts.seed);
  }

  /** Connects, plays, and resolves with the results of the first match that finishes. */
  play(timeoutMs: number): Promise<BotOutcome> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.opts.url, this.opts.origin ? { origin: this.opts.origin } : {});
      this.ws = ws;
      const fail = (err: Error) => {
        this.stop();
        reject(err);
      };
      const deadline = setTimeout(
        () => fail(new Error(`${this.opts.name}: no results within ${timeoutMs} ms`)),
        timeoutMs,
      );
      ws.on('error', (e) => fail(e as Error));
      ws.on('open', () =>
        this.send({
          t: 'hello',
          protocol: PROTOCOL_VERSION,
          name: this.opts.name,
          ...(this.opts.room ? { room: this.opts.room } : {}),
          ...(this.opts.matchSeconds ? { matchSeconds: this.opts.matchSeconds } : {}),
          classId: this.opts.classId ?? CLASS_IDS[this.opts.seed % CLASS_IDS.length],
        }),
      );
      ws.on('message', (data) => {
        const msg = parseServerMessage(data.toString());
        if (!msg) return;
        if (msg.t === 'error')
          return fail(new Error(`${this.opts.name}: server error ${msg.code}: ${msg.message}`));
        if (msg.t === 'welcome') {
          this.playerId = msg.playerId;
          this.fighters = msg.world.fighters;
          this.time = msg.world.time;
          this.match = msg.match ?? null;
          this.startInputs();
        } else if (msg.t === 'snapshot') {
          this.fighters = msg.fighters;
          this.time = msg.time;
          this.match = msg.match ?? null;
          const phase = this.match?.phase;
          // Count events from the match: snapshots while playing, plus the first one of the results (it
          // can still hold the last playing ticks). Nothing can die once the match is over.
          if (phase === 'playing' || (phase === 'results' && this.countingMatch)) this.count(msg.events);
          if (phase === 'playing') this.countingMatch = true;
          if (phase === 'results' && this.countingMatch && this.match?.results) {
            clearTimeout(deadline);
            this.stop();
            resolve({ playerId: this.playerId, results: this.match.results, tally: this.tally });
          }
        }
      });
    });
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.ws?.close();
  }

  private startInputs(): void {
    const stepMs = 1000 / NET.simHz;
    let last = performance.now();
    let owed = 0;
    this.timer = setInterval(() => {
      const now = performance.now();
      owed += (now - last) / stepMs;
      last = now;
      for (; owed >= 1; owed -= 1) {
        const me = this.fighters.find((f) => f.id === this.playerId);
        this.outbox.push(this.brain.next({ me, fighters: this.fighters, time: this.time }, ++this.seq));
      }
      if (this.outbox.length >= 3) {
        this.send({ t: 'input', inputs: this.outbox.splice(0, NET.maxInputsPerMessage) });
      }
    }, stepMs);
  }

  private count(events: readonly CombatEvent[]): void {
    const row = (id: string) => (this.tally[id] ??= { kills: 0, deaths: 0, damage: 0 });
    for (const e of events) {
      if (e.type === 'death') {
        if (!e.targetId.startsWith('p')) continue;
        row(e.targetId).deaths += 1;
        if (e.killerId && e.killerId !== e.targetId && e.killerId.startsWith('p')) row(e.killerId).kills += 1;
      } else if (e.type === 'hit' && e.sourceId.startsWith('p')) {
        row(e.sourceId).damage += e.damage;
      }
    }
  }

  private send(msg: ClientMessage): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }
}
