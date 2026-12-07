import { describe, expect, it } from 'vitest';
import { angleOf, NO_KEYS, screenToWorld, worldToScreen } from '@arena/shared';
import { CAMERA, TOUCH } from '../config/gameConfig';
import { assistAim, screenDirToWorldAngle, stickToKeys, stickVector, zoomForViewport } from './touchMath';

const close = (a: number, b: number) =>
  expect(Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)))).toBeLessThan(1e-9);

describe('stickVector', () => {
  it('measures the thumb offset as a direction and a 0..1 strength, capped at the stick radius', () => {
    expect(stickVector(100, 100, 130, 140, 50)).toEqual({ dx: 30, dy: 40, strength: 1 });
    expect(stickVector(100, 100, 115, 100, 50)).toEqual({ dx: 15, dy: 0, strength: 0.3 });
    expect(stickVector(100, 100, 100, 100, 50).strength).toBe(0);
  });
});

describe('stickToKeys', () => {
  it('turns a screen direction into the nearest of 8 WASD directions (keys are screen-relative)', () => {
    expect(stickToKeys(1, 0, 1)).toEqual({ ...NO_KEYS, right: true });
    expect(stickToKeys(0, -1, 1)).toEqual({ ...NO_KEYS, up: true });
    expect(stickToKeys(-1, 1, 1)).toEqual({ ...NO_KEYS, left: true, down: true });
    expect(stickToKeys(1, 0.3, 1)).toEqual({ ...NO_KEYS, right: true }); // within 22.5° of right
    expect(stickToKeys(1, 0.6, 1)).toEqual({ ...NO_KEYS, right: true, down: true });
  });

  it('a light touch inside the dead zone does nothing', () => {
    expect(stickToKeys(1, 0, TOUCH.moveDeadZone * 0.9)).toEqual(NO_KEYS);
  });
});

describe('screenDirToWorldAngle', () => {
  it('is the world angle of a direction drawn on screen (inverse of the isometric projection)', () => {
    for (const worldAngle of [0, 0.4, Math.PI / 2, 2.5, -2, -Math.PI / 4]) {
      const a = worldToScreen(0, 0);
      const b = worldToScreen(Math.cos(worldAngle), Math.sin(worldAngle));
      close(screenDirToWorldAngle(b.x - a.x, b.y - a.y), worldAngle);
    }
    // Straight right on screen is world (+x, −y): screenToWorld agrees.
    const w = screenToWorld(64, 0);
    close(screenDirToWorldAngle(64, 0), angleOf(w.x, w.y));
  });
});

describe('assistAim', () => {
  const me = { x: 10, y: 10 };
  it('snaps to the enemy closest to the aim direction within the assist cone and range', () => {
    const enemies = [
      { x: 16, y: 10.6 }, // ~5.7° off, 6 tiles
      { x: 10, y: 4 }, // 90° off
    ];
    const snapped = assistAim(me, 0, enemies);
    close(snapped, Math.atan2(0.6, 6));
  });

  it('leaves the aim alone when nobody is inside the cone or in range', () => {
    expect(assistAim(me, 0, [{ x: 10, y: 15 }])).toBe(0);
    expect(assistAim(me, 0, [{ x: 10 + TOUCH.aimAssistRange + 1, y: 10 }])).toBe(0);
    expect(assistAim(me, 1.2, [])).toBe(1.2);
  });

  it('prefers the smaller angle over the nearer enemy', () => {
    const a = assistAim(me, 0, [
      { x: 12, y: 10.5 }, // 2 tiles, ~14° off
      { x: 18, y: 10.3 }, // 8 tiles, ~2° off
    ]);
    close(a, Math.atan2(0.3, 8));
  });
});

describe('zoomForViewport', () => {
  it('keeps the desktop zoom on big screens and zooms out on short (phone landscape) screens', () => {
    expect(zoomForViewport(800)).toBe(CAMERA.defaultZoom);
    expect(zoomForViewport(1200)).toBe(CAMERA.defaultZoom);
    const phone = zoomForViewport(390);
    expect(phone).toBeLessThan(CAMERA.defaultZoom);
    expect(phone).toBeCloseTo(390 / TOUCH.visibleIsoHeight, 9);
    expect(zoomForViewport(100)).toBe(CAMERA.minZoom);
  });
});
