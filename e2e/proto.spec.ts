// P0 hand-drawn prototype (/proto.html) in a real browser: the shaders compile and draw a picture (not a
// blank page), the three palettes look different, WASD walks the knight across the generated land, and a
// click swings the sword. `?quality=test` keeps software WebGL in CI fast enough.

import { expect, test, type Page } from '@playwright/test';

interface ProtoState {
  frames: number;
  fps: number;
  scale: number;
  quality: string;
  seed: number;
  palette: number;
  hero: { x: number; y: number; h: number; swinging: boolean };
  /** Sword swings started since the page loaded. */
  swings: number;
  stats: { mean: [number, number, number]; spread: number } | null;
  statsSerial: number;
}
type Hook = { state(): ProtoState; requestStats(): void };

const state = (page: Page) => page.evaluate(() => (window as unknown as { __proto: Hook }).__proto.state());

/** Colour statistics of a frame drawn after this call (software WebGL in CI can take seconds a frame). */
async function stats(page: Page): Promise<NonNullable<ProtoState['stats']>> {
  const before = (await state(page)).statsSerial;
  await page.evaluate(() => (window as unknown as { __proto: Hook }).__proto.requestStats());
  await expect.poll(async () => (await state(page)).statsSerial, { timeout: 45_000 }).toBeGreaterThan(before);
  return (await state(page)).stats!;
}

test.describe('P0 hand-drawn prototype', () => {
  const errors: string[] = [];
  test.beforeEach(async ({ page }) => {
    errors.length = 0;
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    await page.goto('/proto.html?quality=test&seed=2026');
    await page.waitForFunction(
      () => ((window as unknown as { __proto?: Hook }).__proto?.state().frames ?? 0) > 3,
      null,
      { timeout: 60_000 },
    );
  });
  test.afterEach(() => {
    expect(errors, errors.join('\n')).toEqual([]);
  });

  test('the shaders draw a picture with paper, pencil and ink', async ({ page }) => {
    const s = await stats(page);
    // cream paper overall, but far from flat: strokes, shade and contours
    expect(s.mean[0]).toBeGreaterThan(0.45);
    expect(s.spread).toBeGreaterThan(0.04);
    const st = await state(page);
    expect(st.quality).toBe('test');
    expect(st.seed).toBe(2026);
  });

  test('the three palettes look different', async ({ page }) => {
    await page.keyboard.press('1');
    await expect.poll(async () => (await state(page)).palette).toBe(0);
    const cream = await stats(page);
    await page.keyboard.press('3');
    await expect.poll(async () => (await state(page)).palette).toBe(2);
    const kraft = await stats(page);
    // kraft paper is darker and browner than cream
    expect(kraft.mean[2]).toBeLessThan(cream.mean[2] - 0.05);
  });

  test('WASD walks the knight over the land, and a click swings the sword', async ({ page }) => {
    const before = (await state(page)).hero;
    await page.keyboard.down('KeyW');
    await expect
      .poll(
        async () => {
          const h = (await state(page)).hero;
          return Math.hypot(h.x - before.x, h.y - before.y);
        },
        { timeout: 45_000 },
      ) // software WebGL on CI can drop to a few fps
      .toBeGreaterThan(1.5);
    await page.keyboard.up('KeyW');
    const after = (await state(page)).hero;
    expect(after.h).toBeGreaterThan(0); // standing on the ground
    await page.mouse.click(640, 400);
    await expect.poll(async () => (await state(page)).swings, { timeout: 45_000 }).toBe(1);
  });
});
