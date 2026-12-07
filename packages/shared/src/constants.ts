// Game-wide constants. One world unit = one tile edge.
// World coordinates are Cartesian: +x runs toward the screen's lower right, +y toward its lower left.

/** Projected tile size in screen pixels (2:1 diamond). */
export const TILE_WIDTH = 64;
export const TILE_HEIGHT = 32;

/** Arena size in tiles (blueprint: 30 × 30 for the first test map). */
export const MAP_TILES_X = 30;
export const MAP_TILES_Y = 30;

/** Fixed simulation rate. The client steps the same logic at this rate; the server will too (Phase 3). */
export const SIM_HZ = 60;
export const SIM_DT = 1 / SIM_HZ;

export interface MovementConfig {
  /** Top speed in world units (tiles) per second. */
  maxSpeed: number;
  /** How fast velocity approaches the target while a key is held, tiles/s². */
  acceleration: number;
  /** How fast velocity drops to zero when no key is held, tiles/s². */
  deceleration: number;
}

export const PLAYER_MOVEMENT: MovementConfig = {
  maxSpeed: 4.5,
  acceleration: 40,
  deceleration: 30,
};

/** Ground collision circle of a player, in tiles. Independent of the sprite's size. */
export const PLAYER_RADIUS = 0.3;

export const MAX_PLAYERS = 8;

/** Match flow (Phase 5): seconds per phase, and players needed before a countdown starts. */
export const MATCH = {
  minPlayers: 2,
  countdownSeconds: 5,
  matchSeconds: 300,
  resultsSeconds: 12,
  /** Private rooms may pick their own match length within these bounds. */
  minCustomSeconds: 30,
  maxCustomSeconds: 600,
} as const;
