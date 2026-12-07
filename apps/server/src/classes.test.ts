// Phase 6b on the server: players join with the class they chose, can switch freely outside a match, and
// a pick made during a match waits for their next respawn. Class messages are validated.

import { describe, expect, it } from 'vitest';
import {
  createArenaMap,
  DEFAULT_CLASS,
  findFighter,
  KITS,
  NET,
  parseClientMessage,
  PROTOCOL_VERSION,
  type ServerMessage,
} from '@arena/shared';
import { Room, type ClientLink } from './room';

const DT = 1 / NET.simHz;
class NullLink implements ClientLink {
  send(_msg: ServerMessage) {}
  close() {}
}
const timings = { countdown: 0.5, playing: 30, results: 1 };

function room() {
  let n = 0;
  return new Room('c', createArenaMap(), { withDummies: false, newToken: () => `t${++n}`, timings });
}

describe('classes on the server', () => {
  it('joins with the chosen class, or the default', () => {
    const r = room();
    const a = r.join('A', new NullLink(), 'knight');
    const b = r.join('B', new NullLink());
    expect(findFighter(r.world, a.playerId)).toMatchObject({ classId: 'knight', hp: KITS.knight.maxHp });
    expect(findFighter(r.world, b.playerId)!.classId).toBe(DEFAULT_CLASS);
  });

  it('switches at once while waiting, but only at the next respawn during a match', () => {
    const r = room();
    const a = r.join('A', new NullLink(), 'mage');
    r.join('B', new NullLink(), 'ranger');
    r.chooseClass(a.playerId, 'rogue');
    expect(findFighter(r.world, a.playerId)!.classId).toBe('rogue');

    while (r.match.phase !== 'playing') r.tick(DT, r.world.time);
    r.chooseClass(a.playerId, 'knight');
    const me = findFighter(r.world, a.playerId)!;
    expect(me.classId).toBe('rogue');
    expect(me.nextClassId).toBe('knight');
  });

  it('only accepts known classes in hello and class messages', () => {
    const hello = (classId: unknown) =>
      parseClientMessage(JSON.stringify({ t: 'hello', protocol: PROTOCOL_VERSION, name: 'x', classId }));
    expect(hello('mage')).toMatchObject({ classId: 'mage' });
    expect(hello('classic')).toBeNull(); // the legacy kit can't be picked
    expect(hello('admin')).toBeNull();
    expect(parseClientMessage(JSON.stringify({ t: 'class', classId: 'rogue' }))).toEqual({
      t: 'class',
      classId: 'rogue',
    });
    expect(parseClientMessage(JSON.stringify({ t: 'class', classId: 7 }))).toBeNull();
  });
});
