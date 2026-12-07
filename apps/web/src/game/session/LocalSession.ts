// Offline training: the whole simulation runs in the browser (Phase 2 behaviour), with input recording.

import {
  createInputRecorder,
  createTrainingWorld,
  setClass,
  findFighter,
  SIM_DT,
  SIM_HZ,
  stepWorld,
  type ArenaMap,
  type CombatEvent,
  type ClassId,
  type CombatWorld,
  type Fighter,
  type InputRecorder,
  type PlayerInput,
  type Recording,
} from '@arena/shared';
import { RECORDING_SEGMENT_SECONDS } from '../config/gameConfig';
import type { Frame, GameSession, SessionStatus } from './types';

export const LOCAL_PLAYER_ID = 'p1';

const newRecorder = (): InputRecorder => createInputRecorder(SIM_DT, RECORDING_SEGMENT_SECONDS * SIM_HZ);

const NAMES: Record<string, string> = {
  [LOCAL_PLAYER_ID]: 'You',
  turret: 'the turret',
  'dummy-still': 'a dummy',
  'dummy-patrol': 'a dummy',
};

export class LocalSession implements GameSession {
  readonly mode = 'offline' as const;
  /** Exposed for tests (read through window.__arena only). */
  readonly world: CombatWorld;
  private recorder: InputRecorder = newRecorder();
  private events: CombatEvent[] = [];

  constructor(
    private readonly map: ArenaMap,
    classId?: ClassId,
  ) {
    this.world = createTrainingWorld(map, LOCAL_PLAYER_ID);
    if (classId) setClass(this.world, LOCAL_PLAYER_ID, classId, true);
  }

  chooseClass(classId: ClassId): void {
    setClass(this.world, LOCAL_PLAYER_ID, classId, true);
    this.events.push(...this.world.events.filter((e) => e.type === 'classChange'));
    // A recording replays inputs from a saved world; a class swapped in between would break that, so the
    // recording starts over with the new class.
    this.recorder = newRecorder();
  }

  playerId(): string {
    return LOCAL_PLAYER_ID;
  }

  me(): Fighter {
    return findFighter(this.world, LOCAL_PLAYER_ID)!;
  }

  status(): SessionStatus {
    return 'offline';
  }

  statusText(): string {
    return `Offline training · rec ${(this.recorder.frameCount / SIM_HZ).toFixed(0)} s`;
  }

  match(): null {
    return null;
  }

  matchSecondsLeft(): number {
    return 0;
  }

  names(): Record<string, string> {
    return NAMES;
  }

  step(input: PlayerInput, dt: number): void {
    const inputs = { [LOCAL_PLAYER_ID]: input };
    this.recorder.record(this.world, inputs);
    stepWorld(this.world, inputs, dt, this.map);
    if (this.world.events.length) this.events.push(...this.world.events);
  }

  frame(_nowSec: number, alpha: number): Frame {
    const events = this.events;
    this.events = [];
    return {
      time: this.world.time,
      fighters: this.world.fighters.map((f) => ({
        f,
        x: f.prevX + (f.x - f.prevX) * alpha,
        y: f.prevY + (f.y - f.prevY) * alpha,
      })),
      projectiles: this.world.projectiles.map((p) => ({
        id: p.id,
        ownerId: p.ownerId,
        x: p.prevX + (p.x - p.prevX) * alpha,
        y: p.prevY + (p.y - p.prevY) * alpha,
        radius: p.radius,
        skill: p.skill,
      })),
      events,
    };
  }

  recording(note?: string): Recording | null {
    return this.recorder.export(note);
  }

  destroy(): void {}
}
