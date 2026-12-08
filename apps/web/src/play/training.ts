// P1 training ground on generated land: the sim's tile map built from the terrain, plus the player, two
// dummies and a turret placed on open tiles near the spawn. Pure (no DOM, no GL), so it is unit-tested.

import { createWorld, isBlocked, type ArenaMap, type CombatWorld, DUMMY_PATROL_SPEED } from '@arena/shared';
import { walkable, type World } from '../proto/world';

export const TRAINING = {
  stillDummy: { dx: 3, dy: 0 },
  patrolDummy: { ax: 0, ay: 3.5, bx: 3.5, by: 3.5 },
  /** Just outside the turret's reach from the spawn, so standing still is safe. */
  turret: { dx: -7, dy: 1 },
  /** How far to look for an open tile around a wanted spot. */
  searchRadius: 6,
} as const;

/** Blocked wherever the terrain is not walkable at the tile centre (water, trunks, boulders, ruins). */
export function mapFromTerrain(w: World): ArenaMap {
  const blocked = new Uint8Array(w.size * w.size);
  for (let y = 0; y < w.size; y++)
    for (let x = 0; x < w.size; x++) blocked[y * w.size + x] = walkable(w, x + 0.5, y + 0.5) ? 0 : 1;
  const spawn = { x: Math.floor(w.spawn.x) + 0.5, y: Math.floor(w.spawn.y) + 0.5 };
  return { width: w.size, height: w.size, blocked, obstacles: [], spawns: [spawn] };
}

/** Centre of the open tile closest to (x, y), searched in growing rings; (x, y) itself if none. */
export function nearestOpen(map: ArenaMap, x: number, y: number): { x: number; y: number } {
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  for (let r = 0; r <= TRAINING.searchRadius; r++) {
    let best: { x: number; y: number; d: number } | null = null;
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r || isBlocked(map, tx + dx, ty + dy)) continue;
        const d = dx * dx + dy * dy;
        if (!best || d < best.d) best = { x: tx + dx + 0.5, y: ty + dy + 0.5, d };
      }
    if (best) return { x: best.x, y: best.y };
  }
  return { x, y };
}

export function createWildTraining(map: ArenaMap, ultRate: number, playerId = 'p1'): CombatWorld {
  const s = map.spawns[0]!;
  const still = nearestOpen(map, s.x + TRAINING.stillDummy.dx, s.y + TRAINING.stillDummy.dy);
  const pa = nearestOpen(map, s.x + TRAINING.patrolDummy.ax, s.y + TRAINING.patrolDummy.ay);
  const pb = nearestOpen(map, s.x + TRAINING.patrolDummy.bx, s.y + TRAINING.patrolDummy.by);
  const turret = nearestOpen(map, s.x + TRAINING.turret.dx, s.y + TRAINING.turret.dy);
  return createWorld([
    { id: playerId, kind: 'player', x: s.x, y: s.y, ultRate },
    { id: 'dummy-still', kind: 'dummy', x: still.x, y: still.y },
    {
      id: 'dummy-patrol',
      kind: 'dummy',
      x: pa.x,
      y: pa.y,
      patrol: { ax: pa.x, ay: pa.y, bx: pb.x, by: pb.y, speed: DUMMY_PATROL_SPEED },
    },
    { id: 'turret', kind: 'turret', x: turret.x, y: turret.y },
  ]);
}
