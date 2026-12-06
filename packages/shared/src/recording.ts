// Input recording and exact replay. The basis for AI-assisted bug fixing: a player's last seconds of input
// plus the world state they started from reproduce what they saw, in a unit test, without a browser.
//
// The client records in two rolling segments; an export holds the older segment's starting world and every
// input since, so it always covers between one and two segment lengths of play.

import { stepWorld, cloneWorld, type CombatWorld, type InputsById, type CombatEvent } from './world';
import type { ArenaMap } from './map';

export const RECORDING_VERSION = 1;

export interface Recording {
  version: number;
  /** Which map the world ran on (only one so far). */
  map: 'arena-v1';
  /** Fixed step used for every frame, seconds. */
  dt: number;
  /** World state right before the first frame. */
  start: CombatWorld;
  /** Inputs for each step, in order. */
  frames: InputsById[];
  /** Optional free-text note (bug reports). */
  note?: string;
}

interface Segment {
  start: CombatWorld;
  frames: InputsById[];
}

export interface InputRecorder {
  /** Call right before stepping the world with these inputs. */
  record(world: CombatWorld, inputs: InputsById): void;
  /** Everything recorded so far that can still be replayed (JSON-safe). */
  export(note?: string): Recording | null;
  readonly frameCount: number;
}

/** Records in rolling segments of `segmentFrames` steps (e.g. 15 s × 60 Hz = 900). */
export function createInputRecorder(dt: number, segmentFrames: number): InputRecorder {
  let older: Segment | null = null;
  let current: Segment | null = null;
  return {
    record(world, inputs) {
      if (!current || current.frames.length >= segmentFrames) {
        older = current;
        current = { start: cloneWorld(world), frames: [] };
      }
      // Copy: callers may reuse input objects.
      current.frames.push(JSON.parse(JSON.stringify(inputs)) as InputsById);
    },
    export(note) {
      const first = older ?? current;
      if (!first || !current) return null;
      const frames = older ? [...older.frames, ...current.frames] : [...current.frames];
      return {
        version: RECORDING_VERSION,
        map: 'arena-v1',
        dt,
        start: cloneWorld(first.start),
        frames,
        ...(note ? { note } : {}),
      };
    },
    get frameCount() {
      return (older?.frames.length ?? 0) + (current?.frames.length ?? 0);
    },
  };
}

export interface ReplayResult {
  world: CombatWorld;
  events: CombatEvent[];
}

/**
 * Replays a recording from its start state. `onStep` sees the world after every step (for invariant checks
 * or to stop at a frame of interest). Never mutates the recording.
 */
export function replayRecording(
  rec: Recording,
  map: ArenaMap,
  onStep?: (world: CombatWorld, frame: number) => void,
): ReplayResult {
  if (rec.version !== RECORDING_VERSION) throw new Error(`unsupported recording version ${rec.version}`);
  const world = cloneWorld(rec.start);
  const events: CombatEvent[] = [];
  rec.frames.forEach((inputs, i) => {
    stepWorld(world, inputs, rec.dt, map);
    events.push(...world.events);
    onStep?.(world, i);
  });
  return { world, events };
}
