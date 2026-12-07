// A game session is where the simulation lives: locally (offline training) or on the game server (online).
// The scene only talks to this interface, so drawing, input and effects are the same in both modes.

import type { ClassId, CombatEvent, Fighter, PlayerInput, Recording, MatchState } from '@arena/shared';

export interface FrameFighter {
  f: Fighter;
  /** Render position (interpolated / predicted), world tiles. */
  x: number;
  y: number;
}

export interface FrameProjectile {
  id: string;
  ownerId: string;
  x: number;
  y: number;
  radius: number;
  /** Skill that fired it (arrow, knife, missile…), for its look. */
  skill?: string;
}

export interface Frame {
  /** Simulation time to use for effects and countdowns (estimated server time online). */
  time: number;
  fighters: FrameFighter[];
  projectiles: FrameProjectile[];
  /** Simulation events since the previous frame. */
  events: CombatEvent[];
}

export type SessionStatus = 'offline' | 'connecting' | 'online' | 'reconnecting' | 'failed';

export interface GameSession {
  readonly mode: 'offline' | 'online';
  /** The local player's fighter id (empty until joined online). */
  playerId(): string;
  /** Local player state (null until joined online). */
  me(): Fighter | null;
  status(): SessionStatus;
  /** One-line status for the HUD ("Online · room r1 · 3 players · 42 ms"). */
  statusText(): string;
  names(): Record<string, string>;
  /** The room's match (online), or null (offline training, or a server without matches). */
  match(): MatchState | null;
  /** Seconds left in the current match phase (0 while waiting or offline). */
  matchSecondsLeft(): number;
  /** One fixed simulation step with the local player's input. */
  step(input: PlayerInput, dt: number): void;
  /** What to draw this frame; `alpha` is the fixed stepper's interpolation factor. */
  frame(nowSec: number, alpha: number, frameDt: number): Frame;
  /** Pick a class (offline: at once; online: the server decides when it takes over). */
  chooseClass(classId: ClassId): void;
  /** Replayable input recording (offline only). */
  recording(note?: string): Recording | null;
  destroy(): void;
}
