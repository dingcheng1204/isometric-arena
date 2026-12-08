import { describe, expect, it } from 'vitest';
import { generateWorld, heightAt, MAT, PROP, walkable, WORLD, worldTextures } from './world';

describe('P0 world generator', () => {
  const w = generateWorld(1234);

  it('is the same world for the same seed, and a different one for another seed', () => {
    const again = generateWorld(1234);
    expect(Array.from(again.height)).toEqual(Array.from(w.height));
    expect(Array.from(again.prop)).toEqual(Array.from(w.prop));
    const other = generateWorld(99);
    expect(Array.from(other.height)).not.toEqual(Array.from(w.height));
  });

  it('is varied: sea, rivers, paths, every biome and every kind of prop', () => {
    const count = (arr: Uint8Array, v: number) => arr.filter((x) => x === v).length;
    const n = w.size * w.size;
    expect(count(w.material, MAT.water)).toBeGreaterThan(n * 0.05);
    for (const m of [MAT.grass, MAT.dryGrass, MAT.rock, MAT.sand, MAT.snow, MAT.path, MAT.forest, MAT.meadow])
      expect(count(w.material, m), `material ${m}`).toBeGreaterThan(n * 0.004);
    for (const p of [PROP.tree, PROP.pine, PROP.bush, PROP.flowers, PROP.rock, PROP.ruin])
      expect(count(w.prop, p), `prop ${p}`).toBeGreaterThan(5);
  });

  it('rivers run inland: water away from the coast', () => {
    const s = w.size;
    let inland = 0;
    for (let ty = 30; ty < s - 30; ty++)
      for (let tx = 30; tx < s - 30; tx++) if (w.material[ty * s + tx] === MAT.water) inland += 1;
    expect(inland).toBeGreaterThan(40);
  });

  it('paths and flowers can be walked on; bushes too', () => {
    const iPath = w.material.indexOf(MAT.path);
    expect(walkable(w, (iPath % w.size) + 0.5, Math.floor(iPath / w.size) + 0.5)).toBe(true);
    const iBush = w.prop.indexOf(PROP.bush);
    expect(walkable(w, (iBush % w.size) + 0.5, Math.floor(iBush / w.size) + 0.5)).toBe(true);
  });

  it('the spawn is dry, clear and walkable for several seeds', () => {
    for (const seed of [1, 2, 3, 1234, 777]) {
      const g = generateWorld(seed);
      expect(walkable(g, g.spawn.x, g.spawn.y), `seed ${seed}`).toBe(true);
      for (let dx = -2; dx <= 2; dx++)
        for (let dy = -2; dy <= 2; dy++)
          expect(walkable(g, g.spawn.x + dx, g.spawn.y + dy), `seed ${seed} +${dx},${dy}`).toBe(true);
    }
  });

  it('water, trees and the edge of the patch block walking', () => {
    const iWater = w.material.indexOf(MAT.water);
    expect(walkable(w, (iWater % w.size) + 0.5, Math.floor(iWater / w.size) + 0.5)).toBe(false);
    const iTree = w.prop.indexOf(PROP.tree);
    const tx = (iTree % w.size) + 0.5 + w.propOffX[iTree]!;
    const ty = Math.floor(iTree / w.size) + 0.5 + w.propOffY[iTree]!;
    expect(walkable(w, tx, ty)).toBe(false);
    expect(walkable(w, -1, 5)).toBe(false);
  });

  it('height never dips below the sea surface and stays in range', () => {
    for (let k = 0; k < 200; k++) {
      const h = heightAt(w, (k * 37) % w.size, (k * 53) % w.size);
      expect(h).toBeGreaterThanOrEqual(WORLD.seaLevel * WORLD.heightScale - 1e-9);
      expect(h).toBeLessThanOrEqual(WORLD.heightScale);
    }
  });

  it('packs textures the shader can decode', () => {
    const t = worldTextures(w);
    expect(t.height.length).toBe(w.size * w.size);
    expect(t.tiles.length).toBe(w.size * w.size * 4);
    const i = w.prop.indexOf(PROP.tree);
    expect(Math.floor(t.tiles[i * 4 + 1]! / 16)).toBe(PROP.tree);
    // Regression: empty tiles used to wrap around to "rock" (a negative size byte).
    for (let k = 0; k < w.size * w.size; k++)
      expect(Math.floor(t.tiles[k * 4 + 1]! / 16), `tile ${k}`).toBe(w.prop[k]);
  });
});
