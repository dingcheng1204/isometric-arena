import { describe, expect, it } from 'vitest';
import { worldToScreen } from '@arena/shared';
import { clientToGame, clientToWorld, gameToIso, isoToGame, type CameraView } from './viewport';

const baseCam: CameraView = { x: 0, y: 0, width: 800, height: 600, scrollX: 0, scrollY: 0, zoom: 1 };

describe('clientToGame', () => {
  it('is the identity offset when the canvas is not CSS-scaled', () => {
    const rect = { left: 10, top: 20, width: 800, height: 600 };
    expect(clientToGame(110, 220, rect, 800, 600)).toEqual({ x: 100, y: 200 });
  });

  it('undoes CSS scaling (canvas shown at half size)', () => {
    const rect = { left: 0, top: 0, width: 400, height: 300 };
    expect(clientToGame(200, 150, rect, 800, 600)).toEqual({ x: 400, y: 300 });
  });
});

describe('gameToIso / isoToGame', () => {
  const cams: CameraView[] = [
    baseCam,
    { ...baseCam, scrollX: -400, scrollY: 120 },
    { ...baseCam, zoom: 2, scrollX: 37.5, scrollY: -88 },
    { ...baseCam, zoom: 0.5, width: 1920, height: 1080, scrollX: -960, scrollY: 0 },
    { ...baseCam, x: 50, y: 30, zoom: 1.5 },
  ];

  it('are inverses for every camera setup', () => {
    for (const cam of cams) {
      for (const [gx, gy] of [
        [0, 0],
        [400, 300],
        [799, 1],
        [123.4, 567.8],
      ] as const) {
        const iso = gameToIso(gx, gy, cam);
        const back = isoToGame(iso.x, iso.y, cam);
        expect(back.x).toBeCloseTo(gx, 9);
        expect(back.y).toBeCloseTo(gy, 9);
      }
    }
  });

  it('maps the viewport centre to the camera midpoint regardless of zoom', () => {
    for (const zoom of [0.5, 1, 2, 3]) {
      const cam = { ...baseCam, zoom, scrollX: 100, scrollY: -50 };
      const iso = gameToIso(400, 300, cam);
      expect(iso.x).toBeCloseTo(100 + 400, 9);
      expect(iso.y).toBeCloseTo(-50 + 300, 9);
    }
  });

  it('scales distances from the centre by 1/zoom', () => {
    const cam = { ...baseCam, zoom: 2 };
    const centre = gameToIso(400, 300, cam);
    const right = gameToIso(500, 300, cam);
    expect(right.x - centre.x).toBeCloseTo(50, 9);
  });
});

describe('clientToWorld', () => {
  it('finds the world point under the cursor after scroll, zoom and CSS scaling', () => {
    // Put world (7.25, 3.5) somewhere on screen and check we read it back.
    const target = { x: 7.25, y: 3.5 };
    const iso = worldToScreen(target.x, target.y);
    const cam: CameraView = { ...baseCam, zoom: 1.75, scrollX: iso.x - 320, scrollY: iso.y - 250 };
    const game = isoToGame(iso.x, iso.y, cam);
    // Canvas displayed at 75% size, offset in the page.
    const rect = { left: 40, top: 60, width: 600, height: 450 };
    const clientX = rect.left + game.x * (rect.width / 800);
    const clientY = rect.top + game.y * (rect.height / 600);
    const w = clientToWorld(clientX, clientY, rect, 800, 600, cam);
    expect(w.x).toBeCloseTo(target.x, 9);
    expect(w.y).toBeCloseTo(target.y, 9);
  });
});
