import { describe, expect, it } from 'vitest';
import { PLAYER_MOVEMENT, SIM_DT } from './constants';
import { createFixedStepper } from './fixedStep';
import { keysToLabel, keysToWorldDir, NO_KEYS, type MoveKeys } from './input';
import type { ArenaMap } from './map';
import { stepMovement, type MoverState } from './movement';

/** An empty 100 × 100 map, so these tests measure movement without walls. */
function openMap(size = 100): ArenaMap {
  return { width: size, height: size, blocked: new Uint8Array(size * size), obstacles: [], spawns: [] };
}

const keys = (k: Partial<MoveKeys>): MoveKeys => ({ ...NO_KEYS, ...k });

const ALL_8: Array<[string, MoveKeys]> = [
  ['N', keys({ up: true })],
  ['S', keys({ down: true })],
  ['E', keys({ right: true })],
  ['W', keys({ left: true })],
  ['NE', keys({ up: true, right: true })],
  ['NW', keys({ up: true, left: true })],
  ['SE', keys({ down: true, right: true })],
  ['SW', keys({ down: true, left: true })],
];

function run(state: MoverState, k: MoveKeys, seconds: number, map = openMap()): MoverState {
  let s = state;
  const steps = Math.round(seconds / SIM_DT);
  for (let i = 0; i < steps; i++) s = stepMovement(s, k, SIM_DT, map);
  return s;
}

const start: MoverState = { x: 50, y: 50, vx: 0, vy: 0 };

describe('keysToWorldDir', () => {
  it('turns with the view when viewYaw is set: W walks away from the camera, D to its right', () => {
    // camera behind the target on +y (yaw 0): W walks towards −y, D towards +x
    const w0 = keysToWorldDir(keys({ up: true, viewYaw: 0 }));
    expect(w0.x).toBeCloseTo(0, 12);
    expect(w0.y).toBeCloseTo(-1, 12);
    const d0 = keysToWorldDir(keys({ right: true, viewYaw: 0 }));
    expect(d0.x).toBeCloseTo(1, 12);
    expect(d0.y).toBeCloseTo(0, 12);
    // a quarter turn: camera on +x, so W walks towards −x and D towards −y
    const w1 = keysToWorldDir(keys({ up: true, viewYaw: Math.PI / 2 }));
    expect(w1.x).toBeCloseTo(-1, 12);
    expect(w1.y).toBeCloseTo(0, 12);
    const d1 = keysToWorldDir(keys({ right: true, viewYaw: Math.PI / 2 }));
    expect(d1.y).toBeCloseTo(-1, 12);
    const diag = keysToWorldDir(keys({ up: true, right: true, viewYaw: 1.1 }));
    expect(Math.hypot(diag.x, diag.y)).toBeCloseTo(1, 12);
  });

  it('returns a unit vector for every one of the 8 directions', () => {
    for (const [, k] of ALL_8) {
      const d = keysToWorldDir(k);
      expect(Math.hypot(d.x, d.y)).toBeCloseTo(1, 12);
    }
  });

  it('returns zero for no keys and for opposite keys', () => {
    expect(keysToWorldDir(NO_KEYS)).toEqual({ x: 0, y: 0 });
    expect(keysToWorldDir(keys({ up: true, down: true }))).toEqual({ x: 0, y: 0 });
    expect(keysToWorldDir(keys({ left: true, right: true }))).toEqual({ x: 0, y: 0 });
  });

  it('is screen-relative: W goes up the screen = world (−1, −1)/√2', () => {
    const d = keysToWorldDir(keys({ up: true }));
    expect(d.x).toBeCloseTo(-Math.SQRT1_2, 12);
    expect(d.y).toBeCloseTo(-Math.SQRT1_2, 12);
  });

  it('labels directions', () => {
    for (const [label, k] of ALL_8) expect(keysToLabel(k)).toBe(label);
    expect(keysToLabel(NO_KEYS)).toBe('none');
  });
});

describe('stepMovement', () => {
  it('reaches the same top speed in all 8 directions (diagonals are not faster)', () => {
    for (const [, k] of ALL_8) {
      const s = run(start, k, 1);
      expect(Math.hypot(s.vx, s.vy)).toBeCloseTo(PLAYER_MOVEMENT.maxSpeed, 9);
    }
  });

  it('covers the same distance in all 8 directions', () => {
    const distances = ALL_8.map(([, k]) => {
      const s = run(start, k, 2);
      return Math.hypot(s.x - start.x, s.y - start.y);
    });
    for (const d of distances) expect(d).toBeCloseTo(distances[0]!, 9);
  });

  it('decelerates to a stop with no keys held', () => {
    const moving = run(start, keys({ right: true }), 1);
    const stopped = run(moving, NO_KEYS, 1);
    expect(stopped.vx).toBe(0);
    expect(stopped.vy).toBe(0);
  });

  it('never exceeds top speed', () => {
    let s = start;
    for (let i = 0; i < 300; i++) {
      s = stepMovement(s, ALL_8[i % 8]![1], SIM_DT, openMap());
      expect(Math.hypot(s.vx, s.vy)).toBeLessThanOrEqual(PLAYER_MOVEMENT.maxSpeed + 1e-9);
    }
  });

  it('does not mutate its input state', () => {
    const before = { ...start };
    stepMovement(start, keys({ up: true }), SIM_DT, openMap());
    expect(start).toEqual(before);
  });

  it('moves the same distance regardless of frame rate (fixed step)', () => {
    const k = keys({ down: true, left: true });
    const result = (fps: number) => {
      const stepper = createFixedStepper(SIM_DT);
      let s = start;
      for (let f = 0; f < fps * 2; f++) {
        stepper.advance(1 / fps, (dt) => {
          s = stepMovement(s, k, dt, openMap());
        });
      }
      return s;
    };
    const at30 = result(30);
    const at60 = result(60);
    const at144 = result(144);
    // Within one sim step's travel of each other (accumulator remainder differs by frame rate).
    const oneStep = PLAYER_MOVEMENT.maxSpeed * SIM_DT;
    for (const s of [at30, at144]) {
      expect(Math.hypot(s.x - at60.x, s.y - at60.y)).toBeLessThanOrEqual(oneStep + 1e-9);
    }
  });
});
