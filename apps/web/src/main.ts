import Phaser from 'phaser';
import { COLORS } from './game/config/gameConfig';
import { ArenaScene, type ArenaSnapshot } from './game/scenes/ArenaScene';
import './ui/styles.css';

declare global {
  interface Window {
    /** Read-only hook for automated browser tests (Playwright) and debugging. */
    __arena?: { snapshot(): ArenaSnapshot | null; game: Phaser.Game };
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

window.__arena = {
  game,
  snapshot() {
    const scene = game.scene.getScene('arena') as ArenaScene | null;
    return scene && scene.sys.isActive() ? scene.snapshot() : null;
  },
};
