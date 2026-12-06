// The guarantee client-side prediction relies on: replaying the player's own inputs with applyPlayerStep
// (no effects) moves the player exactly like the authoritative stepWorld does.

import { describe, expect, it } from 'vitest';
import { SIM_DT } from './constants';
import { NO_INPUT, type PlayerInput } from './input';
import { createArenaMap } from './map';
import { applyPlayerStep, cloneWorld, createWorld, findFighter, stepWorld } from './world';

const map = createArenaMap();

function script(i: number): PlayerInput {
  return {
    ...NO_INPUT,
    seq: i + 1,
    right: i % 200 < 90,
    down: i % 150 < 60,
    left: i % 200 >= 120 && i % 200 < 170,
    up: i % 150 >= 80 && i % 150 < 120,
    attack: i % 9 < 4,
    skill: i % 170 === 30,
    dash: i % 130 === 7,
    aimAngle: Math.cos(i / 23) * 3,
  };
}

describe('client prediction', () => {
  it('applyPlayerStep without effects reproduces the server player exactly (position, velocity, cooldowns)', () => {
    // Server world with the player and a dummy far away (so nothing else touches the player).
    const server = createWorld([
      { id: 'p1', kind: 'player', x: 3.5, y: 3.5 },
      { id: 'd', kind: 'dummy', x: 26.5, y: 26.5 },
    ]);
    const predicted = cloneWorld(server).fighters[0]!;
    let t = 0;
    for (let i = 0; i < 900; i++) {
      const input = script(i);
      stepWorld(server, { p1: input }, SIM_DT, map);
      t += SIM_DT;
      predicted.prevX = predicted.x;
      predicted.prevY = predicted.y;
      applyPlayerStep(predicted, input, SIM_DT, t, map, null);
      const s = findFighter(server, 'p1')!;
      expect(predicted.x).toBe(s.x);
      expect(predicted.y).toBe(s.y);
      expect(predicted.vx).toBe(s.vx);
      expect(predicted.vy).toBe(s.vy);
      expect(predicted.dashReadyAt).toBe(s.dashReadyAt);
      expect(predicted.skillReadyAt).toBe(s.skillReadyAt);
      expect(predicted.attackReadyAt).toBe(s.attackReadyAt);
    }
  });
});
