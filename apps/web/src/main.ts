import Phaser from 'phaser';
import { COLORS } from './game/config/gameConfig';
import type { Recording } from '@arena/shared';
import { ArenaScene, type ArenaSnapshot } from './game/scenes/ArenaScene';
import './ui/styles.css';

declare global {
  interface Window {
    /** Read-only hook for automated browser tests (Playwright) and debugging. */
    __arena?: {
      snapshot(): ArenaSnapshot | null;
      /** Client (CSS) position of a world point, for aiming in tests. */
      worldToClient(x: number, y: number): { x: number; y: number } | null;
      /** Last 15–30 s of input + start world (JSON-safe); replay with replayRecording in @arena/shared. */
      recording(note?: string): Recording | null;
      game: Phaser.Game;
    };
  }
}

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  backgroundColor: COLORS.background,
  scale: {
    mode: Phaser.Scale.RESIZE,
    width: '100%',
    height: '100%',
  },
  render: {
    pixelArt: true,
    roundPixels: true,
  },
  input: {
    mouse: { preventDefaultWheel: true },
  },
  disableContextMenu: true,
  scene: [ArenaScene],
});

const activeScene = (): ArenaScene | null => {
  const scene = game.scene.getScene('arena') as ArenaScene | null;
  return scene && scene.sys.isActive() ? scene : null;
};

window.__arena = {
  game,
  snapshot: () => activeScene()?.snapshot() ?? null,
  worldToClient: (x, y) => activeScene()?.worldToClient(x, y) ?? null,
  recording: (note) => activeScene()?.recording(note) ?? null,
};
