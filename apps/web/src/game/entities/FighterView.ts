// Draws one fighter of the combat world (player, training dummy or turret). The view never decides
// anything: it reads the Fighter state each frame. Its container origin is the fighter's feet (ground
// anchor), and everything is drawn upward from there.

import Phaser from 'phaser';
import { worldToScreen, type Fighter } from '@arena/shared';
import { COLORS, COMBAT_FX, FEEL, AWAY_ALPHA } from '../config/gameConfig';
import { circleEllipseSize, drawIsoBox, fillPolygon } from '../isometric/isoShapes';
import { applyDepth } from '../systems/depthSort';

/** How far above the feet the HP bar sits, per kind (px). */
const HP_BAR_Y: Record<Fighter['kind'], number> = { player: -50, dummy: -48, turret: -58 };

export class FighterView {
  readonly container: Phaser.GameObjects.Container;
  /** Interpolated world position currently on screen. */
  readonly renderPos = { x: 0, y: 0 };
  private readonly body: Phaser.GameObjects.Graphics;
  private readonly hpBar: Phaser.GameObjects.Graphics;
  private readonly collisionOutline: Phaser.GameObjects.Ellipse;
  private readonly respawnText: Phaser.GameObjects.Text;
  private readonly nameText: Phaser.GameObjects.Text;
  private facingLeft = false;
  private lastHp = -1;

  constructor(
    scene: Phaser.Scene,
    readonly fighterId: string,
    readonly kind: Fighter['kind'],
  ) {
    const shadow = scene.add.ellipse(
      0,
      0,
      kind === 'turret' ? 40 : 30,
      kind === 'turret' ? 18 : 14,
      COLORS.shadow,
      0.35,
    );
    const size = circleEllipseSize(0.3);
    this.collisionOutline = scene.add
      .ellipse(0, 0, size.width, size.height)
      .setStrokeStyle(1, COLORS.collision, 0.9)
      .setVisible(false);
    this.body = scene.add.graphics();
    if (kind === 'player') drawPlayer(this.body);
    else if (kind === 'dummy') drawDummy(this.body);
    else drawTurret(this.body);
    this.hpBar = scene.add.graphics();
    this.respawnText = scene.add
      .text(0, HP_BAR_Y[kind] - 6, '', { fontFamily: 'monospace', fontSize: '11px', color: '#ffffff' })
      .setOrigin(0.5, 1)
      .setVisible(false);
    this.nameText = scene.add
      .text(0, HP_BAR_Y[kind] - 3, '', {
        fontFamily: 'monospace',
        fontSize: '10px',
        color: '#ffffff',
        stroke: '#000000',
        strokeThickness: 3,
        // Drawn at the screen's pixel density (×2 at least): the camera zooms out on phones, and a 1× label
        // scaled down there turns to mush.
        resolution: Math.max(2, Math.ceil(window.devicePixelRatio || 1)),
      })
      .setOrigin(0.5, 1)
      .setVisible(false);
    this.container = scene.add.container(0, 0, [
      shadow,
      this.collisionOutline,
      this.body,
      this.hpBar,
      this.respawnText,
      this.nameText,
    ]);
  }

  /**
   * Places the view at a render position (interpolated / predicted by the session) and refreshes HP,
   * flashes and death state.
   */
  sync(f: Fighter, renderX: number, renderY: number, worldTime: number): void {
    this.renderPos.x = renderX;
    this.renderPos.y = renderY;
    const p = worldToScreen(this.renderPos.x, this.renderPos.y);
    this.container.setPosition(p.x, p.y);
    applyDepth(this.container, this.renderPos.x, this.renderPos.y);
    this.container.setAlpha(f.away ? AWAY_ALPHA : 1);

    if (!f.alive) {
      this.body.setAlpha(0.25);
      this.hpBar.setVisible(false);
      this.respawnText
        .setText(`respawn ${Math.max(0, f.respawnAt - worldTime).toFixed(1)}s`)
        .setVisible(f.kind !== 'player');
      return;
    }
    this.respawnText.setVisible(false);
    this.hpBar.setVisible(true);

    const flashing = f.lastHitAt >= 0 && worldTime - f.lastHitAt < COMBAT_FX.hitFlashSeconds;
    const protectedNow = worldTime < f.invulnerableUntil;
    // Hit: a white-hot flash (additive blend) with a little pop. Invulnerable (spawn protection, dash): flicker.
    this.body.setBlendMode(flashing ? Phaser.BlendModes.ADD : Phaser.BlendModes.NORMAL);
    this.body.setScale(flashing ? FEEL.hitPopScale : 1);
    this.body.setAlpha(flashing ? 1 : protectedNow ? (Math.floor(worldTime * 20) % 2 ? 0.55 : 0.9) : 1);

    if (f.hp !== this.lastHp) {
      this.lastHp = f.hp;
      this.drawHpBar(f.hp / f.maxHp);
    }
  }

  /** Mirrors the placeholder sprite toward the aim. Real 8-direction sprites replace this in Phase 6. */
  setAimScreenDx(screenDx: number): void {
    const left = screenDx < 0;
    if (left !== this.facingLeft) {
      this.facingLeft = left;
      this.body.setScale(left ? -1 : 1, 1);
    }
  }

  /** Name shown above the HP bar (online players); empty hides it. */
  setName(name: string): void {
    if (this.nameText.text === name) return;
    this.nameText.setText(name).setVisible(name.length > 0);
  }

  destroy(): void {
    this.container.destroy();
  }

  setCollisionVisible(visible: boolean): void {
    this.collisionOutline.setVisible(visible);
  }

  private drawHpBar(frac: number): void {
    const g = this.hpBar;
    const w = COMBAT_FX.hpBarWidth;
    const h = COMBAT_FX.hpBarHeight;
    const y = HP_BAR_Y[this.kind];
    g.clear();
    g.fillStyle(COLORS.hpBack, 0.85);
    g.fillRect(-w / 2 - 1, y - 1, w + 2, h + 2);
    g.fillStyle(frac > 0.6 ? COLORS.hpHigh : frac > 0.3 ? COLORS.hpMid : COLORS.hpLow, 1);
    g.fillRect(-w / 2, y, Math.round(w * Math.max(0, Math.min(1, frac))), h);
  }
}

/** A chunky placeholder knight, ~40 px tall, feet at (0, 0). */
function drawPlayer(g: Phaser.GameObjects.Graphics): void {
  const c = COLORS.player;
  fillPolygon(
    g,
    [
      { x: -9, y: -30 },
      { x: 5, y: -30 },
      { x: 8, y: -6 },
      { x: -12, y: -6 },
    ],
    c.cape,
  );
  g.fillStyle(c.bodyShade, 1);
  g.fillRect(-6, -10, 5, 10);
  g.fillRect(1, -10, 5, 10);
  g.fillStyle(c.body, 1);
  g.fillRect(-8, -26, 16, 17);
  g.fillStyle(c.bodyShade, 1);
  g.fillRect(2, -26, 6, 17);
  g.fillStyle(c.head, 1);
  g.fillRect(-6, -38, 12, 12);
  g.fillStyle(c.hair, 1);
  g.fillRect(-6, -40, 12, 4);
  g.fillRect(-7, -38, 3, 6);
  g.fillStyle(c.outline, 1);
  g.fillRect(3, -33, 2, 2);
  g.lineStyle(1, c.outline, 0.8);
  g.strokeRect(-8, -26, 16, 17);
  g.strokeRect(-6, -38, 12, 12);
}

/** Straw training dummy on a wooden post, with a target painted on. */
function drawDummy(g: Phaser.GameObjects.Graphics): void {
  const c = COLORS.dummy;
  g.fillStyle(c.post, 1);
  g.fillRect(-2, -14, 4, 14);
  g.fillRect(-12, -30, 24, 3); // arms
  g.fillStyle(c.straw, 1);
  g.fillRect(-8, -36, 16, 22);
  g.fillStyle(c.strawShade, 1);
  g.fillRect(3, -36, 5, 22);
  g.fillStyle(c.rope, 1);
  g.fillRect(-8, -27, 16, 2);
  g.fillStyle(c.straw, 1);
  g.fillRect(-5, -44, 10, 9); // head
  g.fillStyle(c.target, 1);
  g.fillCircle(0, -22, 4);
  g.fillStyle(c.straw, 1);
  g.fillCircle(0, -22, 2);
  g.lineStyle(1, COLORS.player.outline, 0.7);
  g.strokeRect(-8, -36, 16, 22);
  g.strokeRect(-5, -44, 10, 9);
}

/** Stone pedestal with a floating crystal. */
function drawTurret(g: Phaser.GameObjects.Graphics): void {
  const c = COLORS.turret;
  drawIsoBox(g, 0.7, 16, c, COLORS.player.outline);
  const top = -16;
  fillPolygon(
    g,
    [
      { x: 0, y: top - 36 },
      { x: 8, y: top - 22 },
      { x: 0, y: top - 8 },
      { x: -8, y: top - 22 },
    ],
    c.crystal,
  );
  fillPolygon(
    g,
    [
      { x: 0, y: top - 36 },
      { x: 3, y: top - 22 },
      { x: 0, y: top - 12 },
      { x: -4, y: top - 22 },
    ],
    c.crystalLight,
    0.8,
  );
}
