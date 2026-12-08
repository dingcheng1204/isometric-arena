import { describe, expect, it } from 'vitest';
import { orbitCamera, project } from '../proto/camera';
import { groundHit, pickBody, screenRay } from './aim';

describe('3D mouse aim', () => {
  const cam = orbitCamera([20, 1, 30], 0.7, 0.62, 15, 34);

  it('screenRay inverts project: the ray through a projected point passes through it', () => {
    const p: [number, number, number] = [23, 1.5, 27];
    const s = project(p, cam, 1280, 720)!;
    const { o, d } = screenRay(cam, 1280, 720, s[0], s[1]);
    const v = [p[0] - o[0], p[1] - o[1], p[2] - o[2]];
    const t = v[0]! * d[0] + v[1]! * d[1] + v[2]! * d[2];
    const miss = Math.hypot(o[0] + d[0] * t - p[0], o[1] + d[1] * t - p[1], o[2] + d[2] * t - p[2]);
    expect(miss).toBeLessThan(1e-6);
  });

  it('groundHit finds the clicked ground point on flat and on hilly land', () => {
    const flat = () => 1;
    const target: [number, number, number] = [24, 1, 26];
    const s = project(target, cam, 1280, 720)!;
    const { o, d } = screenRay(cam, 1280, 720, s[0], s[1]);
    const hit = groundHit(o, d, flat)!;
    expect(Math.hypot(hit.x - 24, hit.y - 26)).toBeLessThan(0.01);

    const hills = (x: number, y: number) => 1 + Math.sin(x * 0.5) * Math.cos(y * 0.4);
    const top: [number, number, number] = [22, hills(22, 31), 31];
    const s2 = project(top, cam, 1280, 720)!;
    const r2 = screenRay(cam, 1280, 720, s2[0], s2[1]);
    const h2 = groundHit(r2.o, r2.d, hills)!;
    expect(Math.hypot(h2.x - 22, h2.y - 31)).toBeLessThan(0.05);
  });

  it('returns null for a ray into the sky', () => {
    expect(groundHit([0, 5, 0], [0, 1, 0], () => 0)).toBeNull();
  });
});

describe('clicking on a body', () => {
  it('picks the body under the cursor even when it stands higher than the ground behind it', () => {
    const cam = orbitCamera([10, 1, 10], 0.6, 0.62, 14, 34);
    const body = { x: 13, y: 10, h: 2 };
    const s = project([body.x, body.h + 0.9, body.y], cam, 1280, 720)!;
    const r = screenRay(cam, 1280, 720, s[0], s[1]);
    expect(pickBody(r.o, r.d, [{ x: 8, y: 14, h: 1 }, body])).toBe(1);
  });

  it('picks the nearer of two bodies on the same line, and nothing when the ray misses', () => {
    const o: [number, number, number] = [0, 1, 0];
    const d: [number, number, number] = [1, 0, 0];
    expect(
      pickBody(o, d, [
        { x: 6, y: 0, h: 0 },
        { x: 3, y: 0, h: 0 },
      ]),
    ).toBe(1);
    expect(pickBody(o, d, [{ x: 3, y: 2, h: 0 }])).toBe(-1);
    expect(pickBody(o, d, [{ x: -3, y: 0, h: 0 }])).toBe(-1);
  });
});
