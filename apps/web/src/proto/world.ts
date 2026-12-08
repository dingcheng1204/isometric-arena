// P0 prototype world: a small seeded patch of land. Pure (no DOM, no GL, no Math.random), so the same seed
// always makes the same world — this is the seed of the future `world` layer. 1 unit = 1 tile.

export const WORLD = {
  size: 160,
  /** Height range in units (a tile is 1 unit wide). */
  heightScale: 7,
  /** Normalised height of the sea surface. */
  seaLevel: 0.3,
  /** Tiles around the spawn kept clear and gently flat. */
  spawnClear: 5,
} as const;

/** Ground materials (ids shared with the shader; props use 16+, the hero 24+). */
export const MAT = {
  grass: 1,
  dryGrass: 2,
  rock: 3,
  sand: 4,
  water: 5,
  snow: 6,
  path: 7,
  forest: 8,
  meadow: 9,
} as const;
/** Things standing on a tile (ids shared with the shader). */
export const PROP = { none: 0, tree: 1, rock: 2, pine: 3, bush: 4, flowers: 5, ruin: 6 } as const;
/** Props you can't walk through, with their blocking radius (before size scaling). */
const SOLID: Partial<Record<number, number>> = {
  [PROP.tree]: 0.28,
  [PROP.rock]: 0.4,
  [PROP.pine]: 0.25,
  [PROP.ruin]: 0.32,
};
/** Ruins: one site per this many tiles each way (or none), a ring of standing stones. */
const RUINS = { cell: 26, chance: 0.6, ringRadius: 3 } as const;

export interface World {
  seed: number;
  size: number;
  /** Normalised height 0..1 per tile, row-major. */
  height: Float32Array;
  material: Uint8Array;
  prop: Uint8Array;
  /** Prop offset inside its tile (−0.3..0.3) and size (0.7..1.3), for variety. */
  propOffX: Float32Array;
  propOffY: Float32Array;
  propSize: Float32Array;
  spawn: { x: number; y: number };
}

/** 32-bit integer hash of (x, y, seed) → [0, 1). */
export function hash2(x: number, y: number, seed: number): number {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(seed | 0, 0x9e3779b9);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

/** Value noise at (x, y) with lattice spacing 1. */
function valueNoise(x: number, y: number, seed: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = smooth(x - x0);
  const fy = smooth(y - y0);
  const a = hash2(x0, y0, seed);
  const b = hash2(x0 + 1, y0, seed);
  const c = hash2(x0, y0 + 1, seed);
  const d = hash2(x0 + 1, y0 + 1, seed);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

/** Fractal noise: `octaves` layers, each twice as fine and half as strong. Result ≈ 0..1. */
export function fbm(x: number, y: number, seed: number, octaves = 5): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * valueNoise(x * freq, y * freq, seed + i * 101);
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

export function generateWorld(seed: number, size: number = WORLD.size): World {
  const n = size * size;
  const height = new Float32Array(n);
  const material = new Uint8Array(n);
  const prop = new Uint8Array(n);
  const propOffX = new Float32Array(n);
  const propOffY = new Float32Array(n);
  const propSize = new Float32Array(n);
  const spawn = { x: size / 2 + 0.5, y: size / 2 + 0.5 };

  for (let ty = 0; ty < size; ty++) {
    for (let tx = 0; tx < size; tx++) {
      const i = ty * size + tx;
      const ds = Math.hypot(tx + 0.5 - spawn.x, ty + 0.5 - spawn.y);

      // Rolling hills, plus ridged mountains where a slow mask allows them.
      let h = fbm(tx / 32, ty / 32, seed) * 0.7 + fbm(tx / 8, ty / 8, seed + 7) * 0.1;
      const ridge = 1 - Math.abs(fbm(tx / 22, ty / 22, seed + 31) * 2 - 1);
      const mountains = smooth(Math.max(0, Math.min(1, (fbm(tx / 70, ty / 70, seed + 77, 3) - 0.48) / 0.18)));
      h += ridge * ridge * 0.55 * mountains;
      // The edge of the patch sinks into the sea (the real world, P2, has no edge).
      const edge = Math.min(tx, ty, size - 1 - tx, size - 1 - ty) / (size * 0.16);
      h *= Math.min(1, 0.3 + edge);
      // The spawn sits on a gentle rise above the sea.
      const keep = Math.max(0, 1 - ds / (WORLD.spawnClear * 2.5));
      h = h * (1 - keep) + 0.46 * keep;

      // Rivers: thin bands along a noise contour, carved down below the sea surface (not through peaks).
      const rv = Math.abs(fbm(tx / 46, ty / 46, seed + 300, 4) - 0.5);
      const river = rv < 0.016 && h < 0.66 && ds > 4;
      const bank = rv < 0.03 && h < 0.66 && ds > 4;
      if (river) h = Math.min(h, WORLD.seaLevel - 0.02);
      // Paths: another contour, drawn on dry land only.
      const pv = Math.abs(fbm(tx / 38, ty / 38, seed + 400, 3) - 0.5);
      const path = pv < 0.011;
      height[i] = Math.max(0, Math.min(1, h));

      const wet = fbm(tx / 22, ty / 22, seed + 500, 4);
      const bloom = fbm(tx / 12, ty / 12, seed + 600, 3);
      const hh = height[i]!;
      let m: number;
      if (hh < WORLD.seaLevel) m = MAT.water;
      else if (hh < WORLD.seaLevel + 0.025 || bank) m = MAT.sand;
      else if (hh > 0.82) m = MAT.snow;
      else if (hh > 0.68) m = MAT.rock;
      else if (path) m = MAT.path;
      else if (wet > 0.6) m = MAT.forest;
      else if (wet < 0.43) m = MAT.dryGrass;
      else m = bloom > 0.62 ? MAT.meadow : MAT.grass;
      material[i] = m;

      // Props by biome.
      const r = hash2(tx, ty, seed + 900);
      let kind: number = PROP.none;
      if (m === MAT.forest)
        kind = r < 0.5 ? (hh > 0.56 ? PROP.pine : PROP.tree) : r < 0.58 ? PROP.bush : PROP.none;
      else if (m === MAT.grass)
        kind = r < 0.05 ? PROP.tree : r < 0.1 ? PROP.bush : r < 0.14 ? PROP.flowers : PROP.none;
      else if (m === MAT.meadow) kind = r < 0.32 ? PROP.flowers : r < 0.35 ? PROP.bush : PROP.none;
      else if (m === MAT.dryGrass)
        kind = r < 0.07 ? PROP.bush : r < 0.09 ? PROP.tree : r < 0.105 ? PROP.rock : PROP.none;
      else if (m === MAT.rock) kind = r < 0.1 ? PROP.rock : r < 0.17 && hh < 0.78 ? PROP.pine : PROP.none;
      else if (m === MAT.snow) kind = r < 0.03 ? PROP.rock : PROP.none;

      // Ruins: a ring of standing stones around a few site centres.
      const cx = Math.floor(tx / RUINS.cell);
      const cy = Math.floor(ty / RUINS.cell);
      if (hash2(cx, cy, seed + 700) < RUINS.chance) {
        const sx = (cx + 0.3 + hash2(cx, cy, seed + 701) * 0.4) * RUINS.cell;
        const sy = (cy + 0.3 + hash2(cx, cy, seed + 702) * 0.4) * RUINS.cell;
        const d = Math.hypot(tx + 0.5 - sx, ty + 0.5 - sy);
        const onRing = Math.abs(d - RUINS.ringRadius) < 0.5;
        if (onRing && m !== MAT.water && m !== MAT.snow && hash2(tx, ty, seed + 703) < 0.7) kind = PROP.ruin;
        else if (d < RUINS.ringRadius - 0.5 && kind !== PROP.none && kind !== PROP.flowers) kind = PROP.none;
      }

      // Keep the spawn clear (flowers are fine), and paths, water and sand free of props.
      if (m === MAT.water || m === MAT.sand || m === MAT.path) kind = PROP.none;
      if (ds <= WORLD.spawnClear && kind !== PROP.flowers) kind = PROP.none;
      prop[i] = kind;
      if (kind !== PROP.none) {
        propOffX[i] = (hash2(tx, ty, seed + 901) - 0.5) * 0.6;
        propOffY[i] = (hash2(tx, ty, seed + 902) - 0.5) * 0.6;
        propSize[i] = 0.7 + hash2(tx, ty, seed + 903) * 0.6;
      }
    }
  }
  return { seed, size, height, material, prop, propOffX, propOffY, propSize, spawn };
}

function index(w: World, x: number, y: number): number {
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  if (tx < 0 || ty < 0 || tx >= w.size || ty >= w.size) return -1;
  return ty * w.size + tx;
}

/** Ground height in units at a world point (bilinear, matching the GPU's filtered height texture). */
export function heightAt(w: World, x: number, y: number): number {
  const fx = Math.max(0, Math.min(w.size - 1.001, x - 0.5));
  const fy = Math.max(0, Math.min(w.size - 1.001, y - 0.5));
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const ax = fx - x0;
  const ay = fy - y0;
  const s = w.size;
  const h00 = w.height[y0 * s + x0]!;
  const h10 = w.height[y0 * s + x0 + 1]!;
  const h01 = w.height[(y0 + 1) * s + x0]!;
  const h11 = w.height[(y0 + 1) * s + x0 + 1]!;
  const h = h00 * (1 - ax) * (1 - ay) + h10 * ax * (1 - ay) + h01 * (1 - ax) * ay + h11 * ax * ay;
  return Math.max(h, WORLD.seaLevel) * WORLD.heightScale;
}

/** Can a walker stand here? Not in the sea, not inside a tree or rock, not off the patch. */
export function walkable(w: World, x: number, y: number): boolean {
  const i = index(w, x, y);
  if (i < 0) return false;
  if (w.material[i] === MAT.water) return false;
  const solid = SOLID[w.prop[i]!];
  if (solid !== undefined) {
    const cx = Math.floor(x) + 0.5 + w.propOffX[i]!;
    const cy = Math.floor(y) + 0.5 + w.propOffY[i]!;
    if (Math.hypot(x - cx, y - cy) < solid * w.propSize[i]! + 0.25) return false;
  }
  return true;
}

/** Texture bytes for the GPU: heights (R8, filtered) and per-tile data (RGBA8: material, prop, offsets). */
export function worldTextures(w: World): { height: Uint8Array; tiles: Uint8Array } {
  const n = w.size * w.size;
  const height = new Uint8Array(n);
  const tiles = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    height[i] = Math.round(w.height[i]! * 255);
    tiles[i * 4] = w.material[i]!;
    // prop kind in the high four bits, size in the low four; empty tiles stay 0
    tiles[i * 4 + 1] =
      w.prop[i] === PROP.none ? 0 : w.prop[i]! * 16 + Math.round(((w.propSize[i]! - 0.7) / 0.6) * 15);
    tiles[i * 4 + 2] = Math.round((w.propOffX[i]! / 0.6 + 0.5) * 255);
    tiles[i * 4 + 3] = Math.round((w.propOffY[i]! / 0.6 + 0.5) * 255);
  }
  return { height, tiles };
}
