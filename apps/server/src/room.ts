// One match room: up to MAX_PLAYERS players sharing one authoritative CombatWorld, playing matches
// (waiting → countdown → playing → results, see @arena/shared match.ts).
// The room is pure logic driven by tick(): no sockets or timers here, so it is unit-testable. Players talk
// to it through a ClientLink (send/close) that the WebSocket layer supplies.

import {
  addFighter,
  DEFAULT_CLASS,
  setClass,
  type ClassId,
  cloneWorld,
  createMatch,
  createWorld,
  findFighter,
  DEFAULT_MATCH_TIMINGS,
  DUMMY_PATROL_SPEED,
  matchActionsAllowed,
  MAX_PLAYERS,
  NET,
  NO_INPUT,
  PROTOCOL_VERSION,
  rankPlayers,
  removeFighter,
  resetForMatch,
  setAway,
  stepMatch,
  stepWorld,
  type ArenaMap,
  type CombatEvent,
  type CombatWorld,
  type FighterSpec,
  type InputsById,
  type MatchState,
  type MatchTimings,
  type PlayerInput,
  type ServerMessage,
} from '@arena/shared';

export interface ClientLink {
  send(msg: ServerMessage): void;
  close(code: number, reason: string): void;
}

export interface PlayerSlot {
  playerId: string;
  name: string;
  resumeToken: string;
  link: ClientLink | null;
  /** Inputs received but not yet applied, in seq order. */
  queue: PlayerInput[];
  /**
   * True while refilling the jitter buffer (at join, and after the queue ran dry): the player holds until
   * NET.inputBufferTicks inputs are queued. Inputs are never repeated or invented, so the server applies
   * exactly the inputs the client predicted with.
   */
  buffering: boolean;
  /** Highest seq applied. */
  ackSeq: number;
  /** Highest seq received (queued or applied). */
  lastReceivedSeq: number;
  /** Server clock (s) when the connection dropped, or null while connected. */
  disconnectedAt: number | null;
}

export interface RoomOptions {
  /** Add the two training dummies (handy when playing alone). */
  withDummies?: boolean;
  /** Creates resume tokens (injected so tests are deterministic). */
  newToken: () => string;
  /** Match phase lengths (default: 5 s countdown, 5 min match, 12 s results). */
  timings?: MatchTimings;
}

/**
 * Practice targets in the middle of the pillar ring, out of the lanes between spawns. Only while waiting for
 * a match (free practice): they leave when a countdown starts, so nobody farms them for match kills.
 */
const TRAINING_DUMMIES: FighterSpec[] = [
  { id: 'dummy-still', kind: 'dummy', x: 15.5, y: 15.5 },
  {
    id: 'dummy-patrol',
    kind: 'dummy',
    x: 14.5,
    y: 13.5,
    patrol: { ax: 14.5, ay: 13.5, bx: 16.5, by: 13.5, speed: DUMMY_PATROL_SPEED },
  },
];

export class Room {
  readonly world: CombatWorld;
  readonly match: MatchState = createMatch();
  private readonly timings: MatchTimings;
  private readonly slots = new Map<string, PlayerSlot>();
  private pendingEvents: CombatEvent[] = [];
  private namesDirty = false;
  private nextPlayerNumber = 1;
  private ticksSinceSnapshot = 0;
  private readonly ticksPerSnapshot = Math.max(1, Math.round(NET.simHz / NET.snapshotHz));

  constructor(
    readonly id: string,
    private readonly map: ArenaMap,
    private readonly options: RoomOptions,
  ) {
    this.timings = options.timings ?? DEFAULT_MATCH_TIMINGS;
    this.world = createWorld(options.withDummies ? TRAINING_DUMMIES : []);
  }

  /** Every player slot (connected or away), in join order. */
  players(): PlayerSlot[] {
    return [...this.slots.values()];
  }

  get playerCount(): number {
    return this.slots.size;
  }

  get connectedCount(): number {
    let n = 0;
    for (const s of this.slots.values()) if (s.link) n += 1;
    return n;
  }

  get isFull(): boolean {
    return this.slots.size >= MAX_PLAYERS;
  }

  get isEmpty(): boolean {
    return this.slots.size === 0;
  }

  /** Display names of every player (and the dummies) by fighter id. */
  names(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const f of this.world.fighters) if (f.kind !== 'player') out[f.id] = 'Training dummy';
    for (const s of this.slots.values()) out[s.playerId] = s.name;
    return out;
  }

  /** Adds a player at a free spawn and sends them the welcome message. */
  join(name: string, link: ClientLink, classId: ClassId = DEFAULT_CLASS): PlayerSlot {
    if (this.isFull) throw new Error('room is full');
    const playerId = `p${this.nextPlayerNumber++}`;
    const spawn = this.freeSpawn();
    addFighter(this.world, { id: playerId, kind: 'player', x: spawn.x, y: spawn.y, classId });
    const slot: PlayerSlot = {
      playerId,
      name,
      resumeToken: this.options.newToken(),
      link,
      queue: [],
      buffering: true,
      ackSeq: 0,
      lastReceivedSeq: 0,
      disconnectedAt: null,
    };
    this.slots.set(playerId, slot);
    this.namesDirty = true;
    this.welcome(slot);
    return slot;
  }

  /**
   * A player picks a class: straight away outside a running match (free practice, countdown, results),
   * otherwise from their next respawn, so nobody swaps kits mid-fight.
   */
  chooseClass(playerId: string, classId: ClassId): void {
    if (!this.slots.has(playerId)) return;
    setClass(this.world, playerId, classId, this.match.phase !== 'playing');
  }

  /** Reattaches a reconnecting player by resume token. Returns null if the token is unknown here. */
  resume(token: string, link: ClientLink): PlayerSlot | null {
    for (const slot of this.slots.values()) {
      if (slot.resumeToken !== token) continue;
      slot.link?.close(4000, 'resumed elsewhere');
      slot.link = link;
      slot.disconnectedAt = null;
      slot.queue = [];
      slot.buffering = true;
      // A new connection starts a new input sequence (a reloaded page counts from 1 again).
      slot.lastReceivedSeq = 0;
      slot.ackSeq = 0;
      setAway(this.world, slot.playerId, false);
      this.welcome(slot);
      return slot;
    }
    return null;
  }

  /**
   * A socket closed: keep the fighter (standing still and away: untouchable) for the resume grace period.
   * Ignored if the player has
   * already resumed on a newer connection (the old socket's close arrives after the new one attached).
   */
  detach(playerId: string, link: ClientLink, nowSec: number): void {
    const slot = this.slots.get(playerId);
    if (!slot || slot.link !== link) return;
    slot.link = null;
    slot.disconnectedAt = nowSec;
    slot.queue = [];
    slot.buffering = true;
    setAway(this.world, playerId, true);
  }

  /** Removes a player immediately. */
  leave(playerId: string): void {
    if (!this.slots.delete(playerId)) return;
    removeFighter(this.world, playerId);
    this.namesDirty = true;
  }

  /** Queues inputs from a player. Old or duplicate seqs are ignored; the queue is capped (oldest dropped). */
  receiveInputs(playerId: string, inputs: PlayerInput[]): void {
    const slot = this.slots.get(playerId);
    if (!slot || !slot.link) return;
    for (const input of inputs) {
      if (input.seq <= slot.lastReceivedSeq) continue;
      slot.queue.push(input);
      slot.lastReceivedSeq = input.seq;
    }
    if (slot.queue.length > NET.maxQueuedInputs) {
      slot.queue.splice(0, slot.queue.length - NET.maxQueuedInputs);
    }
  }

  /** One simulation step (dt = 1/simHz), then a snapshot to every connected player when one is due. */
  tick(dt: number, nowSec: number): void {
    this.stepMatchFlow();
    const frozen = !matchActionsAllowed(this.match);
    const inputs: InputsById = {};
    for (const slot of this.slots.values()) {
      if (!slot.link) {
        inputs[slot.playerId] = NO_INPUT;
        continue;
      }
      if (slot.buffering && slot.queue.length < NET.inputBufferTicks) {
        inputs[slot.playerId] = null;
        continue;
      }
      slot.buffering = false;
      const next = slot.queue.shift();
      if (!next) {
        slot.buffering = true;
        inputs[slot.playerId] = null;
        continue;
      }
      slot.ackSeq = next.seq;
      // Countdown and results: the input is used up (and acked, so the client stays in step) but does nothing.
      inputs[slot.playerId] = frozen ? null : next;
    }
    stepWorld(this.world, inputs, dt, this.map);
    if (this.world.events.length) this.pendingEvents.push(...this.world.events);

    for (const slot of [...this.slots.values()]) {
      if (slot.disconnectedAt !== null && nowSec - slot.disconnectedAt >= NET.resumeGraceSeconds) {
        this.leave(slot.playerId);
      }
    }

    this.ticksSinceSnapshot += 1;
    if (this.ticksSinceSnapshot >= this.ticksPerSnapshot) {
      this.ticksSinceSnapshot = 0;
      this.broadcastSnapshot();
    }
  }

  /** Advances the match; resets the world when a match starts and records the ranking when it ends. */
  private stepMatchFlow(): void {
    const transition = stepMatch(this.match, this.connectedCount, this.world.time, this.timings);
    if (this.options.withDummies && transition) this.placeDummies(this.match.phase === 'waiting');
    // Shots still in the air from free practice don't fly into the countdown.
    if (transition === 'countdown') {
      this.world.projectiles = [];
      this.world.zones = [];
    }
    if (transition === 'start') {
      resetForMatch(this.world, this.map);
    } else if (transition === 'end') {
      this.world.projectiles = [];
      this.world.zones = [];
      this.match.results = rankPlayers(
        this.world.fighters
          .filter((f) => f.kind === 'player')
          .map((f) => ({
            playerId: f.id,
            name: this.slots.get(f.id)?.name ?? f.id,
            kills: f.kills,
            deaths: f.deaths,
            damage: f.damageDealt,
          })),
      );
    }
  }

  private placeDummies(present: boolean): void {
    for (const spec of TRAINING_DUMMIES) {
      const there = findFighter(this.world, spec.id) !== undefined;
      if (present && !there) addFighter(this.world, spec);
      if (!present && there) removeFighter(this.world, spec.id);
    }
  }

  private broadcastSnapshot(): void {
    const names = this.namesDirty ? this.names() : undefined;
    this.namesDirty = false;
    const events = this.pendingEvents;
    this.pendingEvents = [];
    for (const slot of this.slots.values()) {
      if (!slot.link) continue;
      slot.link.send({
        t: 'snapshot',
        tick: this.world.tick,
        time: this.world.time,
        ackSeq: slot.ackSeq,
        fighters: this.world.fighters,
        projectiles: this.world.projectiles,
        events,
        match: this.match,
        ...(names ? { names } : {}),
      });
    }
  }

  private welcome(slot: PlayerSlot): void {
    slot.link?.send({
      t: 'welcome',
      protocol: PROTOCOL_VERSION,
      playerId: slot.playerId,
      roomId: this.id,
      resumeToken: slot.resumeToken,
      simHz: NET.simHz,
      snapshotHz: NET.snapshotHz,
      world: cloneWorld(this.world),
      names: this.names(),
      match: this.match,
    });
  }

  /** The lowest-numbered map spawn no player is using; falls back to cycling through them. */
  private freeSpawn(): { x: number; y: number } {
    const used = new Set(
      this.world.fighters.filter((f) => f.kind === 'player').map((f) => `${f.homeX},${f.homeY}`),
    );
    const free = this.map.spawns.find((s) => !used.has(`${s.x},${s.y}`));
    return free ?? this.map.spawns[this.slots.size % this.map.spawns.length]!;
  }
}
