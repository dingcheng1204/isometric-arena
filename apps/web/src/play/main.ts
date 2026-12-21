// P1 skeleton: single-player training on generated land, drawn by the pencil renderer. The rules are the
// shared deterministic sim (stepWorld at SIM_DT); this page only turns keys and the mouse into PlayerInput
// and draws the world and its events. Keys: WASD walk (relative to the view), mouse aims on the ground,
// LMB / Q / E / R / Space are the class kit, 1–4 switch class, ← → or right-drag turn the view, wheel zooms.

import { trailMarks, type BlinkTrail } from './blinkTrail';
import './play.css';
import {
  CLASS_IDS,
  DEFAULT_CLASS,
  isClassId,
  createFixedStepper,
  findFighter,
  kitOf,
  NO_INPUT,
  setClass,
  SIM_DT,
  stepWorld,
  ULT,
  type ClassId,
  type CombatEvent,
  type PlayerInput,
  type SkillSlot,
} from '@arena/shared';
import { CLASS_INFO } from './classInfo';
import { orbitCamera, project } from '../proto/camera';
import { LIMITS, PALETTES, PencilRenderer, QUALITIES, type FrameInput } from '../proto/renderer';
import { generateWorld, heightAt } from '../proto/world';
import { mountReport } from '../report/dialog';
import { groundHit, pickBody, screenRay } from './aim';
import { flyingArrow, isFlyingArrow } from './flyingArrow';
import { RAIN, rainArrows, type RainZone } from './arrowRain';
import { parseTimescale } from './timescale';
import { createWildTraining, mapFromTerrain } from './training';

const params = new URLSearchParams(location.search);
const seed = Number(params.get('seed') ?? 2026) || 2026;
const qualityName = params.get('quality') ?? (matchMedia('(pointer: coarse)').matches ? 'low' : 'high');
const quality = QUALITIES[qualityName] ?? QUALITIES.high!;
/** `?training=fast`: the ultimate charges almost at once (tests, trying every R quickly). */
const fastTraining = params.get('training') === 'fast';
/** `?timescale=0.1`: slow motion (sim + effects) for screenshots of short effects; see timescale.ts. */
const timescale = parseTimescale(params.get('timescale'));

const TUNING = {
  turnSpeed: 1.8,
  pitch: 0.62,
  fovDeg: 34,
  zoom: { min: 7, max: 24, start: 14 },
  /** Ultimate trickle multiplier in training (fast mode for tests). */
  ultRate: { normal: 15, fast: 2000 },
  swingSeconds: 0.32,
  poseHz: 12,
  boilHz: 6,
  maxDpr: 2,
  /** How long a hit fighter stays drawn in flash white, and a landed blow marks the ground. */
  flashSeconds: 0.1,
  hitMarkSeconds: 0.16,
  hitMarkRadius: 0.5,
  /** Floating damage numbers. */
  dmgSeconds: 0.8,
  dmgRise: 40,
  /** Projectiles fly this high above the ground. */
  shotHeight: 0.9,
  heroEye: 0.9,
  /** Blink / right-click hop trail: ground rings along the path. */
  blinkTrail: { seconds: 0.35, spacing: 1, radius: 0.55 },
} as const;

const canvas = document.getElementById('view') as HTMLCanvasElement;
const terrain = generateWorld(seed);
const map = mapFromTerrain(terrain);
const world = createWildTraining(map, fastTraining ? TUNING.ultRate.fast : TUNING.ultRate.normal);
const PLAYER = 'p1';
const groundH = (x: number, y: number) => heightAt(terrain, x, y);

// ---- DOM: plate, skill bar, hp
const plate = document.createElement('div');
plate.className = 'plate';
plate.innerHTML = `<h1>訓練場 P1</h1>
<div class="keys">WASD 走 · 滑鼠瞄準 · 左鍵 / Q / E / R / 空白鍵 · 1–4 換職業<br>← → 或右鍵拖曳轉視角 · 滾輪縮放<br>右鍵 + WASD 閃避跳躍</div>
<div class="row" id="classes"></div>
<div class="row"><button id="fold">收起</button></div>
<div class="stats" id="stats"></div>`;
document.body.appendChild(plate);
const statsEl = plate.querySelector('#stats') as HTMLDivElement;
(plate.querySelector('#fold') as HTMLButtonElement).addEventListener('click', (e) => {
  plate.classList.toggle('min');
  (e.currentTarget as HTMLButtonElement).textContent = plate.classList.contains('min') ? '展開' : '收起';
});
const classRow = plate.querySelector('#classes') as HTMLDivElement;
const classButtons = CLASS_IDS.map((id, i) => {
  const b = document.createElement('button');
  b.textContent = `${i + 1} ${CLASS_INFO[id].name}`;
  b.addEventListener('click', () => pickClass(id));
  classRow.appendChild(b);
  return b;
});

const SLOTS: Array<{ slot: SkillSlot | 'dash'; key: string }> = [
  { slot: 'basic', key: '左鍵' },
  { slot: 'q', key: 'Q' },
  { slot: 'e', key: 'E' },
  { slot: 'r', key: 'R' },
  { slot: 'dash', key: '空白' },
];
const bar = document.createElement('div');
bar.className = 'skillbar';
const slotEls = SLOTS.map(({ key }) => {
  const el = document.createElement('div');
  el.className = 'slot';
  el.innerHTML = `<div class="key">${key}</div><div class="name"></div><div class="cd"></div>`;
  bar.appendChild(el);
  return {
    el,
    name: el.querySelector('.name') as HTMLDivElement,
    cd: el.querySelector('.cd') as HTMLDivElement,
  };
});
document.body.appendChild(bar);
const hpBar = document.createElement('div');
hpBar.className = 'hp';
hpBar.innerHTML = '<i></i>';
document.body.appendChild(hpBar);
const hpFill = hpBar.firstElementChild as HTMLElement;

const hex = (n: number): [number, number, number] => [
  ((n >> 16) & 255) / 255,
  ((n >> 8) & 255) / 255,
  (n & 255) / 255,
];

function pickClass(id: ClassId): void {
  setClass(world, PLAYER, id, true);
  classButtons.forEach((b, i) => b.setAttribute('aria-pressed', String(CLASS_IDS[i] === id)));
  const info = CLASS_INFO[id];
  const names = [info.basic, info.q, info.e, info.r, info.dash];
  slotEls.forEach((s, i) => (s.name.textContent = names[i]!.name));
}
{
  const c = findFighter(world, PLAYER)!.classId;
  pickClass(isClassId(c) ? c : DEFAULT_CLASS);
}

let renderer: PencilRenderer;
try {
  renderer = new PencilRenderer(canvas, terrain, quality);
} catch (e) {
  plate.innerHTML = `<h1>無法啟動</h1><div>這個瀏覽器不支援 WebGL2，或 shader 編譯失敗：<br>${String(e)}</div>`;
  throw e;
}

function resize(): void {
  const dpr = Math.min(window.devicePixelRatio || 1, TUNING.maxDpr);
  const w = Math.round(canvas.clientWidth * dpr);
  const h = Math.round(canvas.clientHeight * dpr);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
}
window.addEventListener('resize', resize);
resize();

// ---- input
const keys = new Set<string>();
let mouseDown = false;
let mouse = { x: window.innerWidth / 2, y: window.innerHeight / 3 };
let camYaw = 0.6;
let zoom: number = TUNING.zoom.start;
let turnDrag: { x: number } | null = null;
let evadePending = false;
window.addEventListener('keydown', (e) => {
  keys.add(e.code);
  const n = Number(e.key);
  if (n >= 1 && n <= CLASS_IDS.length) pickClass(CLASS_IDS[n - 1]!);
  if (e.code === 'Space') e.preventDefault();
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => {
  keys.clear();
  mouseDown = false;
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('wheel', (e) => {
  zoom = Math.min(TUNING.zoom.max, Math.max(TUNING.zoom.min, zoom * (e.deltaY > 0 ? 1.1 : 0.9)));
});
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  mouse = { x: e.clientX, y: e.clientY };
  if (e.button === 0) mouseDown = true;
  if (e.button === 2) {
    turnDrag = { x: e.clientX };
    evadePending = true; // right click + a WASD direction = a short hop (dragging still turns the camera)
  }
});
canvas.addEventListener('pointermove', (e) => {
  if (turnDrag) {
    camYaw -= (e.clientX - turnDrag.x) * 0.008;
    turnDrag.x = e.clientX;
  } else mouse = { x: e.clientX, y: e.clientY };
});
const release = (e: PointerEvent) => {
  if (e.button === 0) mouseDown = false;
  if (e.button === 2) turnDrag = null;
};
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', () => {
  mouseDown = false;
  turnDrag = null;
});

// ---- state for drawing
let seq = 0;
let aim = { angle: 0, dist: 0, x: 0, y: 0 };
const flashUntil = new Map<string, number>();
const hitMarks: Array<{ x: number; y: number; until: number }> = [];
let swingUntil = -1;
let walkDist = 0;
let walkPose = 0;
let poseClock = 0;
/** Skills started, by `class.slot`, plus other totals — read by the e2e tests. */
const casts: Record<string, number> = {};
const blinkTrails: BlinkTrail[] = [];
/** Arrow rains still falling or with arrows stuck in the ground (the sim drops a zone once it fires). */
const rainZones: RainZone[] = [];
const rainDrawn = { arrows: 0 };
/** Frames in which a piercing shot was drawn as a flying arrow (read by the e2e hook). */
const flyingDrawn = { frames: 0 };
let trailRingsDrawn = 0;
const totals = { attacks: 0, slashes: 0, dashes: 0, hits: 0, zones: 0, blinks: 0 };
/** Where the still dummy is on screen, CSS px (tests aim at it). */
let dummyScreen: { x: number; y: number } | null = null;

function buildInput(): PlayerInput {
  seq += 1;
  const evade = evadePending;
  evadePending = false;
  return {
    ...NO_INPUT,
    seq,
    up: keys.has('KeyW'),
    down: keys.has('KeyS'),
    left: keys.has('KeyA'),
    right: keys.has('KeyD'),
    viewYaw: camYaw,
    aimAngle: aim.angle,
    aimDist: aim.dist,
    attack: mouseDown,
    skill: keys.has('KeyQ'),
    ability: keys.has('KeyE'),
    ult: keys.has('KeyR'),
    dash: keys.has('Space'),
    evade,
  };
}

function onEvent(e: CombatEvent, t: number): void {
  const me = findFighter(world, PLAYER)!;
  switch (e.type) {
    case 'cast':
      if (e.fighterId === PLAYER) {
        const k = `${me.classId}.${e.slot ?? '?'}`;
        casts[k] = (casts[k] ?? 0) + 1;
        swingUntil = t + TUNING.swingSeconds;
      }
      break;
    case 'attack':
      if (e.fighterId === PLAYER) {
        totals.attacks += 1;
        casts[`${me.classId}.basic`] = (casts[`${me.classId}.basic`] ?? 0) + 1;
        swingUntil = t + TUNING.swingSeconds;
      }
      break;
    case 'slash':
      if (e.fighterId === PLAYER) {
        totals.slashes += 1;
        if (e.skill === kitOf(me).basic.id) {
          casts[`${me.classId}.basic`] = (casts[`${me.classId}.basic`] ?? 0) + 1;
          swingUntil = t + TUNING.swingSeconds;
        }
      }
      break;
    case 'dash':
      if (e.fighterId === PLAYER) totals.dashes += 1;
      break;
    case 'blink':
      totals.blinks += 1;
      blinkTrails.push({ fromX: e.fromX, fromY: e.fromY, toX: e.toX, toY: e.toY, bornAt: t });
      break;
    case 'zone':
      totals.zones += 1;
      if (e.skill === 'ranger.rain')
        rainZones.push({ id: e.zoneId, x: e.x, y: e.y, radius: e.radius, at: e.at });
      break;
    case 'hit': {
      totals.hits += 1;
      flashUntil.set(e.targetId, t + TUNING.flashSeconds);
      hitMarks.push({ x: e.x, y: e.y, until: t + TUNING.hitMarkSeconds });
      spawnDamage(e.x, e.y, e.damage);
      break;
    }
    default:
      break;
  }
}

// ---- damage numbers (DOM, projected each frame)
const dmgs: Array<{ el: HTMLDivElement; x: number; y: number; born: number }> = [];
function spawnDamage(x: number, y: number, dmg: number): void {
  const el = document.createElement('div');
  el.className = 'dmg';
  el.textContent = String(Math.round(dmg));
  document.body.appendChild(el);
  dmgs.push({ el, x, y, born: gameClock });
}

// ---- loop
const stepper = createFixedStepper(SIM_DT);
// Two clocks: wall time drives the camera keys, the fps readout and adaptive resolution; game time (wall time
// times `timescale`) drives the sim and every effect, so slow motion slows both and nothing else.
const wallNow = () => performance.now() / 1000;
let lastWall = wallNow();
let gameClock = 0;
let frames = 0;
let fps = 0;
let fpsFrames = 0;
let fpsClock = 0;
let paperOffset: [number, number] = [0, 0];
let lastCam: ReturnType<typeof orbitCamera> | null = null;
let lastTarget: [number, number, number] = [0, 0, 0];

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

function frame(): void {
  const wallT = wallNow();
  const wdt = wallT - lastWall;
  lastWall = wallT;
  const dt = wdt * timescale;
  gameClock += dt;
  const t = gameClock;
  resize();
  if (keys.has('ArrowLeft')) camYaw += TUNING.turnSpeed * Math.min(wdt, 0.05);
  if (keys.has('ArrowRight')) camYaw -= TUNING.turnSpeed * Math.min(wdt, 0.05);

  const alpha = stepper.advance(dt, (step) => {
    stepWorld(world, { [PLAYER]: buildInput() }, step, map);
    for (const e of world.events) onEvent(e, t);
  });

  const me = findFighter(world, PLAYER)!;
  const px = lerp(me.prevX, me.x, alpha);
  const py = lerp(me.prevY, me.y, alpha);
  const ph = groundH(px, py);

  // camera first, then aim from it (so the aim never lags a frame behind the view)
  const target: [number, number, number] = [px, ph + TUNING.heroEye, py];
  const cam = orbitCamera(target, camYaw, TUNING.pitch, zoom, TUNING.fovDeg);
  if (lastCam) {
    const a = project(lastTarget, lastCam, canvas.width, canvas.height);
    const b = project(lastTarget, cam, canvas.width, canvas.height);
    if (a && b) paperOffset = [paperOffset[0] - (b[0] - a[0]), paperOffset[1] + (b[1] - a[1])];
  }
  lastCam = cam;
  lastTarget = target;
  const dpr = canvas.width / Math.max(1, canvas.clientWidth);
  const ray = screenRay(cam, canvas.width, canvas.height, mouse.x * dpr, mouse.y * dpr);
  const hit = groundHit(ray.o, ray.d, groundH);
  // Aim at a body under the cursor, else at the ground point (the sim is flat, so that is the 2D target).
  const others = world.fighters.filter((f) => f.id !== PLAYER && f.alive);
  const picked = pickBody(
    ray.o,
    ray.d,
    others.map((f) => ({ x: f.x, y: f.y, h: groundH(f.x, f.y) })),
  );
  const tgt = picked >= 0 ? others[picked]! : hit;
  if (tgt) {
    aim = {
      angle: Math.atan2(tgt.y - me.y, tgt.x - me.x),
      dist: Math.hypot(tgt.x - me.x, tgt.y - me.y),
      x: tgt.x,
      y: tgt.y,
    };
  }

  // walk poses on twos
  walkDist += Math.hypot(me.x - me.prevX, me.y - me.prevY) * (dt / SIM_DT);
  poseClock += dt;
  if (poseClock >= 1 / TUNING.poseHz) {
    poseClock = 0;
    const moving = Math.hypot(me.vx, me.vy) > 0.2;
    walkPose = moving ? walkDist * 2.4 : walkPose * 0.5;
  }
  const swing = swingUntil > t ? 1 - (swingUntil - t) / TUNING.swingSeconds : 0;
  const wt = world.time;

  const actors: NonNullable<FrameInput['actors']> = [];
  for (const f of world.fighters) {
    if (f.id === PLAYER || !f.alive || f.kind === 'player') continue;
    const x = lerp(f.prevX, f.x, alpha);
    const y = lerp(f.prevY, f.y, alpha);
    actors.push({
      x,
      y,
      h: groundH(x, y),
      yaw: Math.atan2(Math.cos(f.facing), Math.sin(f.facing)),
      kind: f.kind === 'turret' ? 'turret' : 'dummy',
      flash: (flashUntil.get(f.id) ?? -1) > t,
    });
  }
  const shots: NonNullable<FrameInput['shots']> = [];
  const flying: NonNullable<FrameInput['flying']> = [];
  for (const p of world.projectiles) {
    const x = lerp(p.prevX, p.x, alpha);
    const y = lerp(p.prevY, p.y, alpha);
    const h = groundH(x, y) + TUNING.shotHeight;
    if (isFlyingArrow(p)) {
      const a = flyingArrow(p, x, y);
      if (flying.length < LIMITS.flying) flying.push({ x: a.x, y: a.y, h, dx: a.dx, dy: a.dy, r: a.r });
      flyingDrawn.frames += 1;
    } else shots.push({ x, y, h, r: Math.max(0.08, p.radius) });
  }
  const arrows: NonNullable<FrameInput['arrows']> = [];
  for (let i = rainZones.length - 1; i >= 0; i--) {
    const z = rainZones[i]!;
    if (wt > z.at + RAIN.stickSeconds) {
      rainZones.splice(i, 1);
      continue;
    }
    for (const a of rainArrows(z, wt)) {
      if (arrows.length >= LIMITS.arrows) break; // the shader draws at most LIMITS.arrows
      arrows.push({ x: a.x, y: a.y, h: groundH(a.x, a.y) + a.h, r: a.r, colour: a.colour });
      rainDrawn.arrows += 1;
    }
  }
  const marks: NonNullable<FrameInput['marks']> = [];
  for (const z of world.zones ?? []) marks.push({ x: z.x, y: z.y, r: z.radius, kind: 'telegraph' });
  for (const f of world.fighters) {
    if (!f.cast?.slot || f.cast.slot === 'basic') continue;
    const sk = kitOf(f)[f.cast.slot];
    if (sk && sk.kind === 'circle') marks.push({ x: f.x, y: f.y, r: sk.radius, kind: 'telegraph' });
  }
  for (let i = hitMarks.length - 1; i >= 0; i--) {
    const m = hitMarks[i]!;
    if (m.until < t) hitMarks.splice(i, 1);
    else marks.push({ x: m.x, y: m.y, r: TUNING.hitMarkRadius, kind: 'flash' });
  }

  for (let i = blinkTrails.length - 1; i >= 0; i--) {
    const tr = blinkTrails[i]!;
    if (t - tr.bornAt >= TUNING.blinkTrail.seconds) blinkTrails.splice(i, 1);
    else
      for (const m of trailMarks(tr, t, TUNING.blinkTrail)) {
        if (marks.length >= LIMITS.marks) break; // the shader draws at most LIMITS.marks; count only what is sent
        marks.push({ ...m, kind: 'flash' });
        trailRingsDrawn += 1;
      }
  }

  const info = CLASS_INFO[me.classId as ClassId] ?? CLASS_INFO.knight;
  renderer.render({
    camera: cam,
    hero: {
      x: px,
      y: py,
      h: ph,
      yaw: Math.atan2(Math.cos(me.facing), Math.sin(me.facing)),
      walk: walkPose,
      swing,
    },
    boil: Math.floor(t * TUNING.boilHz),
    time: t,
    paperOffset,
    palette: PALETTES[0]!,
    actors,
    shots,
    arrows,
    flying,
    marks,
    heroFlash: (flashUntil.get(PLAYER) ?? -1) > t,
    mats: { 24: hex(info.color), 28: hex(info.accent) },
  });
  renderer.adapt(Math.min(wdt, 0.1));

  // HUD
  const kit = kitOf(me);
  const readyAt = [me.attackReadyAt, me.skillReadyAt, me.abilityReadyAt, -1, me.dashReadyAt];
  const cds = [kit.basic.cooldown, kit.q?.cooldown ?? 1, kit.e?.cooldown ?? 1, 1, kit.dash.cooldown];
  slotEls.forEach((s, i) => {
    let left = i === 3 ? 1 - me.ult / ULT.max : Math.max(0, (readyAt[i]! - wt) / Math.max(0.01, cds[i]!));
    left = Math.min(1, Math.max(0, left));
    s.cd.style.height = `${left * 100}%`;
    s.el.classList.toggle('ready', left === 0);
  });
  const still = findFighter(world, 'dummy-still');
  if (still) {
    const s = project([still.x, groundH(still.x, still.y) + 0.9, still.y], cam, canvas.width, canvas.height);
    dummyScreen = s ? { x: s[0] / dpr, y: s[1] / dpr } : null;
  }
  hpFill.style.width = `${(me.hp / me.maxHp) * 100}%`;
  for (let i = dmgs.length - 1; i >= 0; i--) {
    const d = dmgs[i]!;
    const age = t - d.born;
    if (age > TUNING.dmgSeconds) {
      d.el.remove();
      dmgs.splice(i, 1);
      continue;
    }
    const s = project([d.x, groundH(d.x, d.y) + 1.8, d.y], cam, canvas.width, canvas.height);
    if (!s) continue;
    d.el.style.left = `${s[0] / dpr}px`;
    d.el.style.top = `${s[1] / dpr - (age / TUNING.dmgSeconds) * TUNING.dmgRise}px`;
    d.el.style.opacity = String(1 - age / TUNING.dmgSeconds);
  }

  frames += 1;
  fpsFrames += 1;
  fpsClock += wdt;
  if (fpsClock >= 0.5) {
    fps = fpsFrames / fpsClock;
    fpsFrames = 0;
    fpsClock = 0;
    statsEl.textContent = `${fps.toFixed(0)} fps · 解析度 ${Math.round(renderer.scale * 100)}% · ${quality.name} · 種子 ${seed}`;
  }
  requestAnimationFrame(frame);
}

// In-game report form (bug / feature → GitHub issue → dstack). Opening it releases held keys and the mouse.
mountReport({
  page: 'play',
  onOpen: () => {
    keys.clear();
    mouseDown = false;
    turnDrag = null;
  },
  gameState: () => {
    const me = findFighter(world, PLAYER)!;
    return {
      seed,
      quality: quality.name,
      classId: me.classId,
      x: Number(me.x.toFixed(2)),
      y: Number(me.y.toFixed(2)),
      hp: Math.round(me.hp),
      alive: me.alive,
      simTime: Number(world.time.toFixed(2)),
      fps: Math.round(fps),
      renderScale: Number(renderer.scale.toFixed(2)),
      camYaw: Number(camYaw.toFixed(2)),
      zoom: Number(zoom.toFixed(1)),
    };
  },
});

// Read-only hook for the e2e tests.
(window as unknown as { __play: unknown }).__play = {
  state: () => {
    const me = findFighter(world, PLAYER)!;
    return {
      frames,
      fps,
      timescale,
      time: world.time,
      classId: me.classId,
      hero: { x: me.x, y: me.y, hp: me.hp, ult: me.ult, alive: me.alive },
      aim,
      casts: { ...casts },
      totals: { ...totals },
      trailRingsDrawn,
      rainArrowsDrawn: rainDrawn.arrows,
      flyingArrowFrames: flyingDrawn.frames,
      dummyScreen,
      dummies: world.fighters
        .filter((f) => f.kind === 'dummy')
        .map((f) => ({ id: f.id, x: f.x, y: f.y, hp: f.hp, maxHp: f.maxHp })),
    };
  },
};

requestAnimationFrame(frame);
