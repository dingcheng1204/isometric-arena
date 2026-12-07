// DOM HUD: HP, the class's five action slots (cooldowns, ultimate charge), class line, K/D and the death
// overlay. Plain DOM so it never affects game rendering.

import { isClassId, kitOf, ULT, type Fighter } from '@arena/shared';
import { CLASS_INFO } from '../game/classes/classInfo';

type SlotName = 'attack' | 'skill' | 'ability' | 'ult' | 'dash';

interface Slot {
  el: HTMLDivElement;
  shade: HTMLDivElement;
  time: HTMLSpanElement;
  duration: number;
}

export class Hud {
  private readonly root: HTMLDivElement;
  private readonly hpFill: HTMLDivElement;
  private readonly hpText: HTMLSpanElement;
  private readonly kd: HTMLDivElement;
  private readonly status: HTMLDivElement;
  private readonly death: HTMLDivElement;
  private readonly slots: Record<SlotName, Slot>;
  private readonly classLine: HTMLDivElement;
  private lastKey = '';
  private lastClass = '';
  private lastClassLine = '';

  constructor(parent: HTMLElement = document.body) {
    this.root = document.createElement('div');
    this.root.id = 'hud';
    this.root.innerHTML = `
      <div class="class-line"></div>
      <div class="hp"><div class="hp-fill"></div><span class="hp-text"></span></div>
      <div class="slots"></div>`;
    parent.appendChild(this.root);
    this.hpFill = this.root.querySelector('.hp-fill') as HTMLDivElement;
    this.hpText = this.root.querySelector('.hp-text') as HTMLSpanElement;
    const slotsEl = this.root.querySelector('.slots') as HTMLDivElement;
    this.classLine = this.root.querySelector('.class-line') as HTMLDivElement;
    const mk = (key: string, label: string, duration: number, name: SlotName): Slot => {
      const el = document.createElement('div');
      el.className = `slot ${name}`;
      el.innerHTML = `<b>${key}</b><span class="label">${label}</span><div class="shade"></div><span class="time"></span>`;
      slotsEl.appendChild(el);
      return {
        el,
        shade: el.querySelector('.shade') as HTMLDivElement,
        time: el.querySelector('.time') as HTMLSpanElement,
        duration,
      };
    };
    this.slots = {
      attack: mk('LMB', '', 1, 'attack'),
      skill: mk('Q', '', 1, 'skill'),
      ability: mk('E', '', 1, 'ability'),
      ult: mk('R', '', ULT.max, 'ult'),
      dash: mk('Space', '', 1, 'dash'),
    };

    this.kd = document.createElement('div');
    this.kd.id = 'kd';
    parent.appendChild(this.kd);

    this.status = document.createElement('div');
    this.status.id = 'net-status';
    parent.appendChild(this.status);

    this.death = document.createElement('div');
    this.death.id = 'death-overlay';
    this.death.hidden = true;
    parent.appendChild(this.death);
  }

  /** `p` is null while connecting (nothing to show yet but the status line). */
  update(p: Fighter | null, worldTime: number, killerName: string | null, statusText: string): void {
    if (this.status.textContent !== statusText) this.status.textContent = statusText;
    this.root.hidden = !p;
    if (!p) {
      this.death.hidden = true;
      return;
    }
    const frac = p.hp / p.maxHp;
    this.hpFill.style.width = `${Math.max(0, frac) * 100}%`;
    this.hpFill.dataset.level = frac > 0.6 ? 'high' : frac > 0.3 ? 'mid' : 'low';
    this.hpText.textContent = `${Math.ceil(p.hp)} / ${p.maxHp}`;

    this.setClass(p);
    this.slot(this.slots.attack, p.attackReadyAt - worldTime, !p.alive);
    this.slot(this.slots.skill, p.skillReadyAt - worldTime, !p.alive);
    this.slot(this.slots.ability, (p.abilityReadyAt ?? 0) - worldTime, !p.alive);
    this.slot(this.slots.dash, p.dashReadyAt - worldTime, !p.alive);
    // Ultimate: the shade drains as charge builds; ready (glowing) when full.
    const charge = p.ult ?? 0;
    this.slot(this.slots.ult, ULT.max - charge, !p.alive);
    const pct = charge >= ULT.max ? '' : `${Math.floor((charge / ULT.max) * 100)}%`;
    if (this.slots.ult.time.textContent !== pct) this.slots.ult.time.textContent = pct;

    const kd = `K ${p.kills} · D ${p.deaths}`;
    if (kd !== this.lastKey) {
      this.lastKey = kd;
      this.kd.textContent = kd;
    }

    this.death.hidden = p.alive;
    if (!p.alive) {
      const by = killerName ? ` by ${killerName}` : '';
      this.death.textContent = `Defeated${by} — respawning in ${Math.max(0, p.respawnAt - worldTime).toFixed(1)} s`;
    }
  }

  /** Slot labels and durations for the player's class; the class line (with a pending switch). */
  private setClass(p: Fighter): void {
    const cls = p.classId;
    if (cls !== this.lastClass) {
      this.lastClass = cls;
      const kit = kitOf(p);
      const info = isClassId(cls) ? CLASS_INFO[cls] : null;
      const label = (slot: Slot, text: string, duration: number) => {
        slot.el.querySelector('.label')!.textContent = text;
        slot.duration = Math.max(duration, 0.01);
      };
      label(this.slots.attack, info?.basic.name ?? 'Missile', kit.basic.cooldown);
      label(this.slots.skill, info?.q.name ?? 'Slash', kit.q?.cooldown ?? 1);
      label(this.slots.ability, info?.e.name ?? '—', kit.e?.cooldown ?? 1);
      label(this.slots.ult, info?.r.name ?? '—', ULT.max);
      label(this.slots.dash, info?.dash.name ?? 'Dash', kit.dash.cooldown);
      this.slots.ability.el.hidden = !kit.e;
      this.slots.ult.el.hidden = !kit.r;
      this.root.dataset.class = cls;
    }
    const name = isClassId(cls) ? CLASS_INFO[cls].name : '';
    const next = p.nextClassId ? ` → 下次重生：${CLASS_INFO[p.nextClassId].name}` : '';
    const line = name ? `${name}${next} · C 換職業` : '';
    if (line !== this.lastClassLine) {
      this.lastClassLine = line;
      this.classLine.textContent = line;
    }
  }

  private slot(s: Slot, remaining: number, disabled: boolean): void {
    const r = Math.max(0, remaining);
    s.shade.style.height = `${Math.min(1, r / s.duration) * 100}%`;
    s.time.textContent = r > 0.05 && s.duration >= 1 ? r.toFixed(1) : '';
    s.el.classList.toggle('ready', r <= 0 && !disabled);
  }
}
