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

  it('has sea, land, forest and rocks', () => {
    const count = (arr: Uint8Array, v: number) => arr.filter((x) => x === v).length;
    const n = w.size * w.size;
    expect(count(w.material, MAT.water)).toBeGreaterThan(n * 0.05);
    expect(count(w.material, MAT.grass) + count(w.material, MAT.dryGrass)).toBeGreaterThan(n * 0.3);
    expect(count(w.prop, PROP.tree)).toBeGreaterThan(50);
    expect(count(w.prop, PROP.rock)).toBeGreaterThan(5);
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
    expect(Math.floor(t.tiles[i * 4 + 1]! / 64)).toBe(PROP.tree);
    // Regression: empty tiles used to wrap around to "rock" (a negative size byte).
    for (let k = 0; k < w.size * w.size; k++)
      expect(Math.floor(t.tiles[k * 4 + 1]! / 64), `tile ${k}`).toBe(w.prop[k]);
  });
});
