// P1 skeleton (/, was /play.html): single-player training on generated land with the shared sim. The gate: every
// class can use LMB, Q, E and R (all 12 skills), and blows land on a training dummy.
// `?training=fast` charges the ultimate almost at once; `?quality=test` keeps software WebGL usable.

import { expect, test, type Page } from '@playwright/test';

interface PlayState {
  frames: number;
  classId: string;
  hero: { x: number; y: number; hp: number; ult: number; alive: boolean };
  casts: Record<string, number>;
  totals: { hits: number; attacks: number; slashes: number; dashes: number; blinks: number; zones: number };
  trailRingsDrawn: number;
  rainArrowsDrawn: number;
  flyingArrowFrames: number;
  dummyScreen: { x: number; y: number } | null;
  dummies: Array<{ hp: number; maxHp: number }>;
}
type Hook = { state(): PlayState };

const state = (page: Page) => page.evaluate(() => (window as unknown as { __play: Hook }).__play.state());
/** Software WebGL in CI can drop to a frame or two a second. */
const SLOW = { timeout: 45_000 };

const CLASSES = ['knight', 'ranger', 'mage', 'rogue'] as const;

test.describe('P1 training ground', () => {
  const errors: string[] = [];
  test('the controls hint mentions the right-click hop', async ({ page }) => {
    await expect(page.locator('.plate .keys')).toContainText('右鍵 + WASD 閃避跳躍');
  });

  test.beforeEach(async ({ page }) => {
    errors.length = 0;
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    await page.goto('/?quality=test&seed=2026&training=fast');
    await page.waitForFunction(
      () => ((window as unknown as { __play?: Hook }).__play?.state().frames ?? 0) > 3,
      null,
      { timeout: 60_000 },
    );
  });
  test.afterEach(() => {
    expect(errors, errors.join('\n')).toEqual([]);
  });

  test('blows aimed at the still dummy land on it', async ({ page }) => {
    await page.keyboard.press('Digit2'); // ranger: arrows reach it from the spawn
    const s = (await state(page)).dummyScreen!;
    expect(s).not.toBeNull();
    await page.mouse.move(s.x, s.y);
    await page.mouse.down();
    await expect.poll(async () => (await state(page)).totals.hits, SLOW).toBeGreaterThan(0);
    await page.mouse.up();
    const d = (await state(page)).dummies;
    expect(d.some((x) => x.hp < x.maxHp)).toBe(true);
  });

  test('every class can use all four of its attacks (LMB, Q, E, R)', async ({ page }) => {
    test.setTimeout(240_000);
    const vp = page.viewportSize()!;
    await page.mouse.move(vp.width * 0.62, vp.height * 0.42);
    for (const [i, cls] of CLASSES.entries()) {
      await page.keyboard.press(`Digit${i + 1}`);
      await expect.poll(async () => (await state(page)).classId, SLOW).toBe(cls);
      for (const [key, slot] of [
        ['KeyQ', 'q'],
        ['KeyE', 'e'],
        ['KeyR', 'r'],
      ] as const) {
        await page.keyboard.down(key);
        await expect
          .poll(async () => (await state(page)).casts[`${cls}.${slot}`] ?? 0, SLOW)
          .toBeGreaterThan(0);
        await page.keyboard.up(key);
      }
      await page.mouse.down();
      await expect.poll(async () => (await state(page)).casts[`${cls}.basic`] ?? 0, SLOW).toBeGreaterThan(0);
      await page.mouse.up();
    }
  });

  test('WASD walks relative to the view and Space dashes', async ({ page }) => {
    const before = (await state(page)).hero;
    await page.keyboard.down('KeyS');
    await expect
      .poll(async () => {
        const h = (await state(page)).hero;
        return Math.hypot(h.x - before.x, h.y - before.y);
      }, SLOW)
      .toBeGreaterThan(1);
    await page.keyboard.down('Space');
    await expect.poll(async () => (await state(page)).totals.dashes, SLOW).toBeGreaterThan(0);
    await page.keyboard.up('Space');
    await page.keyboard.up('KeyS');
  });

  test('right click + a direction hops and leaves a trail of rings along the path', async ({ page }) => {
    const before = (await state(page)).hero;
    await page.keyboard.down('KeyS');
    await page.mouse.move(400, 300);
    await page.mouse.down({ button: 'right' });
    await page.mouse.up({ button: 'right' });
    await expect.poll(async () => (await state(page)).totals.blinks, SLOW).toBeGreaterThan(0);
    await expect.poll(async () => (await state(page)).trailRingsDrawn, SLOW).toBeGreaterThanOrEqual(2);
    await page.keyboard.up('KeyS');
    const h = (await state(page)).hero;
    expect(Math.hypot(h.x - before.x, h.y - before.y)).toBeGreaterThan(1);
  });

  test('the ranger arrow rain draws arrows falling into the marked circle', async ({ page }) => {
    await page.keyboard.press('Digit2');
    const s = (await state(page)).dummyScreen!;
    await page.mouse.move(s.x, s.y);
    await page.keyboard.down('KeyE');
    await expect.poll(async () => (await state(page)).totals.zones, SLOW).toBeGreaterThan(0);
    await page.keyboard.up('KeyE');
    await expect.poll(async () => (await state(page)).rainArrowsDrawn, SLOW).toBeGreaterThan(0);
  });

  test('the ranger piercing shot is drawn as a flying arrow', async ({ page }) => {
    await page.keyboard.press('Digit2');
    const s = (await state(page)).dummyScreen!;
    await page.mouse.move(s.x, s.y);
    await page.keyboard.down('KeyQ');
    await expect.poll(async () => (await state(page)).flyingArrowFrames, SLOW).toBeGreaterThan(0);
    await page.keyboard.up('KeyQ');
  });
});

test('?timescale slows the game clock (for screenshots of short effects)', async ({ page }) => {
  type Clock = { state(): { frames: number; timescale: number; time: number } };
  const read = () => page.evaluate(() => (window as unknown as { __play: Clock }).__play.state());
  await page.goto('/?quality=test&seed=2026&timescale=0.25');
  await page.waitForFunction(
    () => ((window as unknown as { __play?: Clock }).__play?.state().frames ?? 0) > 3,
    null,
    { timeout: 60_000 },
  );
  const a = await read();
  expect(a.timescale).toBe(0.25);
  const wallStart = Date.now();
  await page.waitForTimeout(3000);
  const b = await read();
  const wall = (Date.now() - wallStart) / 1000;
  const game = b.time - a.time;
  expect(game).toBeGreaterThan(0);
  // A quarter of wall time (plus slack for the fixed-step remainder); never close to real time.
  expect(game).toBeLessThan(wall * 0.4);
});
