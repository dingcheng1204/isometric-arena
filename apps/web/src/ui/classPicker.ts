// Class picker: four cards with role, HP, speed and every skill. Click a card (or press 1–4) to pick;
// C or Esc closes. Plain DOM over the canvas, like the rest of the UI.

import { CLASS_IDS, KITS, type ClassId } from '@arena/shared';
import { CLASS_INFO } from '../game/classes/classInfo';

const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;

export class ClassPicker {
  readonly root: HTMLDivElement;
  private readonly note: HTMLDivElement;
  private readonly cards = new Map<ClassId, HTMLButtonElement>();
  private readonly onKey: (e: KeyboardEvent) => void;

  constructor(
    private readonly onPick: (c: ClassId) => void,
    /** C pressed: the scene opens (or closes) the picker with the right note. */
    onToggleKey: () => void,
    parent: HTMLElement = document.body,
  ) {
    this.root = document.createElement('div');
    this.root.id = 'class-picker';
    this.root.hidden = true;
    this.root.innerHTML = `<h2>選擇職業</h2><div class="cards"></div><div class="note"></div>`;
    this.note = this.root.querySelector('.note') as HTMLDivElement;
    const cardsEl = this.root.querySelector('.cards') as HTMLDivElement;
    CLASS_IDS.forEach((id, i) => {
      const info = CLASS_INFO[id];
      const kit = KITS[id];
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'card';
      card.dataset.class = id;
      card.style.setProperty('--accent', hex(info.accent));
      const row = (key: string, s: { name: string; desc: string }) =>
        `<li><b>${key}</b>${s.name} — ${s.desc}</li>`;
      card.innerHTML = `
        <div class="head"><span class="swatch"></span><span class="name">${info.name}</span><span class="key">${i + 1}</span></div>
        <div class="role">${info.role}</div>
        <div class="stats">HP ${kit.maxHp} · 速度 ${Math.round(kit.speedFactor * 100)}%</div>
        <ul>${row('LMB', info.basic)}${row('Q', info.q)}${row('E', info.e)}${row('R', info.r)}${row('Space', info.dash)}</ul>`;
      card.addEventListener('click', () => this.pick(id));
      cardsEl.appendChild(card);
      this.cards.set(id, card);
    });
    // Clicks on the backdrop close it; clicks on cards don't reach the game underneath.
    this.root.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.root.addEventListener('click', (e) => {
      if (e.target === this.root) this.close();
    });
    // A plain DOM listener, not a Phaser key event: Phaser delivers those on its next frame, and a key
    // pressed right after C (1–4) would arrive before the picker is open.
    this.onKey = (e: KeyboardEvent) => {
      if ((e.key === 'c' || e.key === 'C') && !e.repeat) {
        onToggleKey();
        return;
      }
      if (this.root.hidden) return;
      const n = Number(e.key);
      if (Number.isInteger(n) && n >= 1 && n <= CLASS_IDS.length) this.pick(CLASS_IDS[n - 1]!);
      else if (e.key === 'Escape') this.close();
    };
    window.addEventListener('keydown', this.onKey);
    parent.appendChild(this.root);
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  /** `note`: when the pick takes over ("now" or "at your next respawn"). */
  open(current: string, note: string): void {
    for (const [id, card] of this.cards) card.classList.toggle('current', id === current);
    this.note.textContent = `${note} · 1–4 選擇 · C / Esc 關閉`;
    this.root.hidden = false;
  }

  close(): void {
    this.root.hidden = true;
  }

  toggle(current: string, note: string): void {
    if (this.isOpen) this.close();
    else this.open(current, note);
  }

  destroy(): void {
    window.removeEventListener('keydown', this.onKey);
    this.root.remove();
  }

  private pick(id: ClassId): void {
    this.onPick(id);
    this.close();
  }
}
