import { describe, expect, it } from 'vitest';
import { serverUrlFromEnvironment } from './chooseSession';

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
