import { describe, expect, it } from 'vitest';
import { moveDirection, orbitCamera, project } from './camera';

describe('P0 camera', () => {
  it('the target sits in the middle of the screen', () => {
    const c = orbitCamera([10, 2, 20], 0.7, 0.8, 12, 45);
    const s = project([10, 2, 20], c, 800, 600)!;
    expect(s[0]).toBeCloseTo(400, 6);
    expect(s[1]).toBeCloseTo(300, 6);
  });

  it('W walks away from the camera and D to its right, whatever the yaw', () => {
    for (const yaw of [0, 1, 2.5, -2]) {
      const c = orbitCamera([0, 0, 0], yaw, 0.8, 12, 45);
      const w = moveDirection({ up: true, down: false, left: false, right: false }, yaw);
      // moving "forward" puts the point higher on screen
      const ahead = project([w.x, 0, w.y], c, 800, 600)!;
      expect(ahead[1]).toBeLessThan(300);
      expect(Math.abs(ahead[0] - 400)).toBeLessThan(1e-6 + 1);
      const d = moveDirection({ up: false, down: false, left: false, right: true }, yaw);
      const side = project([d.x, 0, d.y], c, 800, 600)!;
      expect(side[0]).toBeGreaterThan(400);
    }
  });

  it('no keys, no movement; diagonals are unit length', () => {
    expect(moveDirection({ up: false, down: false, left: false, right: false }, 1)).toEqual({ x: 0, y: 0 });
    const d = moveDirection({ up: true, down: false, left: true, right: false }, 0.3);
    expect(Math.hypot(d.x, d.y)).toBeCloseTo(1, 9);
  });

  it('points behind the camera do not project', () => {
    const c = orbitCamera([0, 0, 0], 0, 0.8, 12, 45);
    expect(project([0, 50, 100], c, 800, 600)).toBeNull();
  });
});
