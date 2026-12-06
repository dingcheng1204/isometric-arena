// DOM HUD: HP, ability cooldowns, K/D and the death overlay. Plain DOM so it never affects game rendering.

import { BASIC_ATTACK, DASH, SLASH_SKILL, type Fighter } from '@arena/shared';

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
  private readonly slots: Record<'attack' | 'skill' | 'dash', Slot>;
  private lastKey = '';

  constructor(parent: HTMLElement = document.body) {
    this.root = document.createElement('div');
    this.root.id = 'hud';
    this.root.innerHTML = `
      <div class="hp"><div class="hp-fill"></div><span class="hp-text"></span></div>
      <div class="slots"></div>`;
    parent.appendChild(this.root);
    this.hpFill = this.root.querySelector('.hp-fill') as HTMLDivElement;
    this.hpText = this.root.querySelector('.hp-text') as HTMLSpanElement;
    const slotsEl = this.root.querySelector('.slots') as HTMLDivElement;
    const mk = (key: string, label: string, duration: number): Slot => {
      const el = document.createElement('div');
      el.className = 'slot';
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
      attack: mk('LMB', 'Missile', BASIC_ATTACK.interval),
      skill: mk('Q', 'Slash', SLASH_SKILL.cooldown),
      dash: mk('Space', 'Dash', DASH.cooldown),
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

    this.slot(this.slots.attack, p.attackReadyAt - worldTime, !p.alive);
    this.slot(this.slots.skill, p.skillReadyAt - worldTime, !p.alive);
    this.slot(this.slots.dash, p.dashReadyAt - worldTime, !p.alive);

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

  private slot(s: Slot, remaining: number, disabled: boolean): void {
    const r = Math.max(0, remaining);
    s.shade.style.height = `${Math.min(1, r / s.duration) * 100}%`;
    s.time.textContent = r > 0.05 && s.duration >= 1 ? r.toFixed(1) : '';
    s.el.classList.toggle('ready', r <= 0 && !disabled);
  }
}
