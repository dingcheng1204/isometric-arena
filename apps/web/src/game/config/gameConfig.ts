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
  dummy: { post: 0x7a5232, straw: 0xd9b860, strawShade: 0xb08f3e, target: 0xc8403a, rope: 0x5c3b22 },
  turret: { top: 0x8a8f9c, left: 0x6b707c, right: 0x4f535d, crystal: 0xb06bff, crystalLight: 0xe0c2ff },
  hpBack: 0x1b1d24,
  hpHigh: 0x5fd35f,
  hpMid: 0xf0c040,
  hpLow: 0xe5484d,
  missile: { core: 0xe6fbff, glow: 0x52c8ff },
  enemyMissile: { core: 0xf6e6ff, glow: 0xb06bff },
  telegraph: 0xff6b3d,
  slash: 0xfff1c9,
  damageText: '#ffffff',
  damageTextOnPlayer: '#ff6b6b',
} as const;

/** Visual timings and sizes for combat feedback (seconds / iso pixels). */
export const COMBAT_FX = {
  hitFlashSeconds: 0.12,
  /** How high above the ground projectiles fly, px. */
  projectileHeight: 18,
  damageTextRise: 26,
  damageTextSeconds: 0.7,
  slashFlashSeconds: 0.16,
  impactSeconds: 0.18,
  hpBarWidth: 30,
  hpBarHeight: 4,
} as const;

/** Rolling input recording kept by the client for bug reports: 2 segments of this length. */
export const RECORDING_SEGMENT_SECONDS = 15;

/** Online play. */
export const NET_UI = {
  /** After this long without a connection, say the (free, idle-sleeping) server may be waking up. */
  wakeHintSeconds: 4,
} as const;

/** Kill feed (top left): how many lines and how long each stays. */
export const KILL_FEED = {
  maxLines: 5,
  seconds: 6,
} as const;

/** Players who disconnected and may come back (away) are drawn see-through. */
export const AWAY_ALPHA = 0.35;

/** Match HUD: the clock turns red for the last seconds. */
export const MATCH_UI = {
  urgentSeconds: 30,
} as const;

/** Touch controls (phones / tablets). Distances in CSS pixels unless noted. */
export const TOUCH = {
  /** Radius of the move and aim sticks: dragging this far is full strength. */
  stickRadius: 56,
  /** Below this stick strength (0..1) the move stick does nothing. */
  moveDeadZone: 0.25,
  /** Above this strength the aim stick aims and fires. */
  aimDeadZone: 0.3,
  /** Aim assist: snap to an enemy within this angle of the aim (radians) and range (tiles). */
  aimAssistAngle: 0.21,
  aimAssistRange: 9.6,
  /** Camera shows at least this much iso height (pixels) on short screens; desktop keeps defaultZoom. */
  visibleIsoHeight: 480,
} as const;

/**
 * Game feel (Phase 6a): hit-stop, screen shake, sparks, trails, afterimages and sound. Client-only — none
 * of it touches the simulation, so the server and prediction never see it.
 */
export const FEEL = {
  /** Visual freeze of every fighter and projectile when a hit lands, ms. The simulation keeps running. */
  hitStopMs: { dealt: 45, taken: 65, slash: 70, kill: 110 },
  /** Camera shake: amplitude in iso px (before zoom), duration ms. */
  shake: {
    taken: { amp: 5, ms: 150 },
    slashLanded: { amp: 3.5, ms: 110 },
    kill: { amp: 8, ms: 240 },
    died: { amp: 10, ms: 320 },
  },
  /** Shake wobble frequency, Hz. */
  shakeHz: 34,
  sparks: { count: 7, speed: 110, seconds: 0.26, length: 6 },
  deathBurst: { count: 14, speed: 150, seconds: 0.45, ringRadius: 42 },
  /** Projectile trail: screen positions kept and line width at the head, px. */
  trail: { points: 7, width: 5 },
  afterimage: { everySeconds: 0.025, fadeSeconds: 0.24, alpha: 0.45, color: 0x7fd8ff },
  /** Pop scale of a fighter for the white flash. */
  hitPopScale: 1.12,
  /** Slash sweep: bright edge lines drawn over the flash. */
  slashEdgeWidth: 3,
  /** Sounds from other fighters beyond this many tiles are skipped. */
  hearingRange: 12,
  /** The same sound restarts at most this often, ms (a barrage of hits plays as one). */
  soundMinGapMs: 40,
  masterVolume: 0.35,
} as const;
