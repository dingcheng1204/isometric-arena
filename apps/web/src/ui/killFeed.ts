// Kill feed: "Alice defeated Bob" lines from death events, newest last, each shown for a few seconds.
// The model is plain logic (tested in killFeed.test.ts); KillFeedView only puts its lines in the DOM.

import type { CombatEvent } from '@arena/shared';
import { KILL_FEED } from '../game/config/gameConfig';

export interface KillFeedLine {
  text: string;
  /** The local player is the killer or the victim (highlighted). */
  mine: boolean;
  /** Clock time (s) the line was added. */
  at: number;
}

export class KillFeedModel {
  private lines: KillFeedLine[] = [];

  /** Adds a line per death event. `names` maps fighter ids to display names; the local player reads "You". */
  push(events: readonly CombatEvent[], names: Record<string, string>, playerId: string, now: number): void {
    for (const e of events) {
      if (e.type !== 'death') continue;
      const name = (id: string, capital: boolean) =>
        id === playerId ? (capital ? 'You' : 'you') : (names[id] ?? id);
      const text =
        e.killerId && e.killerId !== e.targetId
          ? `${name(e.killerId, true)} defeated ${name(e.targetId, false)}`
          : `${name(e.targetId, true)} died`;
      this.lines.push({ text, mine: e.killerId === playerId || e.targetId === playerId, at: now });
    }
    if (this.lines.length > KILL_FEED.maxLines) this.lines.splice(0, this.lines.length - KILL_FEED.maxLines);
  }

  /** Lines still on screen at `now`, oldest first. */
  visible(now: number): KillFeedLine[] {
    this.lines = this.lines.filter((l) => now - l.at < KILL_FEED.seconds);
    return this.lines;
  }
}

export class KillFeedView {
  private readonly el: HTMLDivElement;
  private shown = '';

  constructor(parent: HTMLElement = document.body) {
    this.el = document.createElement('div');
    this.el.id = 'kill-feed';
    parent.appendChild(this.el);
  }

  render(lines: readonly KillFeedLine[]): void {
    const key = lines.map((l) => `${l.at}|${l.text}`).join('\n');
    if (key === this.shown) return;
    this.shown = key;
    this.el.replaceChildren(
      ...lines.map((l) => {
        const row = document.createElement('div');
        row.className = l.mine ? 'line mine' : 'line';
        row.textContent = l.text;
        return row;
      }),
    );
  }
}
