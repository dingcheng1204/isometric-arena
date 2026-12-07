// Which game-feel reactions a batch of simulation events deserves, from the local player's point of view.
// Pure, so it is unit-tested; the scene turns the result into hit-stop, camera shake and sounds.

import { skillById, type CombatEvent } from '@arena/shared';
import { FEEL } from '../config/gameConfig';

export type SoundName =
  'shoot' | 'hit' | 'hurt' | 'slash' | 'dash' | 'kill' | 'death' | 'blink' | 'boom' | 'ult';

/** Ultimates: a power-up sound when cast, a big shake when they land. */
const ULTIMATES = new Set(['knight.quake', 'ranger.frenzy', 'mage.meteor', 'rogue.bladeStorm']);

export interface Reaction {
  /** Longest hit-stop asked for by these events, ms (0 = none). */
  hitStopMs: number;
  /** Strongest shake asked for, or null. */
  shake: { amp: number; ms: number } | null;
  sounds: SoundName[];
}

/** Position lookup for distance checks (fighters the client knows about). */
export type PosOf = (id: string) => { x: number; y: number } | undefined;

export function reactTo(events: CombatEvent[], playerId: string, posOf: PosOf): Reaction {
  let hitStopMs = 0;
  let shake: Reaction['shake'] = null;
  const sounds = new Set<SoundName>();
  const me = posOf(playerId);
  const near = (id: string): boolean => {
    if (id === playerId) return true;
    const p = posOf(id);
    if (!p || !me) return false;
    return Math.hypot(p.x - me.x, p.y - me.y) <= FEEL.hearingRange;
  };
  const stop = (ms: number) => {
    hitStopMs = Math.max(hitStopMs, ms);
  };
  const shakeAt = (s: { amp: number; ms: number }) => {
    if (!shake || s.amp > shake.amp) shake = { amp: s.amp, ms: s.ms };
  };
  // A slash that lands is the heavy hit; remember who slashed so its hits get the slash treatment.
  const slashers = new Set<string>();
  for (const e of events) if (e.type === 'slash' && e.hits > 0) slashers.add(e.fighterId);

  for (const e of events) {
    switch (e.type) {
      case 'attack':
        if (near(e.fighterId)) sounds.add('shoot');
        break;
      case 'slash': {
        const kind = e.skill ? skillById(e.skill)?.kind : 'sector';
        const where = e.x !== undefined && e.y !== undefined ? { x: e.x, y: e.y } : posOf(e.fighterId);
        const close = !!where && !!me && Math.hypot(where.x - me.x, where.y - me.y) <= FEEL.hearingRange;
        if (kind === 'zone') {
          if (close) sounds.add('boom');
        } else if (near(e.fighterId)) sounds.add('slash');
        if (e.fighterId === playerId && e.hits > 0)
          shakeAt(e.skill && ULTIMATES.has(e.skill) ? FEEL.shake.kill : FEEL.shake.slashLanded);
        break;
      }
      case 'cast':
        if (e.skill && ULTIMATES.has(e.skill) && near(e.fighterId)) sounds.add('ult');
        break;
      case 'blink':
        if (near(e.fighterId)) sounds.add('blink');
        break;
      case 'dash':
        if (near(e.fighterId)) sounds.add('dash');
        break;
      case 'hit':
        if (e.targetId === playerId) {
          stop(FEEL.hitStopMs.taken);
          shakeAt(FEEL.shake.taken);
          sounds.add('hurt');
        } else if (e.sourceId === playerId) {
          stop(slashers.has(playerId) ? FEEL.hitStopMs.slash : FEEL.hitStopMs.dealt);
          sounds.add('hit');
        } else if (near(e.targetId)) {
          sounds.add('hit');
        }
        break;
      case 'death':
        if (e.targetId === playerId) {
          stop(FEEL.hitStopMs.kill);
          shakeAt(FEEL.shake.died);
          sounds.add('death');
        } else if (e.killerId === playerId) {
          stop(FEEL.hitStopMs.kill);
          shakeAt(FEEL.shake.kill);
          sounds.add('kill');
        }
        break;
      default:
        break;
    }
  }
  return { hitStopMs, shake, sounds: [...sounds] };
}

/** Camera shake offset at `elapsedMs` into a shake: a decaying wobble on two out-of-phase axes, iso px. */
export function shakeOffset(elapsedMs: number, amp: number, ms: number): { x: number; y: number } {
  if (elapsedMs < 0 || elapsedMs >= ms || amp <= 0) return { x: 0, y: 0 };
  const decay = 1 - elapsedMs / ms;
  const a = amp * decay * decay;
  const t = (elapsedMs / 1000) * FEEL.shakeHz * Math.PI * 2;
  return { x: a * Math.sin(t), y: a * Math.cos(t * 1.31 + 1.7) * 0.7 };
}
