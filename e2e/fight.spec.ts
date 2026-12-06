import { expect, test, type Page } from '@playwright/test';
import {
  freshRoom,
  joinAs,
  onlineSpec,
  requireServerFeatures,
  snap,
  walkTo,
  type OnlineSnap,
} from './online';

// Phase 4: two players fight on the game server. The clients only send inputs; HP, the kill and the respawn
// point all come from the server and both browsers agree on them.

onlineSpec();

const fighter = (s: OnlineSnap, id: string) => s.fighters.find((f) => f.id === id);

/** Keeps the mouse on `targetId` as drawn on `page` and holds the left button until `done()` says stop. */
async function shootAt(page: Page, targetId: string, done: () => Promise<boolean>, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  let pressed = false;
  try {
    while (!(await done())) {
      if (Date.now() > deadline) throw new Error('target still standing');
      const t = fighter(await snap(page), targetId);
      if (t?.alive) {
        // Aim a little above the feet, on the sprite: the client snaps the aim to the hovered fighter.
        const at = await page.evaluate(
          ([x, y]) =>
            (
              window as unknown as {
                __arena: { worldToClient(x: number, y: number): { x: number; y: number } };
              }
            ).__arena.worldToClient(x, y),
          [t.x, t.y] as const,
        );
        await page.mouse.move(at.x, at.y - 12);
        if (!pressed) {
          await page.mouse.down();
          pressed = true;
        }
      }
      await page.waitForTimeout(100);
    }
  } finally {
    if (pressed) await page.mouse.up();
  }
}

test.describe('Phase 4 authoritative combat', () => {
  test('Alice shoots Bob dead: the server decides the hits, both browsers see the kill, Bob respawns far away', async ({
    browser,
  }) => {
    await requireServerFeatures('private-rooms', 'fair-respawn');
    const room = freshRoom('fight');
    const alice = await joinAs(browser, 'Alice', room);
    const bob = await joinAs(browser, 'Bob', room);
    const aliceId = (await snap(alice)).playerId;
    const bobId = (await snap(bob)).playerId;
    // A fresh private room: Alice at the first spawn (3.5, 3.5), Bob at the second (26.5, 3.5), an open lane
    // between them.
    expect((await snap(alice)).player).toMatchObject({ x: 3.5, y: 3.5 });
    expect((await snap(bob)).player).toMatchObject({ x: 26.5, y: 3.5 });

    // Bob walks into range (missiles reach ~9.6 tiles) down the middle of the open lane: rows 3–5 are clear
    // across the map, but walls sit just above it at (14, 2) and (16, 2), and WASD steering zig-zags.
    await walkTo(bob, 24.5, 4.6);
    await walkTo(bob, 10.5, 4.6);
    await expect.poll(async () => fighter(await snap(alice), bobId)?.x ?? 99).toBeLessThan(11.5);

    // Alice holds the trigger on Bob until her view of the server says he's down.
    await shootAt(alice, bobId, async () => fighter(await snap(alice), bobId)?.alive === false);

    // Both browsers agree, from server state: Bob dead with 0 HP, one death; Alice one kill.
    await expect.poll(async () => (await snap(bob)).player?.alive).toBe(false);
    const bobView = await snap(bob);
    expect(bobView.player).toMatchObject({ hp: 0, deaths: 1 });
    expect(fighter(bobView, aliceId)).toMatchObject({ kills: 1 });
    const aliceView = await snap(alice);
    expect(aliceView.player).toMatchObject({ kills: 1, deaths: 0, alive: true });
    expect(fighter(aliceView, bobId)).toMatchObject({ alive: false, hp: 0, deaths: 1 });

    // Kill feed on both screens.
    await expect.poll(async () => (await snap(alice)).killFeed).toContain('You defeated Bob');
    await expect.poll(async () => (await snap(bob)).killFeed).toContain('Alice defeated you');

    // Bob comes back after 3 s at the spawn farthest from Alice (she stands near (3.5, 3.5)): (26.5, 26.5).
    await expect.poll(async () => (await snap(bob)).player?.alive, { timeout: 10_000 }).toBe(true);
    const back = (await snap(bob)).player!;
    expect(back.hp).toBe(100);
    expect(Math.hypot(back.x - 26.5, back.y - 26.5)).toBeLessThan(0.5);

    await alice.context().close();
    await bob.context().close();
  });

  test('a player who closes the page is shown away and can not be targeted', async ({ browser }) => {
    await requireServerFeatures('private-rooms', 'away-players');
    const room = freshRoom('away');
    const alice = await joinAs(browser, 'Alice', room);
    const bob = await joinAs(browser, 'Bob', room);
    const bobId = (await snap(bob)).playerId;
    await expect.poll(async () => fighter(await snap(alice), bobId)?.away).toBe(false);

    await bob.context().close();
    // The server keeps Bob's fighter for the resume grace period, marked away.
    await expect.poll(async () => fighter(await snap(alice), bobId)?.away, { timeout: 10_000 }).toBe(true);
    expect((await snap(alice)).names[bobId]).toBe('Bob');

    // Hovering him doesn't pick him as a target.
    const b = fighter(await snap(alice), bobId)!;
    const at = await alice.evaluate(
      ([x, y]) =>
        (
          window as unknown as { __arena: { worldToClient(x: number, y: number): { x: number; y: number } } }
        ).__arena.worldToClient(x, y),
      [b.x, b.y] as const,
    );
    await alice.mouse.move(at.x, at.y - 12);
    await alice.waitForTimeout(300);
    expect((await snap(alice)).hoverTargetId).toBeNull();
    await alice.context().close();
  });
});
