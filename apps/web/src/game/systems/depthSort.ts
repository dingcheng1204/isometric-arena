// Applies the shared depth rule to Phaser objects: draw order follows the ground anchor's projected Y.

import type Phaser from 'phaser';
import { depthKey } from '@arena/shared';

type Depthable = Phaser.GameObjects.Components.Depth;

/** Sets an object's depth from its ground anchor in world coordinates. Call whenever the object moves. */
export function applyDepth(obj: Depthable, anchorWorldX: number, anchorWorldY: number): void {
  obj.setDepth(depthKey(anchorWorldX, anchorWorldY));
}
