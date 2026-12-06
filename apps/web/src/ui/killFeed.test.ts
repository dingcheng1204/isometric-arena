import { describe, expect, it } from 'vitest';
import type { CombatEvent } from '@arena/shared';
import { KILL_FEED } from '../game/config/gameConfig';
import { KillFeedModel } from './killFeed';

const death = (targetId: string, killerId: string): CombatEvent => ({ type: 'death', targetId, killerId });
const names = { p1: 'Alice', p2: 'Bob', 'dummy-still': 'Training dummy' };

describe('KillFeedModel', () => {
  it('writes who defeated whom, with "You" for the local player, and highlights lines about you', () => {
    const feed = new KillFeedModel();
    feed.push(
      [death('p2', 'p1'), death('p1', 'p2'), death('dummy-still', 'p2'), death('p2', '')],
      names,
      'p1',
      0,
    );
    expect(feed.visible(0).map((l) => [l.text, l.mine])).toEqual([
      ['You defeated Bob', true],
      ['Bob defeated you', true],
      ['Bob defeated Training dummy', false],
      ['Bob died', false],
    ]);
  });

  it('ignores other events, keeps the newest lines and drops them after a few seconds', () => {
    const feed = new KillFeedModel();
    const hit: CombatEvent = { type: 'respawn', fighterId: 'p1' };
    feed.push([hit], names, 'p1', 0);
    expect(feed.visible(0)).toEqual([]);
    for (let i = 0; i < KILL_FEED.maxLines + 2; i++) feed.push([death('p2', 'p1')], names, 'p1', i * 0.1);
    expect(feed.visible(1).length).toBe(KILL_FEED.maxLines);
    expect(feed.visible(KILL_FEED.seconds + 5)).toEqual([]);
  });
});
