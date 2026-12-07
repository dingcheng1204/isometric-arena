// Client-side model of an online match, with no sockets or DOM (unit-testable):
//  - the local player is PREDICTED: each input is applied immediately with the same applyPlayerStep the server
//    uses, and kept until the server acknowledges it;
//  - on every snapshot the local player is RECONCILED: reset to the server's state, then the unacknowledged
//    inputs are replayed on top. Any leftover difference is smoothed out visually instead of snapping;
//  - REMOTE fighters are INTERPOLATED NET.interpolationDelay behind the newest snapshot;
//  - projectiles fly in straight lines, so they're extrapolated from the newest snapshot to "now".

import {
  applyPlayerStep,
  NET,
  matchActionsAllowed,
  type ArenaMap,
  type CombatEvent,
  type Fighter,
  type MatchState,
  type PlayerInput,
  type Projectile,
  type ServerMessage,
  type SnapshotMessage,
} from '@arena/shared';

type Welcome = Extract<ServerMessage, { t: 'welcome' }>;

export interface RenderFighter {
  f: Fighter;
  x: number;
  y: number;
}

export interface RenderProjectile {
  id: string;
  ownerId: string;
  x: number;
  y: number;
  radius: number;
  skill?: string;
}

export interface NetFrame {
  /** Estimated current server time (for effects and countdowns). */
  time: number;
  fighters: RenderFighter[];
  projectiles: RenderProjectile[];
}

interface Buffered {
  time: number;
  fighters: Map<string, Fighter>;
}

/** Corrections larger than this (tiles) are snapped, not smoothed (respawn, being shoved by a wall). */
const SNAP_DISTANCE = 1.5;
/** Time constant of the visual error smoothing, seconds. */
const SMOOTHING_SECONDS = 0.1;
/** Snapshots kept for interpolation, seconds of history. */
const BUFFER_SECONDS = 1;

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

export class NetModel {
  readonly playerId: string;
  readonly roomId: string;
  names: Record<string, string>;
  /** Predicted local player (simulation state). */
  self: Fighter;
  /**
   * Inputs sent but not yet acknowledged by the server; `applied` is false for inputs made while the match
   * froze actions (countdown, results), which the server also uses up without effect.
   */
  private pending: Array<{ input: PlayerInput; applied: boolean }> = [];
  /** The room's match, from the latest snapshot (null: a server without matches, i.e. free play). */
  match: MatchState | null;
  private predTime: number;
  private prevX: number;
  private prevY: number;
  /** Visual offset left over from reconciliation, decays to zero. */
  private errX = 0;
  private errY = 0;
  private buffer: Buffered[] = [];
  private latest: SnapshotMessage | null = null;
  /** serverTime ≈ clock + offset (smoothed). */
  private clockOffset: number | null = null;
  private events: CombatEvent[] = [];
  /** Largest reconciliation correction seen in the last snapshot (tiles), for debugging and tests. */
  lastCorrection = 0;
  lastAckSeq = 0;

  constructor(
    welcome: Welcome,
    private readonly map: ArenaMap,
    private readonly dt: number,
    nowSec: number,
  ) {
    this.playerId = welcome.playerId;
    this.roomId = welcome.roomId;
    this.names = { ...welcome.names };
    this.match = welcome.match ?? null;
    const me = welcome.world.fighters.find((f) => f.id === welcome.playerId);
    if (!me) throw new Error('welcome without own fighter');
    this.self = clone(me);
    this.prevX = this.self.x;
    this.prevY = this.self.y;
    this.predTime = welcome.world.time;
    this.buffer.push({
      time: welcome.world.time,
      fighters: new Map(welcome.world.fighters.map((f) => [f.id, clone(f)])),
    });
    this.clockOffset = welcome.world.time - nowSec;
  }

  /** Applies one local input immediately (prediction). Call once per fixed step, then send the input. */
  localStep(input: PlayerInput): void {
    this.prevX = this.self.x;
    this.prevY = this.self.y;
    const applied = !this.match || matchActionsAllowed(this.match);
    this.pending.push({ input, applied });
    if (this.pending.length > 240) this.pending.shift(); // 4 s with no ack: something is badly wrong
    this.predTime += this.dt;
    if (applied && this.self.alive) applyPlayerStep(this.self, input, this.dt, this.predTime, this.map, null);
  }

  onSnapshot(snap: SnapshotMessage, nowSec: number): void {
    if (this.latest && snap.tick <= this.latest.tick) return; // out of order / duplicate
    this.latest = snap;
    this.lastAckSeq = snap.ackSeq;
    if (snap.names) this.names = { ...snap.names };
    if (snap.match) this.match = snap.match;
    this.events.push(...snap.events);

    // Clock: the newest snapshot's time is "server now" at receipt (minus one-way latency, which is folded
    // into the interpolation delay). Smooth, but never let the estimate run behind the newest snapshot.
    const offset = snap.time - nowSec;
    this.clockOffset =
      this.clockOffset === null ? offset : this.clockOffset + (offset - this.clockOffset) * 0.1;
    if (this.clockOffset < offset - 0.25) this.clockOffset = offset;

    this.buffer.push({ time: snap.time, fighters: new Map(snap.fighters.map((f) => [f.id, f])) });
    while (this.buffer.length > 2 && this.buffer[1]!.time < snap.time - BUFFER_SECONDS) this.buffer.shift();

    // Reconcile the local player.
    const server = snap.fighters.find((f) => f.id === this.playerId);
    if (!server) return;
    const beforeX = this.renderSelfX(1);
    const beforeY = this.renderSelfY(1);
    this.pending = this.pending.filter((p) => p.input.seq > snap.ackSeq);
    const replayed = clone(server);
    let t = snap.time;
    for (const p of this.pending) {
      t += this.dt;
      if (p.applied && replayed.alive) applyPlayerStep(replayed, p.input, this.dt, t, this.map, null);
    }
    this.lastCorrection = Math.hypot(replayed.x - this.self.x, replayed.y - this.self.y);
    this.self = replayed;
    this.predTime = t;
    this.prevX = replayed.x;
    this.prevY = replayed.y;
    // Keep the player where they were drawn and ease into the corrected position.
    const ex = beforeX - replayed.x;
    const ey = beforeY - replayed.y;
    if (Math.hypot(ex, ey) > SNAP_DISTANCE || !replayed.alive) {
      this.errX = 0;
      this.errY = 0;
    } else {
      this.errX = ex;
      this.errY = ey;
    }
  }

  /** Events received since the last call. */
  drainEvents(): CombatEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  serverNow(nowSec: number): number {
    return nowSec + (this.clockOffset ?? 0);
  }

  pendingCount(): number {
    return this.pending.length;
  }

  /** What to draw now. `alpha` interpolates the local player between its last two predicted steps. */
  frame(nowSec: number, alpha: number, frameDt: number): NetFrame {
    const decay = Math.exp(-Math.max(0, frameDt) / SMOOTHING_SECONDS);
    this.errX *= decay;
    this.errY *= decay;
    const serverNow = this.serverNow(nowSec);
    const renderTime = serverNow - NET.interpolationDelay;

    const fighters: RenderFighter[] = [];
    const newest = this.buffer[this.buffer.length - 1]!;
    for (const [id, latest] of newest.fighters) {
      if (id === this.playerId) continue;
      const p = this.interpolate(id, renderTime) ?? { x: latest.x, y: latest.y };
      fighters.push({ f: latest, x: p.x, y: p.y });
    }
    fighters.push({ f: this.self, x: this.renderSelfX(alpha), y: this.renderSelfY(alpha) });

    const projectiles: RenderProjectile[] = [];
    if (this.latest) {
      const ahead = Math.max(0, serverNow - this.latest.time);
      for (const p of this.latest.projectiles as Projectile[]) {
        const fly = Math.min(ahead, Math.max(0, p.expiresAt - this.latest.time));
        projectiles.push({
          id: p.id,
          ownerId: p.ownerId,
          x: p.x + p.vx * fly,
          y: p.y + p.vy * fly,
          radius: p.radius,
          skill: p.skill,
        });
      }
    }
    return { time: serverNow, fighters, projectiles };
  }

  private renderSelfX(alpha: number): number {
    return this.prevX + (this.self.x - this.prevX) * alpha + this.errX;
  }

  private renderSelfY(alpha: number): number {
    return this.prevY + (this.self.y - this.prevY) * alpha + this.errY;
  }

  /** Position of a remote fighter at `time`, between the two buffered snapshots around it. */
  private interpolate(id: string, time: number): { x: number; y: number } | null {
    const b = this.buffer;
    for (let i = b.length - 1; i > 0; i--) {
      const older = b[i - 1]!;
      const newer = b[i]!;
      if (older.time <= time && time <= newer.time) {
        const a = older.fighters.get(id);
        const c = newer.fighters.get(id);
        if (!a || !c) return c ? { x: c.x, y: c.y } : null;
        // Don't slide across a respawn teleport.
        if (a.alive !== c.alive || Math.hypot(c.x - a.x, c.y - a.y) > SNAP_DISTANCE * 2)
          return { x: c.x, y: c.y };
        const k = newer.time > older.time ? (time - older.time) / (newer.time - older.time) : 1;
        return { x: a.x + (c.x - a.x) * k, y: a.y + (c.y - a.y) * k };
      }
    }
    // Older than everything buffered → oldest; newer than everything → newest (no extrapolation).
    const first = b[0]!.fighters.get(id);
    const last = b[b.length - 1]!.fighters.get(id);
    if (time < b[0]!.time && first) return { x: first.x, y: first.y };
    return last ? { x: last.x, y: last.y } : null;
  }
}
