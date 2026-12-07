// Online play: the game server runs the simulation; this session predicts the local player, reconciles with
// server snapshots and interpolates everyone else (NetModel), over a Connection.

import { NET_UI } from '../config/gameConfig';
import {
  SIM_DT,
  type ArenaMap,
  type ClassId,
  type Fighter,
  type MatchState,
  type PlayerInput,
  type Recording,
} from '@arena/shared';
import { Connection, type ConnectionStatus } from '../../net/connection';
import { NetModel } from '../../net/netModel';
import type { Frame, GameSession, SessionStatus } from './types';

export class NetSession implements GameSession {
  readonly mode = 'online' as const;
  private readonly conn: Connection;
  private model: NetModel | null = null;
  private connStatus: ConnectionStatus = 'connecting';
  /** Clock (s) when we last stopped being online, for the "server is waking up" hint. */
  private offlineSince: number;
  private failure = '';

  constructor(
    url: string,
    name: string,
    private readonly map: ArenaMap,
    private readonly clock: () => number = () => performance.now() / 1000,
    room?: string,
    matchSeconds?: number,
    classId?: ClassId,
  ) {
    this.offlineSince = clock();
    this.conn = new Connection(
      url,
      name,
      {
        onStatus: (s, detail) => {
          if (s !== 'online' && this.connStatus === 'online') this.offlineSince = this.clock();
          this.connStatus = s;
          if (detail) this.failure = detail;
        },
        onMessage: (msg) => {
          if (msg.t === 'welcome') {
            this.model = new NetModel(msg, this.map, SIM_DT, this.clock());
          } else if (msg.t === 'snapshot') {
            this.model?.onSnapshot(msg, this.clock());
          }
        },
      },
      room,
      matchSeconds,
      classId,
    );
  }

  chooseClass(classId: ClassId): void {
    this.conn.chooseClass(classId);
  }

  playerId(): string {
    return this.model?.playerId ?? '';
  }

  me(): Fighter | null {
    return this.model?.self ?? null;
  }

  status(): SessionStatus {
    if (this.connStatus === 'online' && !this.model) return 'connecting';
    return this.connStatus;
  }

  statusText(): string {
    const s = this.status();
    if (s === 'failed') return this.failure || 'Could not connect';
    if (s !== 'online' || !this.model) {
      const base = s === 'reconnecting' ? 'Reconnecting…' : 'Connecting…';
      return this.clock() - this.offlineSince > NET_UI.wakeHintSeconds
        ? `${base} the game server may be waking up (free hosting sleeps when idle, up to ~1 min)`
        : base;
    }
    const players = Object.keys(this.model.names).filter((id) => id.startsWith('p')).length;
    const rtt = this.conn.rttMs === null ? '' : ` · ${Math.round(this.conn.rttMs)} ms`;
    return `Online · room ${this.model.roomId} · ${players} player${players === 1 ? '' : 's'}${rtt}`;
  }

  match(): MatchState | null {
    return this.model?.match ?? null;
  }

  matchSecondsLeft(): number {
    const m = this.model?.match;
    if (!this.model || !m || m.phaseEndsAt < 0) return 0;
    return Math.max(0, m.phaseEndsAt - this.model.serverNow(this.clock()));
  }

  names(): Record<string, string> {
    return this.model?.names ?? {};
  }

  step(input: PlayerInput): void {
    if (!this.model || this.connStatus !== 'online') return;
    this.model.localStep(input);
    this.conn.queueInput(input);
  }

  frame(nowSec: number, alpha: number, frameDt: number): Frame {
    this.conn.flush();
    if (!this.model) return { time: 0, fighters: [], projectiles: [], events: [] };
    const f = this.model.frame(nowSec, alpha, frameDt);
    return { ...f, events: this.model.drainEvents() };
  }

  /** Diagnostics for tests: last reconciliation error and inputs in flight. */
  netStats(): { correction: number; pending: number; ackSeq: number; rttMs: number | null } | null {
    if (!this.model) return null;
    return {
      correction: this.model.lastCorrection,
      pending: this.model.pendingCount(),
      ackSeq: this.model.lastAckSeq,
      rttMs: this.conn.rttMs,
    };
  }

  recording(): Recording | null {
    return null;
  }

  destroy(): void {
    this.conn.close();
  }
}
