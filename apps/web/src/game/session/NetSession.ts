// Online play: the game server runs the simulation; this session predicts the local player, reconciles with
// server snapshots and interpolates everyone else (NetModel), over a Connection.

import { SIM_DT, type ArenaMap, type Fighter, type PlayerInput, type Recording } from '@arena/shared';
import { Connection, type ConnectionStatus } from '../../net/connection';
import { NetModel } from '../../net/netModel';
import type { Frame, GameSession, SessionStatus } from './types';

export class NetSession implements GameSession {
  readonly mode = 'online' as const;
  private readonly conn: Connection;
  private model: NetModel | null = null;
  private connStatus: ConnectionStatus = 'connecting';
  private failure = '';

  constructor(
    url: string,
    name: string,
    private readonly map: ArenaMap,
    private readonly clock: () => number = () => performance.now() / 1000,
  ) {
    this.conn = new Connection(url, name, {
      onStatus: (s, detail) => {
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
    });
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
    if (s !== 'online' || !this.model) return s === 'reconnecting' ? 'Reconnecting…' : 'Connecting…';
    const players = Object.keys(this.model.names).filter((id) => id.startsWith('p')).length;
    const rtt = this.conn.rttMs === null ? '' : ` · ${Math.round(this.conn.rttMs)} ms`;
    return `Online · room ${this.model.roomId} · ${players} player${players === 1 ? '' : 's'}${rtt}`;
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
