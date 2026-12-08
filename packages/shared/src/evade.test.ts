// Right click + WASD: a short instant hop in the held direction (issue #31).

import { describe, expect, it } from 'vitest';
import { EVADE } from './combatConfig';
import { SIM_DT } from './constants';
import { NO_INPUT, type PlayerInput } from './input';
import type { ArenaMap } from './map';
import { parseInput } from './protocol';
import { createWorld, findFighter, stepWorld, type CombatEvent } from './world';

function openMap(blocked: Array<[number, number]> = []): ArenaMap {
  const size = 30;
  const b = new Uint8Array(size * size);
  for (const [x, y] of blocked) b[y * size + x] = 1;
  return { width: size, height: size, blocked: b, obstacles: [], spawns: [{ x: 3.5, y: 3.5 }] };
}
const input = (p: Partial<PlayerInput>): PlayerInput => ({ ...NO_INPUT, viewYaw: 0, ...p });
const setup = (map = openMap()) => {
  const world = createWorld([{ id: 'p1', kind: 'player', x: 10.5, y: 10.5, classId: 'knight' }]);
  return { world, map, me: () => findFighter(world, 'p1')! };
};
const step = (s: ReturnType<typeof setup>, i: Partial<PlayerInput>): CombatEvent[] => {
  stepWorld(s.world, { p1: input(i) }, SIM_DT, s.map);
  return s.world.events;
};

describe('evade (right click)', () => {
  it('hops about EVADE.distance in the held direction at once', () => {
    const s = setup();
    const y0 = s.me().y;
    const ev = step(s, { up: true, evade: true });
    // viewYaw 0: W walks along world -y
    expect(y0 - s.me().y).toBeGreaterThan(EVADE.distance - 0.2);
    expect(y0 - s.me().y).toBeLessThan(EVADE.distance + 0.5);
    expect(ev.some((e) => e.type === 'blink' && e.skill === EVADE.id)).toBe(true);
  });

  it('does nothing without a direction held, and does not use the cooldown', () => {
    const s = setup();
    const { x, y } = s.me();
    step(s, { evade: true });
    expect(s.me().x).toBe(x);
    expect(s.me().y).toBe(y);
    const y1 = s.me().y;
    step(s, { up: true, evade: true });
    expect(y1 - s.me().y).toBeGreaterThan(EVADE.distance - 0.2);
  });

  it('waits for its cooldown', () => {
    const s = setup();
    step(s, { up: true, evade: true });
    const y = s.me().y;
    for (let i = 0; i < 20; i++) step(s, { evade: true });
    expect(s.me().y).toBeCloseTo(y, 1);
    const steps = Math.ceil(EVADE.cooldown / SIM_DT);
    for (let i = 0; i < steps; i++) step(s, {});
    const y2 = s.me().y;
    step(s, { right: true, evade: true });
    expect(Math.hypot(s.me().x - 10.5, s.me().y - y2)).toBeGreaterThan(1);
  });

  it('stops at a wall instead of passing through', () => {
    const s = setup(openMap([[10, 8]]));
    step(s, { up: true, evade: true });
    expect(s.me().y).toBeGreaterThan(9);
  });

  it('survives the network: parseInput keeps evade', () => {
    const base = { seq: 1, aimAngle: 0, up: true, down: false, left: false, right: false };
    const raw = { ...base, attack: false, skill: false, dash: false };
    expect(parseInput({ ...raw, evade: true })?.evade).toBe(true);
    expect(parseInput(raw)?.evade).toBeUndefined();
    expect(parseInput({ ...raw, evade: 'yes' })).toBeNull();
  });
});
