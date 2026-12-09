// In-game report form on / (the single-player page): opening it stops the hero, typing in it never reaches the game, and
// submitting posts the player's text plus the game state to /api/report (stubbed here; the function itself
// is unit-tested in apps/web/src/report/intake.test.ts).

import { expect, test } from '@playwright/test';

type Hook = { state(): { frames: number; hero: { x: number; y: number }; classId: string } };
const state = (page: import('@playwright/test').Page) =>
  page.evaluate(() => (window as unknown as { __play: Hook }).__play.state());

test.beforeEach(async ({ page }) => {
  await page.goto('/?quality=test&seed=2026');
  await page.waitForFunction(
    () => ((window as unknown as { __play?: Hook }).__play?.state().frames ?? 0) > 3,
    null,
    { timeout: 60_000 },
  );
});

test('a bug report is sent with the game state, and typing in the form does not move the hero', async ({
  page,
}) => {
  let sent: Record<string, unknown> | null = null;
  await page.route('**/api/report', async (route) => {
    sent = route.request().postDataJSON();
    await route.fulfill({ status: 201, json: { ok: true, issue: 42 } });
  });

  await page.getByRole('button', { name: '回報' }).click();
  const dlg = page.locator('dialog.report');
  await expect(dlg).toBeVisible();
  const before = (await state(page)).hero;
  await dlg.getByLabel('標題').fill('Dash goes through walls');
  // WASD and Space typed here must not walk or dash the hero.
  await dlg.locator('textarea').pressSequentially('wwww dddd ssss aaaa — knight ends up inside a cliff');
  await page.waitForTimeout(300);
  const after = (await state(page)).hero;
  expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeLessThan(0.01);

  await dlg.getByRole('button', { name: '送出' }).click();
  await expect(dlg.getByRole('status')).toContainText('#42');
  await expect(dlg).toBeHidden({ timeout: 5_000 });

  expect(sent).not.toBeNull();
  const body = sent as unknown as {
    kind: string;
    title: string;
    website: string;
    context: { page: string; game: Record<string, unknown>; build: string };
  };
  expect(body.kind).toBe('bug');
  expect(body.title).toBe('Dash goes through walls');
  expect(body.website).toBe('');
  expect(body.context.page).toBe('play');
  expect(body.context.game.seed).toBe(2026);
  expect(body.context.game.classId).toBe((await state(page)).classId);
  expect(body.context.build).not.toBe('');
});

test('a failed submit keeps the form open with the reason', async ({ page }) => {
  await page.route('**/api/report', (route) =>
    route.fulfill({ status: 503, json: { ok: false, error: 'reports are not configured yet' } }),
  );
  await page.getByRole('button', { name: '回報' }).click();
  const dlg = page.locator('dialog.report');
  await dlg.getByText('想要的功能').click();
  await dlg.getByLabel('標題').fill('Fishing mini-game');
  await dlg.locator('textarea').fill('Let me fish in the rivers for loot.');
  await dlg.getByRole('button', { name: '送出' }).click();
  await expect(dlg.getByRole('status')).toContainText('not configured');
  await expect(dlg).toBeVisible();
  await expect(dlg.getByRole('button', { name: '送出' })).toBeEnabled();
});
