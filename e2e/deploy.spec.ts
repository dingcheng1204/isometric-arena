// Deploy smoke test: the site serves the build of the expected commit and the game boots.
// Locally it checks the preview server; in the deployed-site workflow it checks the host's URL with
// EXPECTED_SHA set to the commit that was deployed.

import { expect, test } from '@playwright/test';

test('serves /version.json for the expected commit', async ({ request }) => {
  const res = await request.get('/version.json');
  expect(res.status()).toBe(200);
  const v = (await res.json()) as { sha: string; builtAt: string };
  expect(v.sha).toMatch(/^([0-9a-f]{40}|dev)$/);
  expect(Number.isNaN(Date.parse(v.builtAt))).toBe(false);
  const expected = process.env.EXPECTED_SHA?.trim();
  if (expected) expect(v.sha).toBe(expected);
});

test('game boots without errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto('/?quality=test&seed=2026');
  await page.waitForFunction(
    () =>
      ((window as unknown as { __play?: { state(): { frames: number } } }).__play?.state().frames ?? 0) > 3,
    null,
    { timeout: 60_000 },
  );
  expect(errors, errors.join('\n')).toEqual([]);
});

test('the open-world game is the home page, and the old /play.html address redirects to it', async ({
  page,
}) => {
  await page.goto('/?quality=test');
  await expect(page).toHaveTitle(/訓練場/);
  // The redirect lives in vercel.json, so only the deployed site has it (E2E_BASE_URL set).
  test.skip(!process.env.E2E_BASE_URL, 'redirects are served by Vercel only');
  await page.goto('/play.html?quality=test&seed=7');
  expect(new URL(page.url()).pathname).toBe('/');
  expect(new URL(page.url()).searchParams.get('seed')).toBe('7');
});
