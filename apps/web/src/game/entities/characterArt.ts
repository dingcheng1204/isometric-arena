// Character sprite sheets (tools/art/sprites.py → public/assets/chars/): loading, animations and how a
// fighter's state picks a frame. Each class has a sprite sheet and a matching glow sheet (drawn additively).
//
// Sheet layout: 40×52 frames, 14 per row; row 0 = front view (facing the camera), row 1 = back view.
// Columns: idle 0–1, walk 2–5, attack 6–11, hurt 12, down 13. Feet at (20, 48).

import type Phaser from 'phaser';
import { CLASS_IDS, type FighterClass } from '@arena/shared';

export const CHAR_FRAME = { width: 40, height: 52, feetX: 20, feetY: 48, perRow: 14 } as const;

export type CharView = 'front' | 'back';
export type CharState = 'idle' | 'walk' | 'attack' | 'hurt' | 'down';

const RANGES: Record<CharState, [number, number]> = {
  idle: [0, 1],
  walk: [2, 5],
  attack: [6, 11],
  hurt: [12, 12],
  down: [13, 13],
};
const FPS: Record<CharState, number> = { idle: 2, walk: 10, attack: 20, hurt: 1, down: 1 };

/** Sheet for a class; `classic` (the pre-classes kit) borrows the mage's look. */
export function sheetKey(classId: FighterClass): string {
  return classId === 'classic' ? 'char-mage' : `char-${classId}`;
}

export function glowKey(classId: FighterClass): string {
  return `${sheetKey(classId)}-glow`;
}

export function animKey(classId: FighterClass, view: CharView, state: CharState): string {
  return `${sheetKey(classId)}-${view}-${state}`;
}

/** Glow animations mirror the sprite ones frame for frame. */
export function glowAnimKey(classId: FighterClass, view: CharView, state: CharState): string {
  return `${animKey(classId, view, state)}-glow`;
}

export function preloadCharacterArt(scene: Phaser.Scene): void {
  const frame = { frameWidth: CHAR_FRAME.width, frameHeight: CHAR_FRAME.height };
  for (const c of CLASS_IDS) {
    scene.load.spritesheet(`char-${c}`, `assets/chars/${c}.png`, frame);
    scene.load.spritesheet(`char-${c}-glow`, `assets/chars/${c}_glow.png`, frame);
  }
}

export function createCharacterAnims(scene: Phaser.Scene): void {
  for (const c of CLASS_IDS) {
    for (const [row, view] of (['front', 'back'] as const).entries()) {
      for (const state of Object.keys(RANGES) as CharState[]) {
        const [a, b] = RANGES[state];
        const offset = row * CHAR_FRAME.perRow;
        for (const [key, sheet] of [
          [animKey(c, view, state), `char-${c}`],
          [glowAnimKey(c, view, state), `char-${c}-glow`],
        ] as const) {
          if (scene.anims.exists(key)) continue;
          scene.anims.create({
            key,
            frames: scene.anims.generateFrameNumbers(sheet, { start: a + offset, end: b + offset }),
            frameRate: FPS[state],
            repeat: state === 'idle' || state === 'walk' ? -1 : 0,
          });
        }
      }
    }
  }
}

/**
 * Which way a fighter faces on screen, from its world aim angle: away from the camera when aiming up the
 * screen, and mirrored when aiming left (the sheets are drawn facing right).
 */
export function facingFromAngle(worldAngle: number): { view: CharView; flipX: boolean } {
  const c = Math.cos(worldAngle);
  const s = Math.sin(worldAngle);
  const screenX = c - s;
  const screenY = (c + s) / 2;
  return { view: screenY < -1e-6 ? 'back' : 'front', flipX: screenX < 0 };
}
