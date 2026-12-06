import { describe, expect, it } from 'vitest';
import { SIM_DT } from './constants';
import { NO_INPUT, type PlayerInput } from './input';
import { checkWorldInvariants } from './invariants';
import { createArenaMap } from './map';
import { createInputRecorder, replayRecording } from './recording';
import { createTrainingWorld, stepWorld, type CombatWorld, type InputsById } from './world';

const map = createArenaMap();

/** A busy scripted session: walks, shoots, slashes and dashes around the training ground. */
function scriptedInput(w: CombatWorld): InputsById {
  const t = w.tick;
  const p: PlayerInput = {
    ...NO_INPUT,
    seq: t,
    right: t % 240 < 120,
    left: t % 240 >= 150 && t % 240 < 200,
    down: t % 180 < 70,
    up: t % 180 >= 100 && t % 180 < 140,
    attack: t % 11 < 5,
    skill: t % 190 === 40,
    dash: t % 230 === 15,
    aimAngle: Math.sin(t / 37) * Math.PI,
  };
  return { p1: p };
}

function playAndRecord(frames: number, segment: number) {
  const world = createTrainingWorld(map);
  const recorder = createInputRecorder(SIM_DT, segment);
  for (let i = 0; i < frames; i++) {
    const inputs = scriptedInput(world);
    recorder.record(world, inputs);
    stepWorld(world, inputs, SIM_DT, map);
  }
  return { world, recorder };
}

describe('input recording and replay', () => {
  it('replays a recording to exactly the same world', () => {
    const { world, recorder } = playAndRecord(600, 10_000);
    const rec = recorder.export()!;
    expect(rec.frames).toHaveLength(600);
    const { world: replayed } = replayRecording(rec, map);
    expect(replayed).toEqual(world);
  });

  it('still replays exactly after a JSON round trip (export → file → import)', () => {
    const { world, recorder } = playAndRecord(900, 10_000);
    const rec = JSON.parse(JSON.stringify(recorder.export('bug: example'))) as ReturnType<
      typeof recorder.export
    >;
    expect(rec!.note).toBe('bug: example');
    expect(replayRecording(rec!, map).world).toEqual(world);
  });

  it('keeps between one and two segments of history and still lands on the live world', () => {
    const { world, recorder } = playAndRecord(1000, 300);
    const rec = recorder.export()!;
    // 1000 frames in 300-frame segments: older = frames 600..899, current = 900..999.
    expect(rec.frames.length).toBe(400);
    expect(rec.start.tick).toBe(600);
    expect(replayRecording(rec, map).world).toEqual(world);
  });

  it('copies inputs, so later changes to the caller’s objects do not alter the recording', () => {
    const world = createTrainingWorld(map);
    const recorder = createInputRecorder(SIM_DT, 100);
    const inputs: InputsById = { p1: { ...NO_INPUT, right: true } };
    recorder.record(world, inputs);
    inputs.p1!.right = false;
    expect(recorder.export()!.frames[0]!.p1!.right).toBe(true);
  });

  it('returns null before anything is recorded and rejects unknown versions', () => {
    expect(createInputRecorder(SIM_DT, 10).export()).toBeNull();
    const { recorder } = playAndRecord(5, 10);
    const rec = { ...recorder.export()!, version: 99 };
    expect(() => replayRecording(rec, map)).toThrow(/version/);
  });
});

describe('world invariants', () => {
  it('hold on every step of a long scripted session', () => {
    const world = createTrainingWorld(map);
    for (let i = 0; i < 60 * 60; i++) {
      stepWorld(world, scriptedInput(world), SIM_DT, map);
      const problems = checkWorldInvariants(world, map);
      if (problems.length) throw new Error(`step ${i}: ${problems.join('; ')}`);
    }
  });

  it('report broken states', () => {
    const world = createTrainingWorld(map);
    const p = world.fighters[0]!;
    p.hp = -5;
    p.x = Number.NaN;
    const problems = checkWorldInvariants(world, map);
    expect(problems.some((s) => s.includes('hp -5'))).toBe(true);
    expect(problems.some((s) => s.includes('x is NaN'))).toBe(true);
  });
});
