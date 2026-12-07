import { describe, expect, it } from 'vitest';
import { MATCH } from './constants';
import { NO_INPUT } from './input';
import {
  NET,
  parseClientMessage,
  parseInput,
  parseServerMessage,
  PROTOCOL_VERSION,
  sanitizeName,
  sanitizeRoomName,
} from './protocol';

const goodInput = { ...NO_INPUT, seq: 5, aimAngle: 1, right: true };

describe('parseClientMessage', () => {
  it('accepts a hello and sanitises the name', () => {
    expect(
      parseClientMessage(JSON.stringify({ t: 'hello', protocol: PROTOCOL_VERSION, name: '  Ding\u0007  ' })),
    ).toEqual({
      t: 'hello',
      protocol: PROTOCOL_VERSION,
      name: 'Ding',
    });
    const long = parseClientMessage(JSON.stringify({ t: 'hello', protocol: 1, name: 'x'.repeat(100) }));
    expect(long).toMatchObject({ name: 'x'.repeat(NET.maxNameLength) });
  });

  it('keeps a plausible resume token and ignores a bad one', () => {
    expect(
      parseClientMessage(JSON.stringify({ t: 'hello', protocol: 1, name: 'a', resumeToken: 'abc' })),
    ).toMatchObject({ resumeToken: 'abc' });
    const bad = parseClientMessage(
      JSON.stringify({ t: 'hello', protocol: 1, name: 'a', resumeToken: 'x'.repeat(200) }),
    );
    expect(bad).not.toHaveProperty('resumeToken');
  });

  it('accepts a private room name (lowercase letters, digits, dashes) and rejects anything else', () => {
    const hello = (room: unknown) =>
      parseClientMessage(JSON.stringify({ t: 'hello', protocol: 1, name: 'A', room }));
    expect(hello('e2e-fight-42')).toMatchObject({ t: 'hello', room: 'e2e-fight-42' });
    expect(hello(undefined)).not.toHaveProperty('room');
    for (const bad of ['', 'Has Caps', 'a'.repeat(NET.maxRoomNameLength + 1), 'x/y', '../r1', 42]) {
      expect(hello(bad), String(bad)).toBeNull();
    }
    expect(sanitizeRoomName(' My Room! ')).toBe('my-room');
    expect(sanitizeRoomName('!!!')).toBe('');
  });

  it('accepts a whole-second private match length within bounds', () => {
    const hello = (matchSeconds: unknown) =>
      parseClientMessage(JSON.stringify({ t: 'hello', protocol: 1, name: 'A', room: 'x', matchSeconds }));
    expect(hello(60)).toMatchObject({ matchSeconds: 60 });
    expect(hello(MATCH.minCustomSeconds)).toMatchObject({ matchSeconds: MATCH.minCustomSeconds });
    for (const bad of [MATCH.minCustomSeconds - 1, MATCH.maxCustomSeconds + 1, 45.5, '60', null]) {
      expect(hello(bad), String(bad)).toBeNull();
    }
  });

  it('accepts a batch of valid inputs', () => {
    const msg = parseClientMessage(
      JSON.stringify({ t: 'input', inputs: [goodInput, { ...goodInput, seq: 6 }] }),
    );
    expect(msg).toMatchObject({ t: 'input' });
    expect(msg && msg.t === 'input' && msg.inputs.map((i) => i.seq)).toEqual([5, 6]);
  });

  it('rejects malformed, oversized and unknown messages', () => {
    expect(parseClientMessage('not json')).toBeNull();
    expect(parseClientMessage('[]')).toBeNull();
    expect(parseClientMessage(JSON.stringify({ t: 'teleport', x: 1 }))).toBeNull();
    expect(parseClientMessage(JSON.stringify({ t: 'hello', protocol: 'one' }))).toBeNull();
    expect(parseClientMessage(JSON.stringify({ t: 'input', inputs: [] }))).toBeNull();
    expect(
      parseClientMessage(
        JSON.stringify({ t: 'input', inputs: Array(NET.maxInputsPerMessage + 1).fill(goodInput) }),
      ),
    ).toBeNull();
    expect(
      parseClientMessage(JSON.stringify({ t: 'input', inputs: [{ ...goodInput, up: 'yes' }] })),
    ).toBeNull();
    expect(parseClientMessage('x'.repeat(NET.maxMessageBytes + 1))).toBeNull();
    expect(parseClientMessage(JSON.stringify({ t: 'ping', clientTime: 'now' }))).toBeNull();
  });
});

describe('parseInput', () => {
  it('rejects non-finite aim, negative or fractional seq and missing buttons', () => {
    expect(parseInput({ ...goodInput, aimAngle: null })).toBeNull();
    expect(parseInput({ ...goodInput, seq: -1 })).toBeNull();
    expect(parseInput({ ...goodInput, seq: 1.5 })).toBeNull();
    const noDash: Record<string, unknown> = { ...goodInput };
    delete noDash.dash;
    expect(parseInput(noDash)).toBeNull();
  });

  it('normalises the aim angle and drops unknown fields (a client cannot smuggle in "hp")', () => {
    const p = parseInput({ ...goodInput, aimAngle: 3 * Math.PI, hp: 9999 })!;
    expect(p.aimAngle).toBeCloseTo(Math.PI, 9);
    expect(p).not.toHaveProperty('hp');
  });
});

describe('sanitizeName / parseServerMessage', () => {
  it('falls back to "Player"', () => {
    expect(sanitizeName('   ')).toBe('Player');
    expect(sanitizeName(42)).toBe('Player');
  });

  it('parses any server message with a kind', () => {
    expect(parseServerMessage(JSON.stringify({ t: 'pong', clientTime: 1, serverTime: 2 }))).toMatchObject({
      t: 'pong',
    });
    expect(parseServerMessage('{}')).toBeNull();
    expect(parseServerMessage('oops')).toBeNull();
  });
});
