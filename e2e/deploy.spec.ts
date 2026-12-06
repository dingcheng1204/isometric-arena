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
  await page.goto('/?offline');
  await page.waitForFunction(() => {
    const a = (window as unknown as { __arena?: { snapshot(): unknown } }).__arena;
    return !!a && a.snapshot() !== null;
  });
  await expect(page.locator('#debug-panel')).toContainText('build');
  expect(errors, errors.join('\n')).toEqual([]);
});
