// Phase 6a game feel in a real browser: landing hits freezes the action for a moment (hit-stop) and throws
// sparks, a kill shakes the screen, dashing leaves afterimages, sounds play, and M mutes (remembered on
// reload). Read through window.__arena; none of this changes the simulation.

import { expect, test, type Page } from '@playwright/test';

interface Snapshot {
  fighters: Array<{ id: string; x: number; y: number; alive: boolean }>;
  hoverTargetId: string | null;
  totals: { hits: number; dashes: number };
  feel: {
    muted: boolean;
    hitStops: number;
    frozen: boolean;
    shakes: number;
    shaking: boolean;
    sounds: number;
    bursts: number;
    ghosts: number;
    ghostsMade: number;
  };
}
type ArenaHook = { snapshot(): Snapshot; worldToClient(x: number, y: number): { x: number; y: number } };

const snap = (page: Page) =>
  page.evaluate(() => (window as unknown as { __arena: ArenaHook }).__arena.snapshot());

async function open(page: Page): Promise<void> {
  await page.goto('/?offline');
  await page.waitForFunction(() => {
    const a = (window as unknown as { __arena?: ArenaHook }).__arena;
    return !!a && a.snapshot() !== null;
  });
  await page.waitForTimeout(300);
}

test.describe('Phase 6a game feel', () => {
  const errors: string[] = [];

  test.beforeEach(async ({ page }) => {
    errors.length = 0;
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    await open(page);
  });

  test.afterEach(() => {
    expect(errors, errors.join('\n')).toEqual([]);
  });

  test('hits freeze and spark, the kill shakes the screen, and sounds play', async ({ page }) => {
    const d = (await snap(page)).fighters.find((f) => f.id === 'dummy-still')!;
    const c = await page.evaluate(
      ([x, y]) => (window as unknown as { __arena: ArenaHook }).__arena.worldToClient(x, y),
      [d.x, d.y] as const,
    );
    await page.mouse.move(c.x, c.y - 20);
    await expect.poll(async () => (await snap(page)).hoverTargetId).toBe('dummy-still');
    await page.mouse.down();

    let sawSparks = false;
    await expect
      .poll(
        async () => {
          const s = await snap(page);
          if (s.feel.bursts > 0) sawSparks = true;
          return s.feel.hitStops > 0 && sawSparks;
        },
        { timeout: 10_000, message: 'a landed hit starts a hit-stop and sparks' },
      )
      .toBe(true);

    await expect
      .poll(async () => (await snap(page)).fighters.find((f) => f.id === 'dummy-still')!.alive, {
        timeout: 20_000,
        message: 'dummy dies',
      })
      .toBe(false);
    await page.mouse.up();
    const after = await snap(page);
    expect(after.feel.shakes, 'the kill shakes the screen').toBeGreaterThanOrEqual(1);
    expect(after.feel.sounds, 'shots and hits are heard').toBeGreaterThan(0);
  });

  test('dashing leaves afterimages', async ({ page }) => {
    // Held until the game reads it: a quick press can fall between two frames.
    await page.keyboard.down('d');
    await page.keyboard.down('Space');
    await expect
      .poll(async () => (await snap(page)).totals.dashes, { timeout: 10_000, message: 'dash happens' })
      .toBe(1);
    await page.keyboard.up('Space');
    await page.keyboard.up('d');
    // A 0.18 s dash at 60 fps drops a ghost every 25 ms; software WebGL in CI may skip frames.
    await expect
      .poll(async () => (await snap(page)).feel.ghostsMade, { timeout: 5_000, message: 'afterimages drawn' })
      .toBeGreaterThanOrEqual(2);
    // They fade away again.
    await expect.poll(async () => (await snap(page)).feel.ghosts, { timeout: 5_000 }).toBe(0);
  });

  test('M mutes and unmutes; the choice survives a reload', async ({ page }) => {
    const badge = page.locator('.mute-badge');
    expect((await snap(page)).feel.muted).toBe(false);
    await expect(badge).toBeHidden();
    await page.keyboard.press('m');
    await expect.poll(async () => (await snap(page)).feel.muted).toBe(true);
    await expect(badge).toBeVisible();

    await open(page);
    expect((await snap(page)).feel.muted).toBe(true);
    await expect(badge).toBeVisible();

    await page.keyboard.press('m');
    await expect.poll(async () => (await snap(page)).feel.muted).toBe(false);
    await expect(badge).toBeHidden();
  });
});
