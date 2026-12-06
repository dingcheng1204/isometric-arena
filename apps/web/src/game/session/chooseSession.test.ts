import { describe, expect, it } from 'vitest';
import { roomFromSearch, serverUrlFromEnvironment } from './chooseSession';

describe('serverUrlFromEnvironment', () => {
  it('prefers ?server, then the build setting, else offline', () => {
    expect(serverUrlFromEnvironment('?server=ws://localhost:8787/play', 'wss://prod/play')).toBe(
      'ws://localhost:8787/play',
    );
    expect(serverUrlFromEnvironment('', 'wss://prod/play')).toBe('wss://prod/play');
    expect(serverUrlFromEnvironment('', undefined)).toBeNull();
    expect(serverUrlFromEnvironment('', '')).toBeNull();
  });

  it('?offline always wins, and non-WebSocket URLs are ignored', () => {
    expect(serverUrlFromEnvironment('?offline', 'wss://prod/play')).toBeNull();
    expect(serverUrlFromEnvironment('?server=https://evil.example', undefined)).toBeNull();
    expect(serverUrlFromEnvironment('?server=javascript:alert(1)', undefined)).toBeNull();
  });
});

describe('roomFromSearch', () => {
  it('reads ?room= as a valid private room name, or public play', () => {
    expect(roomFromSearch('?room=e2e-fight-1')).toBe('e2e-fight-1');
    expect(roomFromSearch('?room=Friday%20Night!')).toBe('friday-night');
    expect(roomFromSearch('?room=')).toBeUndefined();
    expect(roomFromSearch('?room=%21%21')).toBeUndefined();
    expect(roomFromSearch('?name=x')).toBeUndefined();
  });
});
