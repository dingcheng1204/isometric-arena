import { expect, test, type Page } from '@playwright/test';
import {
  fighterIn,
  freshRoom,
  joinAs,
  joinTimeout,
  onlineSpec,
  remote,
  requireServerFeatures,
  serverUrl,
  snap,
  waitForPlay,
  walkTo,
  type OnlineSnap,
  gotoGame,
} from './online';
import { fingers, phoneContext, rotate, type Fingers } from './touch';

// Phase 5.5: phones. Portrait asks to turn the phone; in landscape the touch controls move, aim and fire,
// and a phone can play a whole match against a desktop player.

interface PhoneSnap extends OnlineSnap {
  zoom: number;
  totals: { hits: number; attacks: number; slashes: number; dashes: number; casts: number };
  touch: { enabled: boolean; portraitBlocked: boolean };
}
const phoneSnap = (page: Page) => snap(page) as Promise<PhoneSnap>;

const clientOf = (page: Page, x: number, y: number) =>
  page.evaluate(
    ([wx, wy]) =>
      (
        window as unknown as { __arena: { worldToClient(x: number, y: number): { x: number; y: number } } }
      ).__arena.worldToClient(wx, wy),
    [x, y] as const,
  );

/** Holds the aim stick (right half of the screen) pointed at `target` as drawn, until `done()`. */
async function aimStickAt(
  page: Page,
  f: Fingers,
  targetId: string,
  done: () => Promise<boolean>,
  timeoutMs = 20_000,
) {
  const { width, height } = page.viewportSize()!;
  const ox = width * 0.75;
  const oy = height * 0.55;
  await f.down(2, ox, oy);
  const deadline = Date.now() + timeoutMs;
  const startTotals = (await phoneSnap(page)).totals;
  try {
    while (!(await done())) {
      if (Date.now() > deadline) {
        // Say why: did the phone fire, where was everyone, could the page run?
        const s = await phoneSnap(page);
        const page_ = await page.evaluate(() => ({
          visible: document.visibilityState,
          fullscreen: !!document.fullscreenElement,
          size: [innerWidth, innerHeight],
        }));
        throw new Error(
          `target still standing: ${JSON.stringify({
            attacks: s.totals.attacks - startTotals.attacks,
            hits: s.totals.hits - startTotals.hits,
            me: s.player,
            target: fighterIn(s, targetId),
            aim: (s as unknown as { aimAngle: number | null }).aimAngle,
            match: s.match?.phase,
            touch: s.touch,
            page: page_,
          })}`,
        );
      }
      const s = await phoneSnap(page);
      const t = fighterIn(s, targetId);
      if (s.player && t?.alive) {
        const me = await clientOf(page, s.player.x, s.player.y);
        const them = await clientOf(page, t.x, t.y);
        const len = Math.hypot(them.x - me.x, them.y - me.y) || 1;
        await f.move(2, ox + ((them.x - me.x) / len) * 50, oy + ((them.y - me.y) / len) * 50);
      }
      await page.waitForTimeout(100);
    }
  } finally {
    await f.up(2);
  }
}

/**
 * Steers the phone's player to a world point with the move stick (left half), re-aiming the thumb every
 * 100 ms like walkTo does with WASD. Screen direction of a world step (dx, dy): (dx − dy, (dx + dy) / 2).
 */
async function stickWalkTo(
  page: Page,
  f: Fingers,
  x: number,
  y: number,
  tolerance = 0.5,
  timeoutMs = 20_000,
) {
  const [ox, oy] = [150, 250];
  await f.down(1, ox, oy);
  const deadline = Date.now() + timeoutMs;
  try {
    for (;;) {
      const me = (await phoneSnap(page)).player!;
      const dx = x - me.x;
      const dy = y - me.y;
      if (Math.hypot(dx, dy) < tolerance) return;
      if (Date.now() > deadline) throw new Error(`stickWalkTo(${x}, ${y}) stuck at (${me.x}, ${me.y})`);
      const sx = dx - dy;
      const sy = (dx + dy) / 2;
      const len = Math.hypot(sx, sy) || 1;
      await f.move(1, ox + (sx / len) * 50, oy + (sy / len) * 50);
      await page.waitForTimeout(100);
    }
  } finally {
    await f.up(1);
  }
}

test.describe('Phase 5.5 mobile', () => {
  test('portrait asks to rotate; landscape shows touch controls that move, aim, fire and cast Q', async ({
    browser,
  }) => {
    const context = await phoneContext(browser, false);
    const page = await context.newPage();
    await gotoGame(page, '/?offline');
    await expect
      .poll(async () => (await phoneSnap(page)).touch)
      .toEqual({ enabled: true, portraitBlocked: true });
    await expect(page.locator('#rotate-prompt')).toBeVisible();

    await rotate(page, 'landscape');
    await expect.poll(async () => (await phoneSnap(page)).touch.portraitBlocked).toBe(false);
    await expect(page.locator('#rotate-prompt')).toBeHidden();
    await expect(page.locator('#touch-controls .btn.skill')).toBeVisible();
    await expect(page.locator('#controls-help')).toBeHidden();
    await expect(page.locator('#debug-panel')).toBeHidden();
    // Zoomed out to fit the short screen.
    await expect.poll(async () => (await phoneSnap(page)).zoom).toBeLessThan(1);

    const f = await fingers(page);
    // Move stick (left half): push down → the player walks screen-down, i.e. world +x +y.
    const start = (await phoneSnap(page)).player!;
    await f.drag(1, 150, 250, 0, 50);
    await page.waitForTimeout(500);
    await f.up(1);
    const moved = (await phoneSnap(page)).player!;
    expect(moved.x - start.x).toBeGreaterThan(0.5);
    expect(moved.y - start.y).toBeGreaterThan(0.5);

    // Aim stick (right half) at the training dummy: fires, and the aim assist lands hits.
    await aimStickAt(page, f, 'dummy-still', async () => (await phoneSnap(page)).totals.hits >= 2);
    const after = (await phoneSnap(page)).totals;
    expect(after.attacks).toBeGreaterThanOrEqual(2);
    // Released: no more shots.
    await page.waitForTimeout(600);
    const settled = (await phoneSnap(page)).totals.attacks;
    await page.waitForTimeout(800);
    expect((await phoneSnap(page)).totals.attacks).toBe(settled);

    // Q button: casts the class's Q skill.
    const box = (await page.locator('#touch-controls .btn.skill').boundingBox())!;
    await f.down(3, box.x + box.width / 2, box.y + box.height / 2);
    await expect.poll(async () => (await phoneSnap(page)).totals.casts).toBeGreaterThanOrEqual(1);
    await f.up(3);

    // Back to portrait: input is ignored.
    await rotate(page, 'portrait');
    await expect.poll(async () => (await phoneSnap(page)).touch.portraitBlocked).toBe(true);
    const frozen = (await phoneSnap(page)).player!;
    await f.drag(1, 100, 500, 0, 50);
    await page.waitForTimeout(500);
    await f.up(1);
    expect((await phoneSnap(page)).player).toMatchObject({ x: frozen.x, y: frozen.y });
    await context.close();
  });

  test('a phone in landscape plays a whole match against a desktop player', async ({ browser }) => {
    onlineSpec();
    test.setTimeout(remote ? 240_000 : 120_000);
    await requireServerFeatures('matches', 'custom-match-length', 'private-rooms');
    const room = freshRoom('phone');

    const context = await phoneContext(browser, true);
    const phone = await context.newPage();
    await gotoGame(phone, `/?server=${encodeURIComponent(serverUrl)}&name=Phone&room=${room}&match=60`);
    await expect.poll(async () => (await phoneSnap(phone)).status, { timeout: joinTimeout }).toBe('online');
    const desktop = await joinAs(browser, 'Desk', room);
    await waitForPlay(phone);
    await waitForPlay(desktop);

    const f = await fingers(phone);
    // The phone walks with the stick into the open lane between the top spawns (a clear line of fire: a
    // fixed-length push could end behind the wall at (8, 6) on a slow connection).
    await stickWalkTo(phone, f, 4.5, 4.6);

    // The desktop player walks into range; the phone takes him down with the aim stick.
    const phoneId = (await phoneSnap(phone)).playerId;
    const deskId = (await snap(desktop)).playerId;
    await walkTo(desktop, 24.5, 4.6);
    await walkTo(desktop, 10.5, 4.6);
    await aimStickAt(
      phone,
      f,
      deskId,
      async () => fighterIn(await phoneSnap(phone), deskId)?.alive === false,
    );

    // The match ends and the phone shows the results, with itself first.
    await expect.poll(async () => (await phoneSnap(phone)).match?.phase, { timeout: 70_000 }).toBe('results');
    const results = (await phoneSnap(phone)).match!.results!;
    expect(results[0]).toMatchObject({ playerId: phoneId, name: 'Phone', kills: 1 });
    await expect(phone.locator('#scoreboard')).toBeVisible();
    await expect(phone.locator('#scoreboard')).toContainText('Results');

    await context.close();
    await desktop.context().close();
  });
});
