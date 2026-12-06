import { expect, test, type Browser, type Page } from '@playwright/test';
import { LOCAL_GAME_SERVER_PORT } from '../playwright.config';

// Phase 3: two browsers on the same game server see each other. Locally Playwright starts the server
// (playwright.config.ts). Against a deployed site, set E2E_GAME_SERVER_URL (wss://…/play) or the spec is
// skipped.

interface Snap {
  mode: 'offline' | 'online';
  status: string;
  playerId: string;
  player: { x: number; y: number; alive: boolean } | null;
  fighters: Array<{ id: string; kind: string; x: number; y: number }>;
  names: Record<string, string>;
  net: { correction: number; pending: number; ackSeq: number; rttMs: number | null } | null;
}

const remote = Boolean(process.env.E2E_BASE_URL?.trim());
const serverUrl =
  process.env.E2E_GAME_SERVER_URL?.trim() || (remote ? '' : `ws://localhost:${LOCAL_GAME_SERVER_PORT}/play`);

test.skip(!serverUrl, 'no game server for this run (set E2E_GAME_SERVER_URL)');
// A free-plan host may be asleep: the first connection can take about a minute to wake it.
const joinTimeout = remote ? 90_000 : 20_000;
test.setTimeout(remote ? 180_000 : 60_000);

async function snap(page: Page): Promise<Snap> {
  return page.evaluate(() => (window as unknown as { __arena: { snapshot(): Snap } }).__arena.snapshot());
}

async function joinAs(browser: Browser, name: string): Promise<Page> {
  // A context per player: separate storage, so separate resume tokens.
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(`/?server=${encodeURIComponent(serverUrl)}&name=${name}`);
  await expect.poll(async () => (await snap(page)).status, { timeout: joinTimeout }).toBe('online');
  return page;
}

function otherPlayers(s: Snap) {
  return s.fighters.filter((f) => f.kind === 'player' && f.id !== s.playerId);
}

test.describe('Phase 3 multiplayer', () => {
  test('two browsers join one room, see each other by name, and see each other move', async ({ browser }) => {
    const a = await joinAs(browser, 'Alice');
    const b = await joinAs(browser, 'Bob');

    const sa = await snap(a);
    const sb = await snap(b);
    expect(sa.mode).toBe('online');
    expect(sa.playerId).not.toBe(sb.playerId);
    await expect.poll(async () => otherPlayers(await snap(a)).map((f) => f.id)).toContain(sb.playerId);
    await expect.poll(async () => otherPlayers(await snap(b)).map((f) => f.id)).toContain(sa.playerId);
    await expect.poll(async () => (await snap(b)).names[sa.playerId]).toBe('Alice');
    await expect.poll(async () => (await snap(a)).names[sb.playerId]).toBe('Bob');

    // Alice walks; Bob sees her move, and the server agrees with Alice's prediction.
    const seenByBob = () => snap(b).then((s) => s.fighters.find((f) => f.id === sa.playerId)!);
    const before = await seenByBob();
    await a.bringToFront();
    await a.keyboard.down('d');
    await expect
      .poll(
        async () => {
          const now = await seenByBob();
          return Math.hypot(now.x - before.x, now.y - before.y);
        },
        { timeout: 10_000 },
      )
      .toBeGreaterThan(1);
    const walking = await snap(a);
    await a.keyboard.up('d');

    // On a local server latency is ~0, so reconciliation should correct (almost) nothing.
    expect(walking.net).not.toBeNull();
    expect(walking.net!.correction).toBeLessThan(0.1);
    expect(walking.net!.ackSeq).toBeGreaterThan(0);

    // Once Alice stops, Bob's view of her settles on where Alice thinks she is.
    await expect
      .poll(
        async () => {
          const mine = (await snap(a)).player!;
          const theirs = await seenByBob();
          return Math.hypot(mine.x - theirs.x, mine.y - theirs.y);
        },
        { timeout: 5_000 },
      )
      .toBeLessThan(0.05);

    await a.context().close();
    await b.context().close();
  });

  test('a page reload resumes the same player', async ({ browser }) => {
    const a = await joinAs(browser, 'Carol');
    const id = (await snap(a)).playerId;
    await a.reload();
    await expect.poll(async () => (await snap(a)).status, { timeout: joinTimeout }).toBe('online');
    expect((await snap(a)).playerId).toBe(id);
    await a.context().close();
  });

  test('?offline ignores the server and runs the training ground', async ({ page }) => {
    await page.goto(`/?offline&server=${encodeURIComponent(serverUrl)}`);
    await expect.poll(async () => (await snap(page)).mode).toBe('offline');
  });
});
