// On-screen controls for phones and tablets (plain DOM over the canvas, like the HUD):
//   left half  — a move stick that appears where the thumb lands (8 directions, like WASD)
//   right half — an aim stick: drag to aim, it fires while dragged (with a light aim assist)
//   buttons    — Q, E, R (ultimate) and Dash (held, like the keys), Scores (hold to see the scoreboard),
//                Class (opens the class picker)
// Pointer events with pointerType 'touch' only, tracked per finger, so both thumbs work at once.

import type { MoveKeys } from '@arena/shared';
import { TOUCH } from '../config/gameConfig';
import { stickToKeys, stickVector, type StickVector } from './touchMath';

export interface TouchState {
  keys: MoveKeys;
  /** Aim stick direction on screen, or null when the aim stick isn't pushed past its dead zone. */
  aim: { dx: number; dy: number } | null;
  /** Aim stick pushed: fire the basic attack. */
  firing: boolean;
  skill: boolean;
  dash: boolean;
  ability: boolean;
  ult: boolean;
  /** Scores button held. */
  scores: boolean;
}

interface Stick {
  el: HTMLDivElement;
  knob: HTMLDivElement;
  pointerId: number | null;
  ox: number;
  oy: number;
  v: StickVector;
}

/** Touch screens, or ?touch to show the controls anyway (they still react to touches only). */
export function wantsTouchControls(): boolean {
  return (
    new URLSearchParams(window.location.search).has('touch') || window.matchMedia('(pointer: coarse)').matches
  );
}

export class TouchControls {
  readonly root: HTMLDivElement;
  private readonly move: Stick;
  private readonly aim: Stick;
  private readonly held = { skill: false, ability: false, ult: false, dash: false, scores: false };
  private readonly buttons: Record<'skill' | 'ability' | 'ult' | 'dash' | 'scores', HTMLButtonElement>;
  /** Tapped the Class button (cleared by read()). */
  private classTapped = false;
  private readonly buttonPointer = new Map<number, keyof TouchControls['held']>();

  constructor(parent: HTMLElement = document.body) {
    this.root = document.createElement('div');
    this.root.id = 'touch-controls';
    const zone = (side: 'left' | 'right') => {
      const z = document.createElement('div');
      z.className = `zone ${side}`;
      this.root.appendChild(z);
      return z;
    };
    const left = zone('left');
    const right = zone('right');
    this.move = this.stick(left, 'move');
    this.aim = this.stick(right, 'aim');
    this.buttons = {
      skill: this.button('skill', 'Q'),
      ability: this.button('ability', 'E'),
      ult: this.button('ult', 'R'),
      dash: this.button('dash', 'Dash'),
      scores: this.button('scores', 'Scores'),
    };
    const pick = document.createElement('button');
    pick.className = 'btn class-pick';
    pick.type = 'button';
    pick.textContent = '職業';
    pick.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.classTapped = true;
    });
    this.root.appendChild(pick);
    parent.appendChild(this.root);
  }

  read(): TouchState {
    const m = this.move.v;
    const a = this.aim.v;
    const aiming = this.aim.pointerId !== null && a.strength >= TOUCH.aimDeadZone;
    return {
      keys: this.move.pointerId === null ? stickToKeys(0, 0, 0) : stickToKeys(m.dx, m.dy, m.strength),
      aim: aiming ? { dx: a.dx, dy: a.dy } : null,
      firing: aiming,
      skill: this.held.skill,
      dash: this.held.dash,
      ability: this.held.ability,
      ult: this.held.ult,
      scores: this.held.scores,
    };
  }

  /** True once per tap of the Class button. */
  takeClassTap(): boolean {
    const t = this.classTapped;
    this.classTapped = false;
    return t;
  }

  /** Skill names on the buttons for the current class. */
  setLabels(labels: { skill: string; ability: string; ult: string; dash: string }): void {
    for (const [name, text] of Object.entries(labels) as Array<[keyof typeof labels, string]>) {
      const l = this.buttons[name].querySelector('.label')!;
      if (l.textContent !== text) l.textContent = text;
    }
  }

  /** Ultimate charge on the R button, 0..1 (the ring fills up). */
  setUltCharge(frac: number): void {
    const b = this.buttons.ult;
    const ready = frac >= 1;
    if (b.dataset.ready !== String(ready)) b.dataset.ready = String(ready);
    b.style.setProperty('--charge', `${Math.round(Math.min(1, frac) * 100)}%`);
    const t = b.querySelector('.time')!;
    const label = ready ? '' : `${Math.floor(frac * 100)}%`;
    if (t.textContent !== label) t.textContent = label;
  }

  /** Cooldown display on the buttons: seconds left (0 = ready). */
  setCooldowns(skillSeconds: number, dashSeconds: number, abilitySeconds = 0): void {
    for (const [name, s] of [
      ['skill', skillSeconds],
      ['ability', abilitySeconds],
      ['dash', dashSeconds],
    ] as const) {
      const b = this.buttons[name];
      const ready = s <= 0;
      if (b.dataset.ready !== String(ready)) b.dataset.ready = String(ready);
      const label = ready ? '' : s.toFixed(1);
      const t = b.querySelector('.time')!;
      if (t.textContent !== label) t.textContent = label;
    }
  }

  /** Lets go of everything (e.g. the phone was turned to portrait). */
  release(): void {
    for (const s of [this.move, this.aim]) this.endStick(s);
    this.held.skill = this.held.ability = this.held.ult = this.held.dash = this.held.scores = false;
    this.buttonPointer.clear();
    for (const b of Object.values(this.buttons)) b.classList.remove('down');
  }

  destroy(): void {
    this.root.remove();
  }

  private stick(zone: HTMLDivElement, name: string): Stick {
    const el = document.createElement('div');
    el.className = `stick ${name}`;
    const knob = document.createElement('div');
    knob.className = 'knob';
    el.appendChild(knob);
    zone.appendChild(el);
    const s: Stick = { el, knob, pointerId: null, ox: 0, oy: 0, v: { dx: 0, dy: 0, strength: 0 } };
    zone.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' || s.pointerId !== null) return;
      e.preventDefault();
      s.pointerId = e.pointerId;
      s.ox = e.clientX;
      s.oy = e.clientY;
      s.v = { dx: 0, dy: 0, strength: 0 };
      el.style.left = `${e.clientX}px`;
      el.style.top = `${e.clientY}px`;
      el.classList.add('active');
      knob.style.transform = 'translate(-50%, -50%)';
    });
    window.addEventListener('pointermove', (e) => {
      if (e.pointerId !== s.pointerId) return;
      s.v = stickVector(s.ox, s.oy, e.clientX, e.clientY, TOUCH.stickRadius);
      const k = s.v.strength / (Math.hypot(s.v.dx, s.v.dy) || 1);
      const kx = s.v.dx * k * TOUCH.stickRadius;
      const ky = s.v.dy * k * TOUCH.stickRadius;
      knob.style.transform = `translate(calc(-50% + ${kx}px), calc(-50% + ${ky}px))`;
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId === s.pointerId) this.endStick(s);
    };
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    return s;
  }

  private endStick(s: Stick): void {
    s.pointerId = null;
    s.v = { dx: 0, dy: 0, strength: 0 };
    s.el.classList.remove('active');
  }

  private button(name: keyof TouchControls['held'], label: string): HTMLButtonElement {
    const b = document.createElement('button');
    b.className = `btn ${name}`;
    b.type = 'button';
    b.dataset.ready = 'true';
    b.innerHTML = `<span class="label">${label}</span><span class="time"></span>`;
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation(); // not the aim stick underneath
      this.buttonPointer.set(e.pointerId, name);
      this.held[name] = true;
      b.classList.add('down');
    });
    const up = (e: PointerEvent) => {
      if (this.buttonPointer.get(e.pointerId) !== name) return;
      this.buttonPointer.delete(e.pointerId);
      this.held[name] = false;
      b.classList.remove('down');
    };
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    this.root.appendChild(b);
    return b;
  }
}
