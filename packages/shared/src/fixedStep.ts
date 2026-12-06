// Fixed-timestep accumulator: runs the simulation at a constant rate no matter the frame rate, and
// returns how far between the last two steps the renderer should interpolate.

export interface FixedStepper {
  /** Feed real elapsed seconds; calls `step` zero or more times. Returns interpolation alpha in [0, 1). */
  advance(elapsedSeconds: number, step: (dt: number) => void): number;
  readonly stepSeconds: number;
}

/** Longest frame we try to catch up on; anything longer (tab was hidden) is dropped. */
const MAX_FRAME_SECONDS = 0.25;

export function createFixedStepper(stepSeconds: number): FixedStepper {
  let acc = 0;
  return {
    stepSeconds,
    advance(elapsedSeconds, step) {
      acc += Math.min(Math.max(elapsedSeconds, 0), MAX_FRAME_SECONDS);
      // Small epsilon so 1/60 fed in steps of 1/60 doesn't miss a step to float error.
      while (acc + 1e-9 >= stepSeconds) {
        step(stepSeconds);
        acc -= stepSeconds;
      }
      if (acc < 0) acc = 0;
      return acc / stepSeconds;
    },
  };
}
