import { describe, expect, it } from 'vitest';
import { COMPOSITE_FS, FULLSCREEN_VS, WORLD_FS } from './shaders';

// Phones' GPU drivers are stricter than desktop ones. Each rule here is a construct one of them rejected.
describe('shader sources stay phone-safe', () => {
  const sources = { FULLSCREEN_VS, WORLD_FS, COMPOSITE_FS };

  it('use no array constructors (a phone failed: "no default precision defined for variable vec2[4]")', () => {
    for (const [name, src] of Object.entries(sources)) {
      expect(src.match(/\b(?:vec[234]|float|int|ivec[234]|mat[234])\s*\[\s*\d*\s*\]\s*\(/g), name).toBeNull();
    }
  });

  it('fragment shaders declare float and int precision right after #version', () => {
    for (const src of [WORLD_FS, COMPOSITE_FS]) {
      expect(src).toMatch(/^#version 300 es\s+precision highp float;\s+precision highp int;/);
    }
  });
});
