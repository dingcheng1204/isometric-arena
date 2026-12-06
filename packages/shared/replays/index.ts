// Recorded sessions replayed by `src/replays.test.ts`. To turn a bug report into a regression test:
// save its recording JSON here and add one line below. Every step is checked against the world
// invariants; add a targeted assertion in the test for the specific bug.

import type { Recording } from '../src/recording';
import trainingSession from './training-session.json';

export const REPLAYS: Record<string, Recording> = {
  'training-session': trainingSession as unknown as Recording,
};
