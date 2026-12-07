// Draws one fighter of the combat world (player, training dummy or turret). The view never decides
// anything: it reads the Fighter state each frame. Its container origin is the fighter's feet (ground
// anchor), and everything is drawn upward from there.

import Phaser from 'phaser';
import { worldToScreen, type Fighter } from '@arena/shared';
import {
  animKey,
  CHAR_FRAME,
  facingFromAngle,
  glowAnimKey,
  glowKey,
  sheetKey,
  type CharState,
} from './characterArt';
import { COLORS, COMBAT_FX, FEEL, AWAY_ALPHA } from '../config/gameConfig';
import { circleEllipseSize, drawIsoBox, fillPolygon } from '../isometric/isoShapes';
import { applyDepth } from '../systems/depthSort';

/** How far above the feet the HP bar sits, per kind (px). */
const HP_BAR_Y: Record<Fighter['kind'], number> = { player: -58, dummy: -48, turret: -58 };
/** One attack swing (6 frames at 20 fps). */
const ATTACK_ANIM_SECONDS = 0.3;
/** Slower than this (tiles/s) counts as standing still. */
const WALK_ANIM_MIN_SPEED = 0.5;

export class FighterView {
  readonly container: Phaser.GameObjects.Container;
  /** Interpolated world position currently on screen. */
  readonly renderPos = { x: 0, y: 0 };
  /** Players: the animated class sprite. Dummies and turrets: a drawn shape. */
  private readonly body: Phaser.GameObjects.Graphics | Phaser.GameObjects.Sprite;
  /** Players: emissive parts of the sprite (visor, eyes, runes), drawn additively on top. */
  private readonly glow: Phaser.GameObjects.Sprite | null = null;
  private readonly hpBar: Phaser.GameObjects.Graphics;
  private readonly collisionOutline: Phaser.GameObjects.Ellipse;
  private readonly respawnText: Phaser.GameObjects.Text;
  private readonly nameText: Phaser.GameObjects.Text;
  private readonly aura: Phaser.GameObjects.Graphics;
  private lastHp = -1;
  private drawnClass = '';
  /** Attack swing plays until this world time (started by playAttack). */
  private attackUntil = -1;
  private animNow = '';
  private hiddenNow = false;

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
    this.aura = scene.add.graphics();
    if (kind === 'player') {
      const origin = { x: CHAR_FRAME.feetX / CHAR_FRAME.width, y: CHAR_FRAME.feetY / CHAR_FRAME.height };
      this.body = scene.add.sprite(0, 0, sheetKey('classic')).setOrigin(origin.x, origin.y);
      this.glow = scene.add
        .sprite(0, 0, glowKey('classic'))
        .setOrigin(origin.x, origin.y)
        .setBlendMode(Phaser.BlendModes.ADD);
    } else {
      const g = scene.add.graphics();
      if (kind === 'dummy') drawDummy(g);
      else drawTurret(g);
      this.body = g;
    }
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
      this.aura,
      this.body,
      ...(this.glow ? [this.glow] : []),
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
    if (f.kind === 'player' && f.classId !== this.drawnClass) {
      this.drawnClass = f.classId;
      this.animNow = '';
    }
    this.drawAura(f, worldTime);
    if (f.kind === 'player') this.animate(f, worldTime);

    if (!f.alive) {
      // Players lie on the ground (their "down" frame); dummies and turrets fade.
      this.body.setAlpha(f.kind === 'player' ? 0.8 : 0.25);
      this.body.setBlendMode(Phaser.BlendModes.NORMAL);
      this.body.setScale(1);
      this.glow?.setAlpha(0);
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
    this.glow?.setAlpha(this.body.alpha);
    this.glow?.setScale(this.body.scaleX, this.body.scaleY);

    if (f.hp !== this.lastHp) {
      this.lastHp = f.hp;
      this.drawHpBar(f.hp / f.maxHp);
    }
  }

  /** Starts the attack swing (a shot, a strike or a skill wind-up by this fighter). */
  playAttack(worldTime: number): void {
    this.attackUntil = worldTime + ATTACK_ANIM_SECONDS;
    this.animNow = '';
  }

  /** The animation this player's state calls for, facing where they aim. */
  get animation(): string {
    return this.animNow;
  }

  private animate(f: Fighter, worldTime: number): void {
    const body = this.body as Phaser.GameObjects.Sprite;
    const { view, flipX } = facingFromAngle(f.facing);
    const moving = Math.hypot(f.vx, f.vy) > WALK_ANIM_MIN_SPEED;
    const hurt = f.lastHitAt >= 0 && worldTime - f.lastHitAt < COMBAT_FX.hitFlashSeconds;
    const state: CharState = !f.alive
      ? 'down'
      : worldTime < this.attackUntil
        ? 'attack'
        : hurt
          ? 'hurt'
          : moving || f.dash
            ? 'walk'
            : 'idle';
    const key = animKey(f.classId, view, state);
    body.setFlipX(flipX);
    this.glow?.setFlipX(flipX);
    if (key === this.animNow) return;
    this.animNow = key;
    body.play(key);
    this.glow?.play(glowAnimKey(f.classId, view, state));
  }

  /**
   * Stealth: `self` — you, see-through; `hidden` — an enemy you can't see (whole view hidden, HP bar and
   * name included); `none` — normal.
   */
  setStealth(mode: 'none' | 'self' | 'hidden'): void {
    const hide = mode === 'hidden';
    if (hide !== this.hiddenNow) {
      this.hiddenNow = hide;
      this.container.setVisible(!hide);
    }
    if (mode === 'self') {
      this.body.setAlpha(0.35);
      this.glow?.setAlpha(0.35);
    }
  }

  get hidden(): boolean {
    return this.hiddenNow;
  }

  /** Status rings under the feet: slowed (icy), frenzy (green), blade storm (spinning blades), empowered. */
  private drawAura(f: Fighter, t: number): void {
    const g = this.aura;
    g.clear();
    if (!f.alive) return;
    if (t < (f.slowUntil ?? -1)) {
      g.lineStyle(2, 0x9fe3ff, 0.9);
      g.strokeEllipse(0, 0, 34, 15);
      g.fillStyle(0x9fe3ff, 0.18);
      g.fillEllipse(0, 0, 34, 15);
    }
    if (t < (f.rapidUntil ?? -1)) {
      const pulse = 0.5 + 0.5 * Math.sin(t * 18);
      g.lineStyle(2, 0x7dffa0, 0.5 + 0.4 * pulse);
      g.strokeEllipse(0, 0, 38 + 4 * pulse, 17 + 2 * pulse);
    }
    if (t < (f.empoweredUntil ?? -1)) {
      g.fillStyle(0xd06bff, 0.9);
      g.fillCircle(9, -36 + Math.sin(t * 10) * 2, 2.5);
    }
    if (t < (f.stormUntil ?? -1)) {
      g.lineStyle(2, 0xe0e6f0, 0.9);
      for (let i = 0; i < 6; i++) {
        const a = t * 14 + (i * Math.PI) / 3;
        const x = Math.cos(a) * 30;
        const y = Math.sin(a) * 14;
        g.lineBetween(x, y - 10, x + Math.cos(a + 1.4) * 8, y - 10 + Math.sin(a + 1.4) * 4);
      }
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
