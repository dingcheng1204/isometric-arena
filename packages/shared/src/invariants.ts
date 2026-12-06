// Things that must always be true of a combat world. Used by tests, replays of recorded sessions and
// (later) the server as a cheap sanity check. Returns human-readable problems; empty = healthy.

import { isBlocked, type ArenaMap } from './map';
import type { CombatWorld } from './world';

const finite = (n: number) => Number.isFinite(n);

export function checkWorldInvariants(world: CombatWorld, map: ArenaMap): string[] {
  const problems: string[] = [];
  const ids = new Set<string>();
  if (!finite(world.time) || world.time < 0) problems.push(`world.time is ${world.time}`);

  for (const f of world.fighters) {
    const at = `fighter ${f.id} @ t=${world.time.toFixed(3)}`;
    if (ids.has(f.id)) problems.push(`${at}: duplicate id`);
    ids.add(f.id);
    for (const [k, v] of Object.entries({ x: f.x, y: f.y, vx: f.vx, vy: f.vy, hp: f.hp, facing: f.facing })) {
      if (!finite(v)) problems.push(`${at}: ${k} is ${v}`);
    }
    if (f.hp < 0 || f.hp > f.maxHp) problems.push(`${at}: hp ${f.hp} outside [0, ${f.maxHp}]`);
    if (f.alive && f.hp <= 0) problems.push(`${at}: alive with hp ${f.hp}`);
    if (!f.alive && f.hp !== 0) problems.push(`${at}: dead with hp ${f.hp}`);
    // stepWorld respawns anyone whose time has come, so after a step a dead fighter's respawn is still ahead.
    if (!f.alive && f.respawnAt <= world.time) problems.push(`${at}: overdue respawn ${f.respawnAt}`);
    if (
      f.x < f.radius - 1e-6 ||
      f.y < f.radius - 1e-6 ||
      f.x > map.width - f.radius + 1e-6 ||
      f.y > map.height - f.radius + 1e-6
    ) {
      problems.push(`${at}: outside the map (${f.x}, ${f.y})`);
    }
    if (isBlocked(map, Math.floor(f.x), Math.floor(f.y)))
      problems.push(`${at}: centre inside a blocked tile`);
  }

  const prIds = new Set<string>();
  for (const pr of world.projectiles) {
    const at = `projectile ${pr.id}`;
    if (prIds.has(pr.id)) problems.push(`${at}: duplicate id`);
    prIds.add(pr.id);
    if (![pr.x, pr.y, pr.vx, pr.vy].every(finite)) problems.push(`${at}: non-finite position/velocity`);
    if (pr.expiresAt < world.time - 1e-9) problems.push(`${at}: still flying after expiresAt`);
    if (isBlocked(map, Math.floor(pr.x), Math.floor(pr.y))) problems.push(`${at}: inside a wall`);
    if (!ids.has(pr.ownerId)) problems.push(`${at}: unknown owner ${pr.ownerId}`);
  }
  return problems;
}
