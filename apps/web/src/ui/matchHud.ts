// Match HUD: the banner at the top (waiting / countdown / match clock), the scoreboard (hold Tab) and the
// results screen. What to show is worked out by plain functions (tested in matchHud.test.ts); MatchHud
// only puts it in the DOM.

import { MATCH, rankPlayers, type Fighter, type MatchState, type RankRow } from '@arena/shared';
import { MATCH_UI } from '../game/config/gameConfig';

/** 4:05 for 245 s; never negative; rounds up so the clock shows 0:00 only at the very end. */
export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export interface Banner {
  text: string;
  kind: 'waiting' | 'countdown' | 'clock' | 'results';
  /** Last seconds of the match clock (shown in red). */
  urgent: boolean;
}

/** The banner for a match state, `secondsLeft` in the phase, with `present` connected players. */
export function matchBanner(m: MatchState, secondsLeft: number, present: number): Banner {
  switch (m.phase) {
    case 'waiting':
      return {
        text: `Waiting for players (${present}/${MATCH.minPlayers}) — free practice`,
        kind: 'waiting',
        urgent: false,
      };
    case 'countdown':
      return { text: `${Math.max(1, Math.ceil(secondsLeft))}`, kind: 'countdown', urgent: false };
    case 'playing':
      return { text: formatClock(secondsLeft), kind: 'clock', urgent: secondsLeft <= MATCH_UI.urgentSeconds };
    case 'results':
      return { text: 'Match over', kind: 'results', urgent: false };
  }
}

/** Live ranking of the players in the room (the scoreboard), using display names. */
export function liveRanking(fighters: readonly Fighter[], names: Record<string, string>): RankRow[] {
  return rankPlayers(
    fighters
      .filter((f) => f.kind === 'player')
      .map((f) => ({
        playerId: f.id,
        name: names[f.id] ?? f.id,
        kills: f.kills,
        deaths: f.deaths,
        damage: f.damageDealt,
      })),
  );
}

export class MatchHud {
  private readonly banner: HTMLDivElement;
  private readonly board: HTMLDivElement;
  private shownBanner = '';
  private shownBoard = '';
  private tabHeld = false;
  private touchHeld = false;
  private readonly onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Tab') return;
    e.preventDefault(); // keep focus on the game
    this.tabHeld = e.type === 'keydown';
  };

  constructor(parent: HTMLElement = document.body) {
    this.banner = document.createElement('div');
    this.banner.id = 'match-banner';
    this.board = document.createElement('div');
    this.board.id = 'scoreboard';
    this.board.hidden = true;
    parent.append(this.banner, this.board);
    window.addEventListener('keydown', this.onKey);
    window.addEventListener('keyup', this.onKey);
  }

  /** The touch Scores button works like holding Tab. */
  setScoreboardHeld(held: boolean): void {
    this.touchHeld = held;
  }

  /** Whether the scoreboard is on screen (Tab held, or the results of a finished match). */
  get scoreboardVisible(): boolean {
    return !this.board.hidden;
  }

  /**
   * `match` null = offline training: nothing to show. `rows` is the live ranking; at results the server's
   * final ranking is shown instead.
   */
  update(
    match: MatchState | null,
    secondsLeft: number,
    present: number,
    rows: RankRow[],
    playerId: string,
  ): void {
    if (!match) {
      this.banner.hidden = true;
      this.board.hidden = true;
      return;
    }
    const b = matchBanner(match, secondsLeft, present);
    const bannerKey = `${b.kind}|${b.text}|${b.urgent}`;
    if (bannerKey !== this.shownBanner) {
      this.shownBanner = bannerKey;
      this.banner.hidden = false;
      this.banner.className = `${b.kind}${b.urgent ? ' urgent' : ''}`;
      this.banner.textContent = b.text;
    }

    const results = match.phase === 'results' ? match.results : null;
    const show = results !== null || this.tabHeld || this.touchHeld;
    const list = results ?? rows;
    const title = results ? 'Results' : 'Scoreboard';
    const footer = results
      ? `Next match in ${Math.max(0, Math.ceil(secondsLeft))} s`
      : this.touchHeld
        ? 'Hold Scores'
        : 'Hold Tab';
    const boardKey = show ? JSON.stringify([title, footer, list, playerId]) : '';
    if (boardKey === this.shownBoard) return;
    this.shownBoard = boardKey;
    this.board.hidden = !show;
    if (!show) return;
    const table = document.createElement('table');
    const head = table.createTHead().insertRow();
    for (const h of ['#', 'Player', 'K', 'D', 'Damage']) head.insertCell().textContent = h;
    const body = table.createTBody();
    for (const r of list) {
      const tr = body.insertRow();
      if (r.playerId === playerId) tr.className = 'me';
      for (const v of [r.rank, r.name, r.kills, r.deaths, r.damage]) tr.insertCell().textContent = String(v);
    }
    const h = document.createElement('h2');
    h.textContent = title;
    const f = document.createElement('div');
    f.className = 'footer';
    f.textContent = footer;
    this.board.replaceChildren(h, table, f);
  }

  destroy(): void {
    window.removeEventListener('keydown', this.onKey);
    window.removeEventListener('keyup', this.onKey);
    this.banner.remove();
    this.board.remove();
  }
}
