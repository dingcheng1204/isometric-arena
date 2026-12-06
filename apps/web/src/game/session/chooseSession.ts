// Picks offline training or online play from the URL and build settings:
//   ?offline                 → always offline training
//   ?server=wss://host/play  → that game server
//   VITE_GAME_SERVER_URL     → the configured game server (set in Vercel for preview/production)
//   otherwise                → offline training
// ?name=Ding sets the player name (remembered in localStorage).

import { sanitizeName, type ArenaMap } from '@arena/shared';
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
  return url ? new NetSession(url, playerName(window.location.search), map) : new LocalSession(map);
}
