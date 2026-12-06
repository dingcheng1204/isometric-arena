// Client-only tuning: rendering, camera and debug. Gameplay numbers live in @arena/shared/constants.

export const CAMERA = {
  /** Follow smoothing, 0..1 (1 = locked to the player). */
  followLerp: 0.15,
  minZoom: 0.5,
  maxZoom: 3,
  defaultZoom: 1.25,
  /** Zoom change per mouse-wheel notch, multiplicative. */
  wheelZoomStep: 1.1,
  /** Extra space around the map diamond the camera may show, in iso pixels. */
  boundsPadding: 240,
} as const;

export const DEBUG = {
  /** How often the DOM debug panel refreshes, ms. */
  refreshMs: 100,
  /** Draw a coordinate label every N tiles. */
  labelEvery: 5,
  /** Length of the aim line on the ground, in tiles. */
  aimLineLength: 2.5,
} as const;

/** Placeholder pixel-art palette. Swap for real art in Phase 6. */
export const COLORS = {
  background: 0x14161f,
  grassA: 0x4f7a3a,
  grassB: 0x5a8742,
  grassEdgeA: 0x3d5e2e,
  grassEdgeB: 0x456a33,
  tileHighlight: 0x7fae5a,
  gridLine: 0x22331a,
  hoverTile: 0xffe08a,
  aimLine: 0xffe08a,
  collision: 0xff4d6d,
  shadow: 0x000000,
  pillar: { top: 0xd8d2c4, left: 0xa9a294, right: 0x7f796d },
  wall: { top: 0x9b8b7a, left: 0x76685a, right: 0x584d42 },
  rock: { top: 0x8e9299, left: 0x6c7077, right: 0x50545a },
  trunk: { top: 0x8a5a35, left: 0x6b4428, right: 0x51331e },
  canopy: [0x2e5e2a, 0x3b7534, 0x4c8c42],
  player: {
    cape: 0x3a5fcd,
    body: 0xc7ccd6,
    bodyShade: 0x8f96a3,
    head: 0xf1c9a5,
    hair: 0x5a3a22,
    outline: 0x101218,
  },
} as const;
