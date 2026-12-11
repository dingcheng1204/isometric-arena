// Which projectiles are drawn as an arrow in flight instead of a round dot, and how.
import type { Projectile } from '@arena/shared';

export const FLYING_ARROW = {
  /** Skills whose shot is drawn as an arrow (the piercing shot). */
  skills: ['ranger.pierce'] as readonly string[],
  /** Render scale: the arrow is 14 of these long (about 1.5 tiles). */
  scale: 0.11,
  /** Speed streak behind the arrow, tiles. */
  streak: 1.6,
};

export interface BoltLook {
  dx: number;
  dy: number;
  r: number;
  streak: number;
}

/** The arrow look for a projectile, or null when it stays a dot. Heading is its velocity direction. */
export function boltLook(p: Pick<Projectile, 'skill' | 'vx' | 'vy'>, tuning = FLYING_ARROW): BoltLook | null {
  if (!p.skill || !tuning.skills.includes(p.skill)) return null;
  const sp = Math.hypot(p.vx, p.vy);
  if (sp < 1e-6) return null;
  return { dx: p.vx / sp, dy: p.vy / sp, r: tuning.scale, streak: tuning.streak };
}
