// Helpers for online e2e specs (Phase 3+). Locally Playwright starts a game server (playwright.config.ts);
// against a deployed site E2E_GAME_SERVER_URL (wss://…/play) points at the real one, else online specs skip.
// Every test plays in its own private room (?room=), so leftover players from other runs, or real players
// on the deployed server, never share its room and spawns are predictable.

import { expect, test, type Browser, type Page } from '@playwright/test';
import type { ServerFeature } from '@arena/shared';
import { LOCAL_GAME_SERVER_PORT } from '../playwright.config';

export interface OnlineSnap {
  mode: 'offline' | 'online';
  status: string;
  statusText: string;
  playerId: string;
  player: { x: number; y: number; hp: number; alive: boolean; kills: number; deaths: number } | null;
  fighters: Array<{
    id: string;
    kind: string;
    x: number;
    y: number;
    hp: number;
    alive: boolean;
    kills: number;
    deaths: number;
    away: boolean;
    classId?: string;
    hidden?: boolean;
  }>;
  names: Record<string, string>;
  hoverTargetId: string | null;
  killFeed: string[];
  match: {
    phase: 'waiting' | 'countdown' | 'playing' | 'results';
    secondsLeft: number;
    number: number;
    results: Array<{
      playerId: string;
      name: string;
      kills: number;
      deaths: number;
      damage: number;
      rank: number;
    }> | null;
  } | null;
  scoreboard: Array<{ playerId: string; name: string; kills: number; deaths: number; rank: number }>;
  scoreboardVisible: boolean;
  net: { correction: number; pending: number; ackSeq: number; rttMs: number | null } | null;
}

export const remote = Boolean(process.env.E2E_BASE_URL?.trim());
export const serverUrl =
  process.env.E2E_GAME_SERVER_URL?.trim() || (remote ? '' : `ws://localhost:${LOCAL_GAME_SERVER_PORT}/play`);
/** A free-plan host may be asleep: the first connection can take about a minute to wake it. */
export const joinTimeout = remote ? 90_000 : 20_000;

/** Call at the top of an online spec: skips it without a server, and allows for a sleeping host. */
export function onlineSpec(): void {
  test.skip(!serverUrl, 'no game server for this run (set E2E_GAME_SERVER_URL)');
  test.setTimeout(remote ? 180_000 : 60_000);
}

/** The game server's /healthz URL for a ws(s)://host/play URL. */
export function healthUrl(wsUrl: string): string {
  const u = new URL(wsUrl);
  u.protocol = u.protocol === 'wss:' ? 'https:' : 'http:';
  u.pathname = '/healthz';
  return u.toString();
}

let features: Promise<string[]> | null = null;

/**
 * Gameplay rules this build predicts with (see SERVER_FEATURES): the newest such feature. `classes`
 * (Phase 6b) came after `tuning-v2`, so a server that has it has both.
 */
const CURRENT_TUNING: ServerFeature = 'classes';

/**
 * Skips the current test when the live game server doesn't have these features yet. That happens on a web
 * preview of a PR that changes the server: the server deploys only after merge (production runs wait for it
 * first, see .github/workflows/deployed-e2e.yml). Locally the server is built from this checkout, so a
 * missing feature fails instead.
 */
export async function requireServerFeatures(...wanted: ServerFeature[]): Promise<void> {
  // Every online test predicts movement with this build's tuning, so the server must share it.
  const needed: ServerFeature[] = [...wanted, CURRENT_TUNING];
  features ??= fetch(healthUrl(serverUrl))
    .then((r) => r.json() as Promise<{ features?: string[] }>)
    .then((h) => h.features ?? []);
  const have = await features;
  const missing = needed.filter((f) => !have.includes(f));
  if (!remote) expect(missing, 'local game server is missing features').toEqual([]);
  test.skip(
    missing.length > 0,
    `the deployed game server is older than this build (missing: ${missing.join(', ')})`,
  );
}

/**
 * Opens the game and waits until it is running: the scene loads its art first, and until then there is no
 * snapshot to read.
 */
export async function gotoGame(page: Page, url: string, timeoutMs = 30_000): Promise<void> {
  await page.goto(url);
  await page.waitForFunction(
    () => {
      const a = (window as unknown as { __arena?: { snapshot(): unknown } }).__arena;
      return !!a && a.snapshot() !== null;
    },
    null,
    { timeout: timeoutMs },
  );
}

/** A private room name nobody else will use. */
export function freshRoom(label: string): string {
  return `e2e-${label}-${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`.slice(0, 24);
}

/** The game's snapshot; right after a page (re)load it first waits for the game to finish loading its art. */
export async function snap(page: Page): Promise<OnlineSnap> {
  const read = () =>
    page.evaluate(
      () =>
        (window as unknown as { __arena?: { snapshot(): OnlineSnap | null } }).__arena?.snapshot() ?? null,
    );
  const s = await read();
  if (s) return s;
  await page.waitForFunction(
    () => (window as unknown as { __arena?: { snapshot(): unknown } }).__arena?.snapshot() != null,
    null,
    { timeout: 30_000 },
  );
  return (await read())!;
}

/** Opens the game as `name` in its own browser context (own storage → own resume token) and waits online. */
export async function joinAs(
  browser: Browser,
  name: string,
  room: string,
  matchSeconds?: number,
  /** Extra query string, e.g. "&class=rogue". */
  extra = '',
): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  const match = matchSeconds ? `&match=${matchSeconds}` : '';
  await gotoGame(page, `/?server=${encodeURIComponent(serverUrl)}&name=${name}&room=${room}${match}${extra}`);
  await expect.poll(async () => (await snap(page)).status, { timeout: joinTimeout }).toBe('online');
  return page;
}

export function otherPlayers(s: OnlineSnap) {
  return s.fighters.filter((f) => f.kind === 'player' && f.id !== s.playerId);
}

const KEYS = ['w', 'a', 's', 'd'] as const;

/**
 * Walks the page's player to a world point by holding WASD, steering every 100 ms (movement keys are
 * screen-relative: W is screen-up). Stops within `tolerance` tiles and releases the keys.
 */
export async function walkTo(page: Page, x: number, y: number, tolerance = 0.6, timeoutMs = 20_000) {
  const held = new Set<string>();
  const set = async (want: Set<string>) => {
    for (const k of KEYS) {
      if (want.has(k) && !held.has(k)) await page.keyboard.down(k);
      if (!want.has(k) && held.has(k)) await page.keyboard.up(k);
    }
    held.clear();
    for (const k of want) held.add(k);
  };
  const deadline = Date.now() + timeoutMs;
  try {
    for (;;) {
      const me = (await snap(page)).player!;
      const dx = x - me.x;
      const dy = y - me.y;
      if (Math.hypot(dx, dy) < tolerance) return;
      if (Date.now() > deadline) throw new Error(`walkTo(${x}, ${y}) stuck at (${me.x}, ${me.y})`);
      // World delta → screen direction (isometric: screenX ∝ dx − dy, screenY ∝ (dx + dy) / 2).
      const sx = dx - dy;
      const sy = (dx + dy) / 2;
      const len = Math.hypot(sx, sy);
      const want = new Set<string>();
      if (sx > 0.38 * len) want.add('d');
      if (sx < -0.38 * len) want.add('a');
      if (sy > 0.38 * len) want.add('s');
      if (sy < -0.38 * len) want.add('w');
      await set(want);
      await page.waitForTimeout(100);
    }
  } finally {
    await set(new Set());
  }
}

/**
 * Waits until the room's match is being played (two players start a countdown, during which nobody can move).
 * Servers from before matches have no match state: that's free play already.
 */
export async function waitForPlay(page: Page, timeoutMs = 30_000): Promise<void> {
  await expect
    .poll(async () => (await snap(page)).match?.phase ?? 'playing', { timeout: timeoutMs })
    .toBe('playing');
}

export const fighterIn = (s: OnlineSnap, id: string) => s.fighters.find((f) => f.id === id);

/** Keeps the mouse on `targetId` as drawn on `page` and holds the left button until `done()` says stop. */
export async function shootAt(
  page: Page,
  targetId: string,
  done: () => Promise<boolean>,
  timeoutMs = 20_000,
) {
  const deadline = Date.now() + timeoutMs;
  let pressed = false;
  try {
    while (!(await done())) {
      if (Date.now() > deadline) throw new Error('target still standing');
      const t = fighterIn(await snap(page), targetId);
      if (t?.alive) {
        // Aim a little above the feet, on the sprite: the client snaps the aim to the hovered fighter.
        const at = await page.evaluate(
          ([x, y]) =>
            (
              window as unknown as {
                __arena: { worldToClient(x: number, y: number): { x: number; y: number } };
              }
            ).__arena.worldToClient(x, y),
          [t.x, t.y] as const,
        );
        await page.mouse.move(at.x, at.y - 12);
        if (!pressed) {
          await page.mouse.down();
          pressed = true;
        }
      }
      await page.waitForTimeout(100);
    }
  } finally {
    if (pressed) await page.mouse.up();
  }
}
