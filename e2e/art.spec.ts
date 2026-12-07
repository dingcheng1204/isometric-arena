// Phase 6c in a real browser: the pixel art loads (character sheets, ground tiles, obstacles) and the
// fighter's sprite follows its state — idle, walk cycle, attack swing — and faces where it aims.

import { expect, test, type Page } from '@playwright/test';

interface Snap {
  playerId: string;
  fighters: Array<{ id: string; x: number; y: number; animation: string }>;
}
type Hook = {
  snapshot(): Snap | null;
  worldToClient(x: number, y: number): { x: number; y: number };
  game: { textures: { exists(key: string): boolean } };
};

const snap = async (page: Page) =>
  (await page.evaluate(() => (window as unknown as { __arena: Hook }).__arena.snapshot()))!;
const myAnim = async (page: Page) => {
  const s = await snap(page);
  return s.fighters.find((f) => f.id === s.playerId)!.animation;
};

test.describe('Phase 6c art', () => {
  const errors: string[] = [];
  test.beforeEach(async ({ page }) => {
    errors.length = 0;
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    // Missing art shows up as failed requests, not console errors.
    page.on('requestfailed', (r) => errors.push(`failed: ${r.url()}`));
    page.on('response', (r) => {
      if (r.url().includes('/assets/') && r.status() >= 400) errors.push(`${r.status()}: ${r.url()}`);
    });
    await page.goto('/?offline&class=knight');
    await page.waitForFunction(() => {
      const a = (window as unknown as { __arena?: Hook }).__arena;
      return !!a && a.snapshot() !== null;
    });
  });
  test.afterEach(() => {
    expect(errors, errors.join('\n')).toEqual([]);
  });

  test('character sheets, ground tiles and obstacles are loaded', async ({ page }) => {
    const keys = await page.evaluate(() => {
      const t = (window as unknown as { __arena: Hook }).__arena.game.textures;
      return [
        'char-knight',
        'char-ranger-glow',
        'char-mage',
        'char-rogue',
        'world-tiles',
        'world-obstacles',
        'arena-floor',
      ].map((k) => [k, t.exists(k)]);
    });
    for (const [k, ok] of keys) expect(ok, `${k} loaded`).toBe(true);
  });

  test('the sprite walks, swings and turns to face where it aims', async ({ page }) => {
    await expect.poll(() => myAnim(page)).toMatch(/^char-knight-(front|back)-idle$/);

    await page.keyboard.down('d');
    await expect.poll(() => myAnim(page)).toMatch(/-walk$/);
    await page.keyboard.up('d');
    await expect.poll(() => myAnim(page)).toMatch(/-idle$/);

    // Aim up the screen (above the player): seen from behind.
    const me = (await snap(page)).fighters.find((f) => f.id === 'p1')!;
    const c = await page.evaluate(
      ([x, y]) => (window as unknown as { __arena: Hook }).__arena.worldToClient(x, y),
      [me.x, me.y] as const,
    );
    await page.mouse.move(c.x + 5, c.y - 150);
    await expect.poll(() => myAnim(page)).toBe('char-knight-back-idle');
    // Aim down the screen: facing the camera.
    await page.mouse.move(c.x + 5, c.y + 150);
    await expect.poll(() => myAnim(page)).toBe('char-knight-front-idle');

    // Swing.
    await page.mouse.down();
    await expect.poll(() => myAnim(page)).toBe('char-knight-front-attack');
    await page.mouse.up();
  });
});
