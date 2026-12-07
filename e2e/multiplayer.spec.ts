import { expect, test } from '@playwright/test';
import {
  freshRoom,
  joinAs,
  joinTimeout,
  onlineSpec,
  otherPlayers,
  requireServerFeatures,
  serverUrl,
  snap,
  waitForPlay,
  gotoGame,
} from './online';

// Phase 3: two browsers on the same game server see each other (helpers and server setup: online.ts).

onlineSpec();
// Skip when the deployed server runs other gameplay tuning (a PR preview before the server deploys).
test.beforeEach(async () => requireServerFeatures());

test.describe('Phase 3 multiplayer', () => {
  test('two browsers join one room, see each other by name, and see each other move', async ({ browser }) => {
    const room = freshRoom('see');
    const a = await joinAs(browser, 'Alice', room);
    const b = await joinAs(browser, 'Bob', room);

    const sa = await snap(a);
    const sb = await snap(b);
    expect(sa.mode).toBe('online');
    expect(sa.playerId).not.toBe(sb.playerId);
    await expect.poll(async () => otherPlayers(await snap(a)).map((f) => f.id)).toContain(sb.playerId);
    await expect.poll(async () => otherPlayers(await snap(b)).map((f) => f.id)).toContain(sa.playerId);
    await expect.poll(async () => (await snap(b)).names[sa.playerId]).toBe('Alice');
    await expect.poll(async () => (await snap(a)).names[sb.playerId]).toBe('Bob');

    // Two players start a match; nobody moves during the countdown.
    await waitForPlay(a);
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

  test('a page reload resumes the same player, who can still move', async ({ browser }) => {
    await requireServerFeatures('resume-fresh-seq');
    const a = await joinAs(browser, 'Carol', freshRoom('reload'));
    const id = (await snap(a)).playerId;
    await a.keyboard.down('d');
    await a.waitForTimeout(500);
    await a.keyboard.up('d');
    await a.reload();
    await expect.poll(async () => (await snap(a)).status, { timeout: joinTimeout }).toBe('online');
    expect((await snap(a)).playerId).toBe(id);
    // Regression: the reloaded page restarts its input sequence at 1 and the server used to ignore it.
    const before = (await snap(a)).player!;
    await a.keyboard.down('s');
    await expect
      .poll(async () => {
        const now = (await snap(a)).player!;
        return Math.hypot(now.x - before.x, now.y - before.y);
      })
      .toBeGreaterThan(0.5);
    await a.keyboard.up('s');
    await a.context().close();
  });

  test('?offline ignores the server and runs the training ground', async ({ page }) => {
    await gotoGame(page, `/?offline&server=${encodeURIComponent(serverUrl)}`);
    await expect.poll(async () => (await snap(page)).mode).toBe('offline');
  });
});
