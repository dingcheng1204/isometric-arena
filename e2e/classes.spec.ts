// Phase 6b in a real browser: the class picker (C, click, remembered), every class's Q / E / R in the
// training ground, a meteor landing on a dummy, rogue stealth; online, a class picked in one browser shows
// up in the other, and a stealthed rogue disappears from the other player's screen.

import { expect, test, type Page } from '@playwright/test';
import { CLASS_IDS, KITS, type ClassId } from '@arena/shared';
import {
  fighterIn,
  freshRoom,
  joinAs,
  onlineSpec,
  requireServerFeatures,
  snap as onlineSnap,
  waitForPlay,
} from './online';

interface Snap {
  player: {
    x: number;
    y: number;
    hp: number;
    maxHp: number;
    classId: string;
    nextClassId: string | null;
    ult: number;
    skillReadyAt: number;
    abilityReadyAt: number;
    stealthed: boolean;
  } | null;
  fighters: Array<{ id: string; x: number; y: number; hp: number; classId: string; hidden: boolean }>;
  time: number;
  totals: { hits: number; casts: number; dashes: number };
  classPickerOpen: boolean;
  playerId: string;
}
type Hook = { snapshot(): Snap; worldToClient(x: number, y: number): { x: number; y: number } };

const snap = (page: Page) => page.evaluate(() => (window as unknown as { __arena: Hook }).__arena.snapshot());

async function training(page: Page, classId?: ClassId): Promise<void> {
  await page.goto(`/?offline${classId ? `&class=${classId}` : ''}`);
  await page.waitForFunction(() => {
    const a = (window as unknown as { __arena?: Hook }).__arena;
    return !!a && a.snapshot() !== null;
  });
  await page.waitForTimeout(300);
}

async function aimAt(page: Page, id: string): Promise<void> {
  const f = (await snap(page)).fighters.find((x) => x.id === id)!;
  const c = await page.evaluate(
    ([x, y]) => (window as unknown as { __arena: Hook }).__arena.worldToClient(x, y),
    [f.x, f.y] as const,
  );
  await page.mouse.move(c.x, c.y);
}

/** Holds a key until the game counts one more cast (a quick tap can fall between frames). */
async function cast(page: Page, key: string): Promise<void> {
  const before = (await snap(page)).totals.casts;
  await page.keyboard.down(key);
  await expect
    .poll(async () => (await snap(page)).totals.casts, { timeout: 10_000, message: `${key} casts` })
    .toBeGreaterThan(before);
  await page.keyboard.up(key);
}

test.describe('Phase 6b classes (training)', () => {
  const errors: string[] = [];
  test.beforeEach(async ({ page }) => {
    errors.length = 0;
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
  });
  test.afterEach(() => {
    expect(errors, errors.join('\n')).toEqual([]);
  });

  test('C opens the picker; picking a class switches at once and is remembered', async ({ page }) => {
    await training(page);
    expect((await snap(page)).classPickerOpen).toBe(false); // automated browsers skip the first-visit offer
    await page.keyboard.press('c');
    await expect(page.locator('#class-picker')).toBeVisible();
    await expect(page.locator('#class-picker .card')).toHaveCount(4);
    await page.locator('#class-picker .card[data-class="mage"]').click();
    await expect(page.locator('#class-picker')).toBeHidden();
    await expect.poll(async () => (await snap(page)).player?.classId).toBe('mage');
    expect((await snap(page)).player).toMatchObject({ hp: KITS.mage.maxHp, maxHp: KITS.mage.maxHp });
    await expect(page.locator('#hud .slot.skill .label')).toHaveText('閃現');

    // Keys 1–4 pick too.
    await page.keyboard.press('c');
    await expect(page.locator('#class-picker')).toBeVisible();
    await page.keyboard.press('4');
    await expect.poll(async () => (await snap(page)).player?.classId).toBe('rogue');

    // Remembered on reload (no ?class=).
    await training(page);
    expect((await snap(page)).player?.classId).toBe('rogue');
  });

  for (const classId of CLASS_IDS) {
    test(`${classId}: Q, E and R (once charged) all cast`, async ({ page }) => {
      await training(page, classId);
      await aimAt(page, 'dummy-still');
      await cast(page, 'q');
      await page.waitForTimeout(400); // let a wind-up or charge finish before the next skill
      await cast(page, 'e');
      await page.waitForTimeout(400);
      // Training charges the ultimate in a few seconds.
      await expect
        .poll(async () => (await snap(page)).player!.ult, { timeout: 20_000 })
        .toBeGreaterThanOrEqual(100);
      await cast(page, 'r');
      await expect.poll(async () => (await snap(page)).player!.ult).toBeLessThan(50);
    });
  }

  test('a mage meteor aimed at the dummy lands on it', async ({ page }) => {
    await training(page, 'mage');
    await aimAt(page, 'dummy-still');
    await expect
      .poll(async () => (await snap(page)).player!.ult, { timeout: 20_000 })
      .toBeGreaterThanOrEqual(100);
    const hp = (await snap(page)).fighters.find((f) => f.id === 'dummy-still')!.hp;
    await cast(page, 'r');
    await expect
      .poll(async () => (await snap(page)).fighters.find((f) => f.id === 'dummy-still')!.hp, {
        timeout: 10_000,
      })
      .toBe(hp - (KITS.mage.r as { damage: number }).damage);
  });

  test('a rogue is stealthed after the shadow dash, and attacking reveals them', async ({ page }) => {
    await training(page, 'rogue');
    await page.keyboard.down('Space');
    await expect.poll(async () => (await snap(page)).player!.stealthed, { timeout: 10_000 }).toBe(true);
    await page.keyboard.up('Space');
    await page.mouse.move(300, 300);
    await page.mouse.down();
    await expect.poll(async () => (await snap(page)).player!.stealthed, { timeout: 5_000 }).toBe(false);
    await page.mouse.up();
  });
});

test.describe('Phase 6b classes (online)', () => {
  onlineSpec();

  test('a class picked in one browser shows in the other; a stealthed rogue vanishes from it', async ({
    browser,
  }) => {
    await requireServerFeatures('classes', 'private-rooms');
    const room = freshRoom('classes');
    const alice = await joinAs(browser, 'Alice', room, undefined, '&class=ranger');
    const aliceId = (await snap(alice)).playerId;
    // Alone in the room (free practice): the pick applies at once.
    await alice.keyboard.press('c');
    await alice.locator('#class-picker .card[data-class="knight"]').click();
    await expect.poll(async () => (await snap(alice)).player?.classId).toBe('knight');

    const bob = await joinAs(browser, 'Bob', room, undefined, '&class=rogue');
    const bobId = (await snap(bob)).playerId;
    await expect.poll(async () => fighterIn(await onlineSnap(bob), aliceId)?.classId).toBe('knight');
    await expect.poll(async () => fighterIn(await onlineSnap(alice), bobId)?.classId).toBe('rogue');

    await waitForPlay(alice);
    await waitForPlay(bob);
    // Mid-match picks wait for the next respawn.
    await alice.keyboard.press('c');
    await alice.locator('#class-picker .card[data-class="mage"]').click();
    await expect.poll(async () => (await snap(alice)).player?.nextClassId).toBe('mage');
    expect((await snap(alice)).player?.classId).toBe('knight');

    // Bob's shadow dash: hidden on Alice's screen, then visible again when stealth runs out.
    await bob.keyboard.down('Space');
    await expect.poll(async () => (await snap(bob)).player!.stealthed, { timeout: 10_000 }).toBe(true);
    await bob.keyboard.up('Space');
    await expect
      .poll(async () => fighterIn(await onlineSnap(alice), bobId)?.hidden, { timeout: 10_000 })
      .toBe(true);
    await expect
      .poll(async () => fighterIn(await onlineSnap(alice), bobId)?.hidden, { timeout: 10_000 })
      .toBe(false);
    await alice.context().close();
    await bob.context().close();
  });
});
