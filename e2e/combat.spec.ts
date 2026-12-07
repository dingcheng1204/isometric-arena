// Phase 2 acceptance in a real browser: attack a dummy until it dies, it respawns; slash and dash work; the
// input recording is available. Waits poll game state instead of fixed delays (CI runs slower than real
// time with software WebGL).

import { expect, test, type Page } from '@playwright/test';
import { createArenaMap, replayRecording, type CombatWorld, type Recording } from '@arena/shared';

interface FighterSnap {
  id: string;
  kind: string;
  x: number;
  y: number;
  hp: number;
  alive: boolean;
}
interface Snapshot {
  player: { x: number; y: number; hp: number; alive: boolean; kills: number; skillReadyAt: number };
  fighters: FighterSnap[];
  time: number;
  hoverTargetId: string | null;
  totals: { hits: number; deaths: number; attacks: number; slashes: number; dashes: number };
}

type ArenaHook = {
  snapshot(): Snapshot;
  worldToClient(x: number, y: number): { x: number; y: number };
  recording(): { frames: unknown[]; start: { tick: number } } | null;
};

const snap = (page: Page) =>
  page.evaluate(() => (window as unknown as { __arena: ArenaHook }).__arena.snapshot());
const fighter = (s: Snapshot, id: string) => s.fighters.find((f) => f.id === id)!;

test.describe('Phase 2 combat', () => {
  const errors: string[] = [];

  test.beforeEach(async ({ page }) => {
    errors.length = 0;
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    await page.goto('/?offline'); // training ground, even where a game server is configured
    await page.waitForFunction(() => {
      const a = (window as unknown as { __arena?: ArenaHook }).__arena;
      return !!a && a.snapshot() !== null;
    });
    await page.waitForTimeout(300);
  });

  test.afterEach(() => {
    expect(errors, errors.join('\n')).toEqual([]);
  });

  test('shooting the dummy kills it (hit → damage → death) and it respawns with full HP', async ({
    page,
  }) => {
    const d = fighter(await snap(page), 'dummy-still');
    const c = await page.evaluate(
      ([x, y]) => (window as unknown as { __arena: ArenaHook }).__arena.worldToClient(x, y),
      [d.x, d.y] as const,
    );
    // Point at the dummy's body, not its feet: the client must snap the aim onto it.
    await page.mouse.move(c.x, c.y - 20);
    await expect.poll(async () => (await snap(page)).hoverTargetId).toBe('dummy-still');

    await page.mouse.down();
    await expect
      .poll(async () => fighter(await snap(page), 'dummy-still').alive, {
        timeout: 20_000,
        message: 'dummy dies',
      })
      .toBe(false);
    await page.mouse.up();

    const dead = await snap(page);
    expect(dead.totals.hits).toBeGreaterThanOrEqual(10); // 100 HP / 10 per missile
    expect(dead.player.kills).toBe(1);
    expect(fighter(dead, 'dummy-still').hp).toBe(0);

    await expect
      .poll(async () => fighter(await snap(page), 'dummy-still').alive, {
        timeout: 15_000,
        message: 'respawns',
      })
      .toBe(true);
    const back = fighter(await snap(page), 'dummy-still');
    expect(back.hp).toBe(100);
    expect(back.x).toBe(d.x);
    expect(back.y).toBe(d.y);
  });

  test('Q starts the slash (with cooldown) and Space dashes', async ({ page }) => {
    // The knight's Q (whirlwind) is a slash; the default ranger's is a piercing shot.
    await page.goto('/?offline&class=knight');
    await page.waitForFunction(() => {
      const a = (window as unknown as { __arena?: ArenaHook }).__arena;
      return !!a && a.snapshot() !== null;
    });
    const before = await snap(page);
    await page.keyboard.down('q');
    await expect.poll(async () => (await snap(page)).totals.slashes, { timeout: 10_000 }).toBe(1);
    await page.keyboard.up('q');
    const afterSlash = await snap(page);
    expect(afterSlash.player.skillReadyAt).toBeGreaterThan(afterSlash.time);

    await page.keyboard.down('d');
    await page.keyboard.down('Space');
    await expect.poll(async () => (await snap(page)).totals.dashes, { timeout: 10_000 }).toBe(1);
    await page.keyboard.up('Space');
    await page.keyboard.up('d');
    // Dash covers ~4.3 tiles in game time (24 tiles/s × 0.18 s); then walking stops.
    await expect
      .poll(
        async () => {
          const p = (await snap(page)).player;
          return Math.hypot(p.x - before.player.x, p.y - before.player.y);
        },
        { timeout: 10_000 },
      )
      .toBeGreaterThan(2.5);
  });

  test('a recording exported from the browser replays to exactly the same world in Node', async ({
    page,
  }) => {
    // Do some real combat so the recording has projectiles, hits and movement in it.
    const d = fighter(await snap(page), 'dummy-still');
    const c = await page.evaluate(
      ([x, y]) => (window as unknown as { __arena: ArenaHook }).__arena.worldToClient(x, y),
      [d.x, d.y] as const,
    );
    await page.mouse.move(c.x, c.y - 20);
    await page.mouse.down();
    await page.keyboard.down('s');
    await expect.poll(async () => (await snap(page)).totals.hits, { timeout: 15_000 }).toBeGreaterThan(2);
    await page.keyboard.up('s');
    await page.mouse.up();

    // Read the recording and the live world in the same frame.
    const { rec, live } = await page.evaluate(() => {
      const a = (
        window as unknown as { __arena: ArenaHook & { game: { scene: { getScene(k: string): unknown } } } }
      ).__arena;
      // Offline the simulation lives in the scene's LocalSession.
      const scene = a.game.scene.getScene('arena') as { session: { world: CombatWorld } };
      return {
        rec: a.recording() as unknown as Recording,
        live: JSON.parse(JSON.stringify(scene.session.world)),
      };
    });
    expect(rec.frames.length).toBeGreaterThan(30);
    const { world } = replayRecording(rec, createArenaMap());
    expect(world.tick).toBe(live.tick);
    expect(world.fighters).toEqual(live.fighters);
    expect(world.projectiles).toEqual(live.projectiles);
  });
});
