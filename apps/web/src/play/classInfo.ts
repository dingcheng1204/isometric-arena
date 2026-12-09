// What the player reads about each class: names, role, skill names and one-line descriptions, and the
// placeholder colours. Numbers come from KITS in @arena/shared so the text never disagrees with the rules.

import type { ClassId } from '@arena/shared';

export interface SkillText {
  name: string;
  desc: string;
}

export interface ClassInfo {
  name: string;
  role: string;
  basic: SkillText;
  q: SkillText;
  e: SkillText;
  r: SkillText;
  dash: SkillText;
  /** Placeholder sprite cape / accent colour until real art (Phase 6c). */
  color: number;
  accent: number;
}

export const CLASS_INFO: Record<ClassId, ClassInfo> = {
  knight: {
    name: '騎士',
    role: '近戰坦克 · 血厚、範圍斬擊',
    basic: { name: '劍擊', desc: '前方扇形揮砍' },
    q: { name: '旋風斬', desc: '短暫蓄力後砍擊周圍所有人' },
    e: { name: '盾衝', desc: '持盾向前衝鋒，撞飛路上的敵人' },
    r: { name: '裂地斬', desc: '蓄力劈出一道 6 格長的裂地衝擊' },
    dash: { name: '肩撞衝鋒', desc: '衝刺並撞傷碰到的人' },
    color: 0x3a5fcd,
    accent: 0xd8dde8,
  },
  ranger: {
    name: '遊俠',
    role: '遠程射手 · 速度快、射程遠',
    basic: { name: '射箭', desc: '快速射出箭矢' },
    q: { name: '貫穿射擊', desc: '蓄力射出貫穿所有人的強力箭' },
    e: { name: '箭雨', desc: '指定地點落下箭雨' },
    r: { name: '狂嵐連射', desc: '3 秒內三連發、射速大增' },
    dash: { name: '垂直跳躍', desc: '原地跳起，空中可閃避攻擊' },
    color: 0x2f9e5b,
    accent: 0xc9a86a,
  },
  mage: {
    name: '法師',
    role: '法術爆發 · 血少、控場強',
    basic: { name: '魔法飛彈', desc: '發射追擊用的魔力彈' },
    q: { name: '閃現', desc: '瞬間移動到指定方向' },
    e: { name: '冰環', desc: '凍傷周圍敵人並減速' },
    r: { name: '奧術隕星', desc: '1 秒後在指定地點砸下巨大隕石' },
    dash: { name: '瞬間滑行', desc: '極快的短距滑行' },
    color: 0x8a4fd6,
    accent: 0x7fe0ff,
  },
  rogue: {
    name: '盜賊',
    role: '刺客 · 最快、背刺爆發',
    basic: { name: '匕首', desc: '快速連刺' },
    q: { name: '影步', desc: '瞬移到敵人背後，下一擊傷害加倍' },
    e: { name: '飛刀扇', desc: '扇形擲出五把飛刀' },
    r: { name: '千刃', desc: '1.5 秒內不斷切割周圍所有人' },
    dash: { name: '隱身衝刺', desc: '衝刺後隱身 1.5 秒（攻擊會現形）' },
    color: 0x2b2f3a,
    accent: 0xe0485a,
  },
};
