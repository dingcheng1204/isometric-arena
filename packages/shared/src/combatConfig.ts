// Combat tuning. Prototype values from the blueprint (HP 100, basic 8–15, skills 15–30, respawn 3 s); to be
// balanced by playtesting. All distances in tiles, times in seconds.

export const FIGHTER = {
  maxHp: 100,
  /** Ground collision / hit circle. Same as PLAYER_RADIUS so movement and hits agree. */
  radius: 0.3,
} as const;

export const RESPAWN_SECONDS = 3;
/** Invulnerable for this long after (re)spawning, so nobody is killed on the spawn point. */
export const SPAWN_PROTECTION_SECONDS = 0.5;

/** Left mouse: magic missile. */
export const BASIC_ATTACK = {
  damage: 10,
  /** Minimum time between shots while the button is held. */
  interval: 0.3,
  projectileSpeed: 18,
  projectileRadius: 0.15,
  /** Flight time before it fizzles (range ≈ speed × lifetime ≈ 9.9 tiles). */
  projectileLifetime: 0.55,
} as const;

/** Q: a wide slash in the aim direction after a short, telegraphed wind-up. */
export const SLASH_SKILL = {
  damage: 25,
  windup: 0.2,
  cooldown: 2.5,
  /** Reach from the caster's centre (target radius is added). */
  range: 1.6,
  /** Total arc width, radians (120°). */
  arc: (Math.PI * 2) / 3,
  /** Movement speed multiplier while winding up. */
  windupMoveFactor: 0.4,
} as const;

/** Space: quick dash in the movement direction (or the aim direction when standing still). */
export const DASH = {
  speed: 24,
  duration: 0.18,
  cooldown: 1.2,
  /** Invulnerable for this long from the start of the dash: projectiles pass through. */
  iframes: 0.18,
} as const;

/** Right click while holding WASD: an instant short hop in that direction (stops at walls). */
export const EVADE = {
  /** How far the hop reaches, tiles. */
  distance: 3,
  cooldown: 2,
  /** Invulnerable this long after the hop, seconds. */
  iframes: 0.1,
  id: 'evade',
} as const;

/**
 * Hits shove players: the target's velocity is set away from the hit (tiles/s) and their movement keys do
 * nothing for `seconds` while it bleeds off at `friction` (tiles/s²). Dummies and turrets aren't moved.
 */
export const KNOCKBACK = {
  projectile: 3.5,
  slash: 9,
  seconds: 0.15,
  friction: 25,
  /** Speed cap while staggered: at least the strongest shove of any skill (see classConfig). */
  maxShove: 12,
} as const;

/** Training turret: shoots slow, dodgeable missiles at the nearest player in range. */
export const TURRET = {
  range: 6.5,
  interval: 2.5,
  damage: 15,
  projectileSpeed: 6,
  projectileRadius: 0.2,
  projectileLifetime: 1.4,
} as const;

/** Patrolling dummy speed. */
export const DUMMY_PATROL_SPEED = 2;

/** Projectiles move in sub-steps no longer than this, so they can't skip through thin walls or targets. */
export const PROJECTILE_SUBSTEP = 0.1;
