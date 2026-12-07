import { expect, test } from '@playwright/test';
import {
  fighterIn,
  freshRoom,
  joinAs,
  onlineSpec,
  remote,
  requireServerFeatures,
  shootAt,
  snap,
  waitForPlay,
  walkTo,
} from './online';

// Phase 5: a whole (short) match in a private room — waiting, countdown, the clock, a kill, results that
// agree in both browsers, and the next match starting with fresh scores.

onlineSpec();
// Skip when the deployed server runs other gameplay tuning (a PR preview before the server deploys).
test.beforeEach(async () => requireServerFeatures());

const MATCH_SECONDS = 30; // the shortest a private room allows

test.describe('Phase 5 complete FFA match', () => {
  test('waiting → countdown (frozen) → 30 s match with a kill → results on both screens → next match', async ({
    browser,
  }) => {
    test.setTimeout(remote ? 240_000 : 120_000);
    await requireServerFeatures('matches', 'custom-match-length', 'private-rooms');
    const room = freshRoom('match');

    // Alone: free practice while waiting.
    const alice = await joinAs(browser, 'Alice', room, MATCH_SECONDS);
    await expect.poll(async () => (await snap(alice)).match?.phase).toBe('waiting');
    await expect(alice.locator('#match-banner')).toContainText('Waiting for players (1/2)');

    // A second player starts the countdown; nobody can move during it.
    const bob = await joinAs(browser, 'Bob', room);
    await expect.poll(async () => (await snap(alice)).match?.phase).toBe('countdown');
    const frozenAt = (await snap(alice)).player!;
    await alice.keyboard.down('d');
    await alice.waitForTimeout(400);
    expect((await snap(alice)).match?.phase).toBe('countdown');
    expect((await snap(alice)).player).toMatchObject({ x: frozenAt.x, y: frozenAt.y });
    await alice.keyboard.up('d');

    // The match: the clock runs from the room's length.
    await waitForPlay(alice);
    await waitForPlay(bob);
    const playing = (await snap(alice)).match!;
    expect(playing.number).toBe(1);
    expect(playing.secondsLeft).toBeGreaterThan(MATCH_SECONDS - 6);
    expect(playing.secondsLeft).toBeLessThanOrEqual(MATCH_SECONDS);
    await expect(alice.locator('#match-banner')).toHaveText(/^0:[0-3]\d$/);

    // Tab shows the live scoreboard.
    await alice.keyboard.down('Tab');
    await expect.poll(async () => (await snap(alice)).scoreboardVisible).toBe(true);
    await expect(alice.locator('#scoreboard')).toContainText('Bob');
    await alice.keyboard.up('Tab');
    await expect.poll(async () => (await snap(alice)).scoreboardVisible).toBe(false);

    // Bob walks into range and Alice takes him down.
    const aliceId = (await snap(alice)).playerId;
    const bobId = (await snap(bob)).playerId;
    await walkTo(bob, 24.5, 4.6);
    await walkTo(bob, 10.5, 4.6);
    await shootAt(alice, bobId, async () => fighterIn(await snap(alice), bobId)?.alive === false);

    // Results, the same in both browsers: Alice first with the kill, Bob's death counted.
    await expect
      .poll(async () => (await snap(alice)).match?.phase, { timeout: MATCH_SECONDS * 1000 })
      .toBe('results');
    await expect.poll(async () => (await snap(bob)).match?.phase).toBe('results');
    const ra = (await snap(alice)).match!.results!;
    const rb = (await snap(bob)).match!.results!;
    expect(ra).toEqual(rb);
    expect(ra[0]).toMatchObject({ playerId: aliceId, name: 'Alice', rank: 1, kills: 1, deaths: 0 });
    expect(ra.find((r) => r.playerId === bobId)).toMatchObject({ name: 'Bob', kills: 0, deaths: 1 });
    expect((await snap(alice)).scoreboardVisible).toBe(true);
    await expect(alice.locator('#scoreboard')).toContainText('Results');
    await expect(bob.locator('#scoreboard')).toContainText('Next match in');

    // Next match: a new countdown, then fresh scores.
    await expect.poll(async () => (await snap(alice)).match?.phase, { timeout: 20_000 }).toBe('countdown');
    await waitForPlay(alice);
    const second = await snap(alice);
    expect(second.match!.number).toBe(2);
    expect(second.player).toMatchObject({ kills: 0, deaths: 0 });
    expect(fighterIn(second, bobId)).toMatchObject({ kills: 0, deaths: 0 });

    await alice.context().close();
    await bob.context().close();
  });
});
