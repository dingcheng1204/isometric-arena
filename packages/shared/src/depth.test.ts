import { describe, expect, it } from 'vitest';
import { PLAYER_RADIUS } from './constants';
import { depthKey, tileAnchor } from './depth';
import { worldToScreen } from './isometric';

describe('depthKey', () => {
  it('orders by projected screen Y of the ground anchor', () => {
    const pts = [
      [1, 1],
      [3, 0.5],
      [0, 4],
      [2.2, 2.2],
    ] as const;
    const byKey = [...pts].sort((a, b) => depthKey(a[0], a[1]) - depthKey(b[0], b[1]));
    const byScreenY = [...pts].sort((a, b) => worldToScreen(a[0], a[1]).y - worldToScreen(b[0], b[1]).y);
    expect(byKey).toEqual(byScreenY);
  });

  it('puts a player standing in front of an obstacle in front of it, and behind when behind', () => {
    const obstacle = tileAnchor(10, 10);
    const obstacleDepth = depthKey(obstacle.x, obstacle.y);
    // Touching the obstacle's front faces (+x and +y sides, toward the bottom of the screen).
    const frontRight = depthKey(11 + PLAYER_RADIUS, 10.5);
    const frontLeft = depthKey(10.5, 11 + PLAYER_RADIUS);
    // Touching its back faces (−x and −y sides, toward the top of the screen).
    const backLeft = depthKey(10 - PLAYER_RADIUS, 10.5);
    const backRight = depthKey(10.5, 10 - PLAYER_RADIUS);
    expect(frontRight).toBeGreaterThan(obstacleDepth);
    expect(frontLeft).toBeGreaterThan(obstacleDepth);
    expect(backLeft).toBeLessThan(obstacleDepth);
    expect(backRight).toBeLessThan(obstacleDepth);
  });
});
