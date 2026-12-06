// WASD → MoveKeys. Keys are released when the window loses focus, so the player doesn't keep walking.

import Phaser from 'phaser';
import { NO_KEYS, type MoveKeys } from '@arena/shared';

export class KeyboardInput {
  private readonly keys: Record<'W' | 'A' | 'S' | 'D', Phaser.Input.Keyboard.Key>;

  constructor(scene: Phaser.Scene) {
    const kb = scene.input.keyboard;
    if (!kb) throw new Error('Keyboard input is not available');
    this.keys = kb.addKeys('W,A,S,D') as Record<'W' | 'A' | 'S' | 'D', Phaser.Input.Keyboard.Key>;
    scene.game.events.on(Phaser.Core.Events.BLUR, () => kb.resetKeys());
  }

  read(): MoveKeys {
    if (!this.keys) return NO_KEYS;
    return {
      up: this.keys.W.isDown,
      down: this.keys.S.isDown,
      left: this.keys.A.isDown,
      right: this.keys.D.isDown,
    };
  }
}
