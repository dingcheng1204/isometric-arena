// Phase 4: a hostile client can only send inputs, and inputs can't buy more than a normal player gets.
// Every message goes through parseClientMessage, exactly as server.ts does with what arrives on the socket.

import { describe, expect, it } from 'vitest';
import {
  BASIC_ATTACK,
  createArenaMap,
  DASH,
  findFighter,
  NET,
  NO_INPUT,
  parseClientMessage,
  PLAYER_MOVEMENT,
  type CombatEvent,
  type PlayerInput,
  type ServerMessage,
  DEFAULT_CLASS,
  KITS,
  kitOf,
} from '@arena/shared';
import { Room, type ClientLink } from './room';

const map = createArenaMap();
const DT = 1 / NET.simHz;

class SilentLink implements ClientLink {
  send(_msg: ServerMessage) {}
  close() {}
}

/** A room with one hostile player, who sends raw JSON. Returns helpers to drive it and collect events. */
function hostileRoom() {
  const room = new Room('r1', map, { withDummies: false, newToken: () => 'tok' });
  const slot = room.join('Mallory', new SilentLink());
  const events: CombatEvent[] = [];
  let seq = 0;
  const sendRaw = (raw: string) => {
    const msg = parseClientMessage(raw);
    if (msg?.t === 'input') room.receiveInputs(slot.playerId, msg.inputs);
    return msg;
  };
  const send = (inputs: Array<Record<string, unknown>>) =>
    sendRaw(JSON.stringify({ t: 'input', inputs: inputs.map((i) => ({ ...NO_INPUT, ...i, seq: ++seq })) }));
  const tick = (n = 1) => {
    for (let i = 0; i < n; i++) {
      room.tick(DT, 0);
      events.push(...room.world.events);
    }
  };
  const me = () => findFighter(room.world, slot.playerId)!;
  return { room, slot, send, sendRaw, tick, me, events };
}

describe('hostile clients', () => {
  it('flooding inputs (10 per tick) moves no faster than top speed', () => {
    const h = hostileRoom();
    const start = { ...h.me() };
    const seconds = 2;
    for (let t = 0; t < seconds * NET.simHz; t++) {
      h.send(Array.from({ length: 10 }, () => ({ right: true, down: true })));
      h.tick();
      expect(h.slot.queue.length).toBeLessThanOrEqual(NET.maxQueuedInputs);
    }
    const moved = Math.hypot(h.me().x - start.x, h.me().y - start.y);
    expect(moved).toBeGreaterThan(0);
    // The class's own walking speed (players join as DEFAULT_CLASS) is the limit.
    expect(moved).toBeLessThanOrEqual(PLAYER_MOVEMENT.maxSpeed * kitOf(h.me()).speedFactor * seconds + 1e-9);
  });

  it('holding attack in every input (and flooding) fires no faster than the attack interval', () => {
    const h = hostileRoom();
    const seconds = 4;
    for (let t = 0; t < seconds * NET.simHz; t++) {
      h.send(Array.from({ length: 5 }, () => ({ attack: true, aimAngle: 0 })));
      h.tick();
    }
    const shots = h.events.filter((e) => e.type === 'attack').length;
    expect(shots).toBeGreaterThan(0);
    expect(shots).toBeLessThanOrEqual(Math.floor(seconds / BASIC_ATTACK.interval) + 1);
  });

  it('dash and skill spam are held to their cooldowns', () => {
    const h = hostileRoom();
    const seconds = 6;
    for (let t = 0; t < seconds * NET.simHz; t++) {
      h.send([{ dash: true, skill: true, right: true }]);
      h.tick();
    }
    const dashes = h.events.filter((e) => e.type === 'dash').length;
    const slashes = h.events.filter((e) => e.type === 'slash').length;
    expect(dashes).toBeLessThanOrEqual(Math.floor(seconds / DASH.cooldown) + 1);
    expect(slashes).toBeLessThanOrEqual(Math.ceil(seconds / 3) + 1);
  });

  it('extra fields can not set HP, damage, kills, position or cooldowns', () => {
    const h = hostileRoom();
    const before = { ...h.me() };
    const msg = h.sendRaw(
      JSON.stringify({
        t: 'input',
        inputs: [
          { ...NO_INPUT, seq: 1, hp: 1, maxHp: 9999, damage: 999, kills: 50, x: 0, y: 0, attackReadyAt: -1 },
          { ...NO_INPUT, seq: 2, alive: false, invulnerableUntil: 1e9, away: true },
        ],
      }),
    );
    // Only the known input fields survive parsing.
    expect(msg?.t === 'input' && msg.inputs.map((i) => Object.keys(i).sort())).toEqual([
      Object.keys(NO_INPUT).sort(),
      Object.keys(NO_INPUT).sort(),
    ]);
    h.tick(4);
    const after = h.me();
    expect(after.hp).toBe(KITS[DEFAULT_CLASS].maxHp);
    expect(after.maxHp).toBe(KITS[DEFAULT_CLASS].maxHp);
    expect(after.kills).toBe(0);
    expect(after.alive).toBe(true);
    expect(after.away).toBe(false);
    expect([after.x, after.y]).toEqual([before.x, before.y]);
  });

  it('malformed inputs are rejected whole: NaN / huge / non-numeric aim, bad seq, non-boolean keys', () => {
    const h = hostileRoom();
    const bad: Array<Partial<Record<keyof PlayerInput, unknown>>> = [
      { aimAngle: 'NaN' },
      { aimAngle: null },
      { seq: -1 },
      { seq: 1.5 },
      { seq: Number.MAX_SAFE_INTEGER + 2 },
      { right: 1 },
      { attack: 'yes' },
    ];
    for (const fields of bad) {
      const msg = h.sendRaw(JSON.stringify({ t: 'input', inputs: [{ ...NO_INPUT, seq: 1, ...fields }] }));
      expect(msg, JSON.stringify(fields)).toBeNull();
    }
    // An aim angle outside ±π is normalised, not trusted as-is.
    const ok = h.sendRaw(JSON.stringify({ t: 'input', inputs: [{ ...NO_INPUT, seq: 1, aimAngle: 7 }] }));
    expect(ok?.t === 'input' && Math.abs(ok.inputs[0]!.aimAngle) <= Math.PI).toBe(true);
    expect(h.slot.queue.length).toBe(1);
  });

  it('a message with too many inputs is rejected', () => {
    const h = hostileRoom();
    const inputs = Array.from({ length: NET.maxInputsPerMessage + 1 }, (_, i) => ({
      ...NO_INPUT,
      seq: i + 1,
    }));
    expect(h.sendRaw(JSON.stringify({ t: 'input', inputs }))).toBeNull();
  });
});
