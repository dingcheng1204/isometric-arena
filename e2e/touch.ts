// Multi-touch for e2e on an emulated phone: raw touch points through the Chrome DevTools Protocol, which
// Chromium turns into real pointer events with pointerType 'touch' (what TouchControls listens to).
// Playwright itself can only tap.

import { devices, type Browser, type BrowserContext, type Page } from '@playwright/test';

/** A phone context (Pixel 7: touch, mobile viewport). Pass `landscape` to start sideways. */
export async function phoneContext(browser: Browser, landscape: boolean): Promise<BrowserContext> {
  const pixel = devices['Pixel 7'];
  const { width, height } = pixel.viewport;
  // The screen turns with the phone too: the game asks for fullscreen on the first touch, and a fullscreen
  // window takes the screen's size — a portrait screen would put a landscape game back into portrait.
  const size = landscape ? { width: height, height: width } : { width, height };
  return browser.newContext({ ...pixel, viewport: size, screen: size });
}

/**
 * Turns the phone: leaves fullscreen (the game may have entered it on the first touch, and a fullscreen
 * window can't be resized), then resizes the viewport.
 */
export async function rotate(page: Page, to: 'portrait' | 'landscape'): Promise<void> {
  await page.evaluate(() => (document.fullscreenElement ? document.exitFullscreen() : undefined));
  const s = devices['Pixel 7'].viewport;
  await page.setViewportSize(to === 'portrait' ? s : { width: s.height, height: s.width });
}

export interface Fingers {
  down(id: number, x: number, y: number): Promise<void>;
  move(id: number, x: number, y: number): Promise<void>;
  up(id: number): Promise<void>;
  /** Puts a finger down at (x, y) and drags it by (dx, dy) in a few steps. */
  drag(id: number, x: number, y: number, dx: number, dy: number): Promise<void>;
}

export async function fingers(page: Page): Promise<Fingers> {
  const cdp = await page.context().newCDPSession(page);
  const active = new Map<number, { x: number; y: number }>();
  const points = () => [...active].map(([id, p]) => ({ id, x: p.x, y: p.y }));
  // CDP compares each event's points with the previous ones: new ids press, missing ids release.
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd') =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : points() });
  const f: Fingers = {
    async down(id, x, y) {
      active.set(id, { x, y });
      await send('touchStart');
    },
    async move(id, x, y) {
      active.set(id, { x, y });
      await send('touchMove');
    },
    async up(id) {
      active.delete(id);
      await send(active.size ? 'touchMove' : 'touchEnd');
    },
    async drag(id, x, y, dx, dy) {
      await f.down(id, x, y);
      for (let i = 1; i <= 4; i++) await f.move(id, x + (dx * i) / 4, y + (dy * i) / 4);
    },
  };
  return f;
}
