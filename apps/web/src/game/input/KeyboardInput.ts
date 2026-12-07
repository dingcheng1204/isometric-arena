// WASD movement, Q / E / R skills and Space (dash) as held states. Keys are released when the window loses
// focus, so the player doesn't keep walking or dashing.

import Phaser from 'phaser';
import type { MoveKeys } from '@arena/shared';

type KeyName = 'W' | 'A' | 'S' | 'D' | 'Q' | 'E' | 'R' | 'SPACE';

export interface KeyState extends MoveKeys {
  skill: boolean;
  dash: boolean;
  /** E. */
  ability: boolean;
  /** R (ultimate). */
  ult: boolean;
}

export class KeyboardInput {
  private readonly keys: Record<KeyName, Phaser.Input.Keyboard.Key>;

  constructor(scene: Phaser.Scene) {
    const kb = scene.input.keyboard;
    if (!kb) throw new Error('Keyboard input is not available');
    // addKeys with enableCapture (default) stops Space from scrolling the page.
    this.keys = kb.addKeys('W,A,S,D,Q,E,R,SPACE') as Record<KeyName, Phaser.Input.Keyboard.Key>;
    scene.game.events.on(Phaser.Core.Events.BLUR, () => kb.resetKeys());
  }

  read(): KeyState {
    return {
      up: this.keys.W.isDown,
      down: this.keys.S.isDown,
      left: this.keys.A.isDown,
      right: this.keys.D.isDown,
      skill: this.keys.Q.isDown,
      dash: this.keys.SPACE.isDown,
      ability: this.keys.E.isDown,
      ult: this.keys.R.isDown,
    };
  }
}
