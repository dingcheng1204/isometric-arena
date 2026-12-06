// Phase 1 acceptance in a real browser: the game loads without errors, WASD moves the player at the
// same speed in every direction, the camera follows, and mouse aim matches Phaser's own camera after
// scrolling, zooming and resizing.

import { expect, test, type Page } from '@playwright/test';

interface Snapshot {
  player: { x: number; y: number; vx: number; vy: number };
  mouseWorld: { x: number; y: number } | null;
  aimAngle: number | null;
  zoom: number;
  playerDepth: number;
}

const snap = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { __arena: { snapshot(): unknown } }).__arena.snapshot(),
  ) as Promise<Snapshot>;

/**
 * The game's snapshot plus the world point under a client position computed with Phaser's own camera
 * (independent of our helper). Both are read in ONE evaluate call so they come from the same frame —
 * two separate calls let a frame run in between and show one frame of camera motion as "error".
 */
async function snapWithPhaserWorldAt(page: Page, cx: number, cy: number) {
  return page.evaluate(
    ([x, y]) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const a = (window as any).__arena;
      const g = a.game;
      const cam = g.scene.getScene('arena').cameras.main;
      const r = g.canvas.getBoundingClientRect();
      const gx = ((x - r.left) * g.scale.gameSize.width) / r.width;
      const gy = ((y - r.top) * g.scale.gameSize.height) / r.height;
      const p = cam.getWorldPoint(gx, gy);
      return { s: a.snapshot(), ref: { x: p.x / 64 + p.y / 32, y: p.y / 32 - p.x / 64 } };
    },
    [cx, cy] as const,
  ) as Promise<{ s: Snapshot; ref: { x: number; y: number } }>;
}

async function expectAimMatches(page: Page, cx: number, cy: number) {
  await page.waitForTimeout(120);
  const { s, ref } = await snapWithPhaserWorldAt(page, cx, cy);
  expect(s.mouseWorld).not.toBeNull();
  const err = Math.hypot(s.mouseWorld!.x - ref.x, s.mouseWorld!.y - ref.y);
  expect(err, `aim error ${err.toFixed(4)} tiles`).toBeLessThan(0.02);
  return s;
}

async function hold(page: Page, keys: string[], ms: number) {
  for (const k of keys) await page.keyboard.down(k);
  await page.waitForTimeout(ms);
  for (const k of keys) await page.keyboard.up(k);
  await page.waitForTimeout(400); // let deceleration finish
}

test.describe('Phase 1 sandbox', () => {
  const errors: string[] = [];

  test.beforeEach(async ({ page }) => {
    errors.length = 0;
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    await page.goto('/');
    await page.waitForFunction(() => {
      const a = (window as unknown as { __arena?: { snapshot(): unknown } }).__arena;
      return !!a && a.snapshot() !== null;
    });
    await page.waitForTimeout(500);
  });

  test.afterEach(() => {
    expect(errors, errors.join('\n')).toEqual([]);
  });

  test('WASD moves the player the same distance straight and diagonally', async ({ page }) => {
    const dist: Record<string, number> = {};
    for (const [label, keys] of [
      ['D', ['d']],
      ['S', ['s']],
      ['W+A', ['w', 'a']],
      ['S+D', ['s', 'd']],
    ] as const) {
      const a = (await snap(page)).player;
      await hold(page, [...keys], 600);
      const b = (await snap(page)).player;
      dist[label] = Math.hypot(b.x - a.x, b.y - a.y);
    }
    const values = Object.values(dist);
    const spread = (Math.max(...values) - Math.min(...values)) / Math.max(...values);
    expect(Math.min(...values), JSON.stringify(dist)).toBeGreaterThan(1);
    // Real-time key timing adds noise; the exact equality is covered by unit tests.
    expect(spread, JSON.stringify(dist)).toBeLessThan(0.1);
    const s = await snap(page);
    expect(Math.hypot(s.player.vx, s.player.vy)).toBe(0);
  });

  test('mouse aim stays exact while the camera scrolls, after zoom and after resize', async ({ page }) => {
    await page.mouse.move(400, 600);
    const before = await expectAimMatches(page, 400, 600);

    await page.keyboard.down('d');
    await page.waitForTimeout(500);
    const during = await expectAimMatches(page, 400, 600);
    await page.keyboard.up('d');
    expect(
      Math.hypot(during.mouseWorld!.x - before.mouseWorld!.x, during.mouseWorld!.y - before.mouseWorld!.y),
    ).toBeGreaterThan(0.3);

    await page.mouse.move(700, 250);
    for (let i = 0; i < 4; i++) {
      await page.mouse.wheel(0, -100);
      await page.waitForTimeout(60);
    }
    expect((await snap(page)).zoom).toBeGreaterThan(1.3);
    await expectAimMatches(page, 700, 250);

    await page.setViewportSize({ width: 900, height: 640 });
    await page.waitForTimeout(400);
    await page.mouse.move(200, 500);
    await expectAimMatches(page, 200, 500);
  });

  test('camera keeps the player near the centre of the screen', async ({ page }) => {
    await hold(page, ['s', 'd'], 800);
    await page.waitForTimeout(800);
    const offset = await page.evaluate(() => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const scene = (window as any).__arena.game.scene.getScene('arena');
      const mid = scene.cameras.main.midPoint;
      const p = scene.snapshot().player;
      return Math.hypot((p.x - p.y) * 32 - mid.x, (p.x + p.y) * 16 - mid.y);
    });
    expect(offset).toBeLessThan(40);
  });
});
