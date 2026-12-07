// Picks offline training or online play from the URL and build settings:
//   ?offline                 → always offline training
//   ?server=wss://host/play  → that game server
//   VITE_GAME_SERVER_URL     → the configured game server (set in Vercel for preview/production)
//   otherwise                → offline training
// ?name=Ding sets the player name (remembered in localStorage).
// ?room=party joins (or opens) the private room "party" instead of a public one.
// ?match=120 (with ?room=) sets that private room's match length in seconds, if this page opens it.

import { initialClass } from '../classes/classChoice';
import { MATCH, sanitizeName, sanitizeRoomName, type ArenaMap } from '@arena/shared';
import { LocalSession } from './LocalSession';
import { NetSession } from './NetSession';
import type { GameSession } from './types';

const NAME_KEY = 'arena.name';

export function serverUrlFromEnvironment(search: string, envUrl: string | undefined): string | null {
  const params = new URLSearchParams(search);
  if (params.has('offline')) return null;
  const url = (params.get('server') ?? envUrl ?? '').trim();
  return /^wss?:\/\//.test(url) ? url : null;
}

/** Private room from ?room=, made valid (lowercase, dashes); undefined for public play. */
export function roomFromSearch(search: string): string | undefined {
  const raw = new URLSearchParams(search).get('room');
  return (raw && sanitizeRoomName(raw)) || undefined;
}

/** ?match= as a valid private match length (whole seconds, clamped to the allowed range), or undefined. */
export function matchSecondsFromSearch(search: string): number | undefined {
  const n = Number(new URLSearchParams(search).get('match'));
  if (!Number.isFinite(n) || n <= 0) return undefined;
  return Math.min(MATCH.maxCustomSeconds, Math.max(MATCH.minCustomSeconds, Math.round(n)));
}

function playerName(search: string): string {
  const fromUrl = new URLSearchParams(search).get('name');
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(NAME_KEY);
  } catch {
    /* storage unavailable */
  }
  const name = sanitizeName(fromUrl ?? stored ?? `Player-${Math.floor(1000 + Math.random() * 9000)}`);
  try {
    localStorage.setItem(NAME_KEY, name);
  } catch {
    /* ignore */
  }
  return name;
}

export function chooseSession(map: ArenaMap): GameSession {
  const url = serverUrlFromEnvironment(
    window.location.search,
    import.meta.env.VITE_GAME_SERVER_URL as string | undefined,
  );
  const classId = initialClass(window.location.search);
  if (!url) return new LocalSession(map, classId);
  const search = window.location.search;
  const room = roomFromSearch(search);
  return new NetSession(
    url,
    playerName(search),
    map,
    undefined,
    room,
    room ? matchSecondsFromSearch(search) : undefined,
    classId,
  );
}
