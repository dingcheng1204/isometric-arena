// Client ↔ game-server messages (JSON over WebSocket). Shared so both sides agree on the shapes.
// The server treats every client message as untrusted: parseClientMessage validates and normalises it.
// See docs/NETWORK_PROTOCOL.md for the flow.

import { isClassId, type ClassId } from './classConfig';
import { MATCH, SIM_HZ } from './constants';
import type { PlayerInput } from './input';
import type { MatchState } from './match';
import type { CombatEvent, CombatWorld, Fighter, Projectile } from './world';

/** Bump when a change makes old clients and servers misunderstand each other. */
export const PROTOCOL_VERSION = 1;

/**
 * Server behaviours added after protocol v1 shipped, listed on /healthz. Deployed-site tests use it to tell
 * whether the live server already runs the code they test (it deploys after merge; web previews don't wait).
 */
export const SERVER_FEATURES = [
  'private-rooms',
  'away-players',
  'fair-respawn',
  'resume-fresh-seq',
  'matches',
  'custom-match-length',
  // The gameplay numbers the client predicts with (Phase 6a speeds, dash, missiles, knockback). A client and
  // server with different tuning disagree on every step, so online tests need the same tuning on both.
  'tuning-v2',
  // Four classes with Q / E / R and class dashes; `class` messages and hello.classId (Phase 6b).
  'classes',
] as const;
export type ServerFeature = (typeof SERVER_FEATURES)[number];

export const NET = {
  /** The server simulates at the client's rate, so predicted and authoritative steps match exactly. */
  simHz: SIM_HZ,
  /** World snapshots per second sent to each client. */
  snapshotHz: 20,
  /** Remote fighters are drawn this far in the past, between two received snapshots (seconds). */
  interpolationDelay: 0.1,
  /** A player's queued inputs beyond this are dropped (oldest first) so lag can't pile up (steps). */
  /** Inputs the server waits to have queued before applying a player's input (absorbs delivery jitter). */
  inputBufferTicks: 2,
  /** ~0.27 s of input: absorbs a short network stall without dropping inputs. */
  maxQueuedInputs: 16,
  /** Most inputs accepted in one message. */
  maxInputsPerMessage: 30,
  /** Largest client message accepted, bytes. */
  maxMessageBytes: 8 * 1024,
  maxNameLength: 16,
  /** Aim distances beyond this are capped (no skill reaches further). */
  maxAimDist: 20,
  /** Private room names (?room=…): lowercase letters, digits and dashes. */
  maxRoomNameLength: 24,
  /** A disconnected player keeps their fighter for this long and can resume with their token (seconds). */
  resumeGraceSeconds: 30,
  /** Server pings every this many ms; a client silent for 3 intervals is dropped. */
  heartbeatMs: 5000,
} as const;

export type ClientMessage =
  /**
   * `room`: join (or open) the private room with this name instead of a public one. `matchSeconds`: match
   * length for a private room this hello opens (MATCH.minCustomSeconds–maxCustomSeconds; ignored otherwise).
   */
  | {
      t: 'hello';
      protocol: number;
      name: string;
      resumeToken?: string;
      room?: string;
      matchSeconds?: number;
      /** Class to play (Phase 6b; missing → DEFAULT_CLASS). Ignored when resuming. */
      classId?: ClassId;
    }
  | { t: 'input'; inputs: PlayerInput[] }
  /** Pick another class: at once between matches, otherwise from the next respawn. */
  | { t: 'class'; classId: ClassId }
  | { t: 'ping'; clientTime: number };

export interface SnapshotMessage {
  t: 'snapshot';
  tick: number;
  /** Server world time after this tick, seconds. */
  time: number;
  /** Last input seq the server applied for the receiving player (0 = none yet). */
  ackSeq: number;
  fighters: Fighter[];
  projectiles: Projectile[];
  /** Events since the previous snapshot. */
  events: CombatEvent[];
  /** Display names by fighter id; present when someone joined, left or renamed. */
  names?: Record<string, string>;
  /** The room's match (Phase 5 servers; absent from older ones, which clients treat as free play). */
  match?: MatchState;
}

export type ErrorCode = 'protocol' | 'full' | 'bad-message' | 'not-joined';

export type ServerMessage =
  | {
      t: 'welcome';
      protocol: number;
      playerId: string;
      roomId: string;
      resumeToken: string;
      simHz: number;
      snapshotHz: number;
      world: CombatWorld;
      names: Record<string, string>;
      match?: MatchState;
    }
  | SnapshotMessage
  | { t: 'pong'; clientTime: number; serverTime: number }
  | { t: 'error'; code: ErrorCode; message: string };

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isFiniteNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Trims, strips control characters and caps the length; empty → "Player". */
export function sanitizeName(raw: unknown): string {
  const s = typeof raw === 'string' ? raw : '';
  // Drop control characters (C0 and DEL) without a regex.
  const visible = Array.from(s)
    .filter((ch) => {
      const c = ch.codePointAt(0)!;
      return c >= 0x20 && c !== 0x7f;
    })
    .join('');
  const cleaned = visible.trim().slice(0, NET.maxNameLength);
  return cleaned || 'Player';
}

/** Validates one input from the network; null if malformed. Normalises the aim angle to (-π, π]. */
export function parseInput(v: unknown): PlayerInput | null {
  if (!isObj(v)) return null;
  const { seq, aimAngle } = v;
  if (!Number.isSafeInteger(seq) || (seq as number) < 0) return null;
  if (!isFiniteNum(aimAngle)) return null;
  const bools = ['up', 'down', 'left', 'right', 'attack', 'skill', 'dash'] as const;
  for (const k of bools) if (typeof v[k] !== 'boolean') return null;
  // Phase 6b: E, R and aim distance. Optional, so clients from before classes still parse.
  for (const k of ['ability', 'ult', 'evade'] as const)
    if (v[k] !== undefined && typeof v[k] !== 'boolean') return null;
  if (v.aimDist !== undefined && (!isFiniteNum(v.aimDist) || v.aimDist < 0)) return null;
  const input: PlayerInput = {
    seq: seq as number,
    aimAngle: Math.atan2(Math.sin(aimAngle), Math.cos(aimAngle)),
    up: v.up as boolean,
    down: v.down as boolean,
    left: v.left as boolean,
    right: v.right as boolean,
    attack: v.attack as boolean,
    skill: v.skill as boolean,
    dash: v.dash as boolean,
    ability: v.ability === true,
    ult: v.ult === true,
  };
  if (v.evade === true) input.evade = true;
  if (v.aimDist !== undefined) input.aimDist = Math.min(NET.maxAimDist, v.aimDist as number);
  return input;
}

/** Parses and validates a raw client message. Returns null for anything malformed or oversized. */
const ROOM_NAME = new RegExp(`^[a-z0-9-]{1,${NET.maxRoomNameLength}}$`);

/** Turns what someone typed (?room=My Room!) into a valid private room name, or '' if nothing is left. */
export function sanitizeRoomName(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, NET.maxRoomNameLength)
    .replace(/-+$/, '');
}

export function parseClientMessage(raw: string): ClientMessage | null {
  if (raw.length > NET.maxMessageBytes) return null;
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isObj(v)) return null;
  switch (v.t) {
    case 'hello': {
      if (!Number.isSafeInteger(v.protocol)) return null;
      const msg: ClientMessage = { t: 'hello', protocol: v.protocol as number, name: sanitizeName(v.name) };
      if (typeof v.resumeToken === 'string' && v.resumeToken.length > 0 && v.resumeToken.length <= 64) {
        msg.resumeToken = v.resumeToken;
      }
      if (v.room !== undefined) {
        if (typeof v.room !== 'string' || !ROOM_NAME.test(v.room)) return null;
        msg.room = v.room;
      }
      if (v.matchSeconds !== undefined) {
        const n = v.matchSeconds;
        if (
          typeof n !== 'number' ||
          !Number.isInteger(n) ||
          n < MATCH.minCustomSeconds ||
          n > MATCH.maxCustomSeconds
        ) {
          return null;
        }
        msg.matchSeconds = n;
      }
      if (v.classId !== undefined) {
        if (!isClassId(v.classId)) return null;
        msg.classId = v.classId;
      }
      return msg;
    }
    case 'class':
      return isClassId(v.classId) ? { t: 'class', classId: v.classId } : null;
    case 'input': {
      if (!Array.isArray(v.inputs) || v.inputs.length === 0 || v.inputs.length > NET.maxInputsPerMessage)
        return null;
      const inputs: PlayerInput[] = [];
      for (const item of v.inputs) {
        const input = parseInput(item);
        if (!input) return null;
        inputs.push(input);
      }
      return { t: 'input', inputs };
    }
    case 'ping':
      return isFiniteNum(v.clientTime) ? { t: 'ping', clientTime: v.clientTime } : null;
    default:
      return null;
  }
}

/** Client side: the server is trusted, so only the message kind is checked. */
export function parseServerMessage(raw: string): ServerMessage | null {
  try {
    const v: unknown = JSON.parse(raw);
    return isObj(v) && typeof v.t === 'string' ? (v as unknown as ServerMessage) : null;
  } catch {
    return null;
  }
}
