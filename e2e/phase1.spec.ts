// Phase 1 acceptance in a real browser: the game loads without errors, WASD moves the player at the
// same speed in every direction, the camera follows, and mouse aim matches Phaser's own camera after
// scrolling, zooming and resizing.

import { expect, test, type Page } from '@playwright/test';
import { KITS, PLAYER_MOVEMENT, type FighterClass } from '@arena/shared';

interface Snapshot {
  player: { x: number; y: number; vx: number; vy: number; classId: FighterClass };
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
    await page.goto('/?offline'); // training ground, even where a game server is configured
    await page.waitForFunction(() => {
      const a = (window as unknown as { __arena?: { snapshot(): unknown } }).__arena;
      return !!a && a.snapshot() !== null;
    });
    await page.waitForTimeout(500);
  });

  test.afterEach(() => {
    expect(errors, errors.join('\n')).toEqual([]);
  });

  // Checks steady-state velocity while a key is held and waits for conditions instead of fixed delays.
  // On slow CI runners (software WebGL) the game can run behind wall-clock time — long frames are capped
  // at 0.25 s of catch-up — so "hold 350 ms, expect top speed" and distance-over-time checks were flaky.
  test('WASD reaches the same top speed in all 8 directions, in the right direction', async ({ page }) => {
    const speedOf = async () => {
      const s = await snap(page);
      return Math.hypot(s.player.vx, s.player.vy);
    };
    // Top walking speed of the class being played (the default class unless the URL says otherwise).
    const MAX_SPEED = PLAYER_MOVEMENT.maxSpeed * KITS[(await snap(page)).player.classId].speedFactor;
    // Opposite pairs back to back, so the player returns near the spawn and never reaches a wall.
    // Expected world directions: screen dir (sx, sy) → world (sx/64 + sy/32, sy/32 − sx/64), normalized.
    const dirs: Array<[string, string[], number, number]> = [
      ['D', ['d'], 1, 0],
      ['A', ['a'], -1, 0],
      ['S', ['s'], 0, 1],
      ['W', ['w'], 0, -1],
      ['W+A', ['w', 'a'], -1, -1],
      ['S+D', ['s', 'd'], 1, 1],
      ['W+D', ['w', 'd'], 1, -1],
      ['S+A', ['s', 'a'], -1, 1],
    ];
    for (const [label, keys, sx, sy] of dirs) {
      const wx = sx / 64 + sy / 32;
      const wy = sy / 32 - sx / 64;
      const len = Math.hypot(wx, wy);
      for (const k of keys) await page.keyboard.down(k);
      // Top speed takes ~0.11 s of game time; allow generous wall-clock time for slow runners.
      await expect
        .poll(speedOf, { message: `${label} reaches top speed`, timeout: 5000 })
        .toBeCloseTo(MAX_SPEED, 6);
      const s = await snap(page);
      for (const k of keys) await page.keyboard.up(k);
      const speed = Math.hypot(s.player.vx, s.player.vy);
      const dot = (s.player.vx * wx + s.player.vy * wy) / (speed * len);
      expect(dot, `${label} direction`).toBeGreaterThan(0.9999);
      await expect
        .poll(speedOf, { message: `${label}: stops when keys are released`, timeout: 5000 })
        .toBe(0);
    }
  });

  test('mouse aim stays exact while the camera scrolls, after zoom and after resize', async ({ page }) => {
    await page.mouse.move(400, 600);
    const before = await expectAimMatches(page, 400, 600);

    // Walk until the camera has scrolled the world under the still mouse by > 0.3 tiles (polling, not a fixed
    // delay: slow runners cover less ground per wall-clock second), then check aim while still moving.
    await page.keyboard.down('d');
    await expect
      .poll(
        async () => {
          const s = await snap(page);
          return Math.hypot(s.mouseWorld!.x - before.mouseWorld!.x, s.mouseWorld!.y - before.mouseWorld!.y);
        },
        { timeout: 10_000, message: 'camera scrolls under the still mouse' },
      )
      .toBeGreaterThan(0.3);
    await expectAimMatches(page, 400, 600);
    await page.keyboard.up('d');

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
