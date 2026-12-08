// P0 prototype page: a hand-drawn patch of generated land and a knight, drawn entirely by shaders.
// WASD walk (camera-relative), Q / E or right-drag turn the view, wheel zoom, click to swing, 1–3 palettes.
// Phones: drag on the left half to walk, on the right half to turn; tap the right half to swing.

import './proto.css';
import { moveDirection, orbitCamera, project } from './camera';
import { PALETTES, PencilRenderer, QUALITIES } from './renderer';
import { generateWorld, heightAt, walkable } from './world';

const params = new URLSearchParams(location.search);
const seed = Number(params.get('seed') ?? 2026) || 2026;
const qualityName = params.get('quality') ?? (matchMedia('(pointer: coarse)').matches ? 'low' : 'high');
const quality = QUALITIES[qualityName] ?? QUALITIES.high!;

const TUNING = {
  walkSpeed: 5.6,
  turnSpeed: 1.8,
  pitch: 0.62,
  fovDeg: 34,
  zoom: { min: 6, max: 26, start: 15 },
  swingSeconds: 0.32,
  /** Poses step on twos: the walk cycle advances 12 times a second. */
  poseHz: 12,
  /** Strokes re-lay this often. */
  boilHz: 6,
  maxDpr: 2,
} as const;

const canvas = document.getElementById('view') as HTMLCanvasElement;
const world = generateWorld(seed);

const plate = document.createElement('div');
plate.className = 'plate';
plate.innerHTML = `<h1>手繪原型 P0</h1>
<div class="keys">WASD 走路 · Q / E 或右鍵拖曳轉視角 · 滾輪縮放 · 左鍵揮劍<br>手機：左半邊拖曳走路、右半邊拖曳轉視角、點一下揮劍</div>
<div class="row" id="pal"></div>
<div class="row"><button id="newworld">換一個世界</button><button id="fold">收起</button></div>
<div class="stats" id="stats"></div>`;
document.body.appendChild(plate);
const statsEl = plate.querySelector('#stats') as HTMLDivElement;

let paletteIndex = Number(params.get('palette') ?? 0) % PALETTES.length;
const palRow = plate.querySelector('#pal') as HTMLDivElement;
const palButtons = PALETTES.map((p, i) => {
  const b = document.createElement('button');
  b.textContent = `${i + 1} ${p.name}`;
  b.addEventListener('click', () => setPalette(i));
  palRow.appendChild(b);
  return b;
});
function setPalette(i: number): void {
  paletteIndex = i;
  palButtons.forEach((b, k) => b.setAttribute('aria-pressed', String(k === i)));
}
setPalette(paletteIndex);
(plate.querySelector('#fold') as HTMLButtonElement).addEventListener('click', (e) => {
  plate.classList.toggle('min');
  (e.currentTarget as HTMLButtonElement).textContent = plate.classList.contains('min') ? '展開' : '收起';
});
(plate.querySelector('#newworld') as HTMLButtonElement).addEventListener('click', () => {
  const p = new URLSearchParams(location.search);
  p.set('seed', String((seed * 48271 + 11) % 2147483647));
  p.set('palette', String(paletteIndex));
  location.search = p.toString();
});

let renderer: PencilRenderer;
try {
  renderer = new PencilRenderer(canvas, world, quality);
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

// ---- state
const hero = { x: world.spawn.x, y: world.spawn.y, yaw: 0, walk: 0, swingUntil: -1 };
let camYaw = 0.6;
let zoom: number = TUNING.zoom.start;
const keys = new Set<string>();
let walkClock = 0;
let distWalked = 0;
let frames = 0;
let fps = 0;
let paperOffset: [number, number] = [0, 0];
let statsWanted = false;
let lastStats: ReturnType<PencilRenderer['readStats']> | null = null;
/** Counts stats readings, so a test can wait for a fresh one. */
let statsSerial = 0;

// ---- input
window.addEventListener('keydown', (e) => {
  keys.add(e.code);
  const n = Number(e.key);
  if (n >= 1 && n <= PALETTES.length) setPalette(n - 1);
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('wheel', (e) => {
  zoom = Math.min(TUNING.zoom.max, Math.max(TUNING.zoom.min, zoom * (e.deltaY > 0 ? 1.1 : 0.9)));
});

const now = () => performance.now() / 1000;
let swings = 0;
const swing = () => {
  if (now() > hero.swingUntil) {
    hero.swingUntil = now() + TUNING.swingSeconds;
    swings += 1;
  }
};

interface Drag {
  id: number;
  kind: 'walk' | 'turn' | 'mouse-turn';
  x0: number;
  y0: number;
  x: number;
  y: number;
  moved: boolean;
}
const drags = new Map<number, Drag>();
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  if (e.pointerType === 'mouse') {
    if (e.button === 0) swing();
    if (e.button === 2)
      drags.set(e.pointerId, {
        id: e.pointerId,
        kind: 'mouse-turn',
        x0: e.clientX,
        y0: e.clientY,
        x: e.clientX,
        y: e.clientY,
        moved: false,
      });
    return;
  }
  const kind = e.clientX < window.innerWidth / 2 ? 'walk' : 'turn';
  drags.set(e.pointerId, {
    id: e.pointerId,
    kind,
    x0: e.clientX,
    y0: e.clientY,
    x: e.clientX,
    y: e.clientY,
    moved: false,
  });
});
canvas.addEventListener('pointermove', (e) => {
  const d = drags.get(e.pointerId);
  if (!d) return;
  if (d.kind !== 'walk') camYaw -= (e.clientX - d.x) * 0.008;
  d.x = e.clientX;
  d.y = e.clientY;
  if (Math.hypot(d.x - d.x0, d.y - d.y0) > 10) d.moved = true;
});
const endDrag = (e: PointerEvent) => {
  const d = drags.get(e.pointerId);
  if (d && d.kind === 'turn' && !d.moved) swing();
  drags.delete(e.pointerId);
};
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);

function walkInput(): { x: number; y: number } {
  for (const d of drags.values()) {
    if (d.kind !== 'walk') continue;
    const dx = d.x - d.x0;
    const dy = d.y - d.y0;
    if (Math.hypot(dx, dy) < 12) return { x: 0, y: 0 };
    // stick: up on screen = away from the camera
    const a = Math.atan2(dx, -dy);
    const fwd = moveDirection({ up: true, down: false, left: false, right: false }, camYaw);
    const rgt = moveDirection({ up: false, down: false, left: false, right: true }, camYaw);
    return { x: fwd.x * Math.cos(a) + rgt.x * Math.sin(a), y: fwd.y * Math.cos(a) + rgt.y * Math.sin(a) };
  }
  return moveDirection(
    { up: keys.has('KeyW'), down: keys.has('KeyS'), left: keys.has('KeyA'), right: keys.has('KeyD') },
    camYaw,
  );
}

// ---- loop
let last = now();
let fpsClock = 0;
let fpsFrames = 0;
function frame(): void {
  const t = now();
  const dt = Math.min(0.05, t - last);
  last = t;
  resize();

  if (keys.has('KeyQ')) camYaw += TUNING.turnSpeed * dt;
  if (keys.has('KeyE')) camYaw -= TUNING.turnSpeed * dt;

  const dir = walkInput();
  if (dir.x !== 0 || dir.y !== 0) {
    const step = TUNING.walkSpeed * dt;
    const nx = hero.x + dir.x * step;
    const ny = hero.y + dir.y * step;
    // slide along whatever blocks the way
    if (walkable(world, nx, ny)) {
      hero.x = nx;
      hero.y = ny;
    } else if (walkable(world, nx, hero.y)) hero.x = nx;
    else if (walkable(world, hero.x, ny)) hero.y = ny;
    hero.yaw = Math.atan2(dir.x, dir.y);
    distWalked += step;
  }
  // poses step on twos
  walkClock += dt;
  if (walkClock >= 1 / TUNING.poseHz) {
    walkClock = 0;
    hero.walk = dir.x !== 0 || dir.y !== 0 ? distWalked * 2.4 : hero.walk * 0.5;
  }
  const h = heightAt(world, hero.x, hero.y);
  const swingK = hero.swingUntil > t ? 1 - (hero.swingUntil - t) / TUNING.swingSeconds : 0;

  const target: [number, number, number] = [hero.x, h + 0.9, hero.y];
  const prevCam = lastCam;
  const cam = orbitCamera(target, camYaw, TUNING.pitch, zoom, TUNING.fovDeg);
  // Keep strokes stuck to the world: shift the paper by how far a point near the centre slid on screen.
  if (prevCam) {
    const a = project(lastTarget, prevCam, canvas.width, canvas.height);
    const b = project(lastTarget, cam, canvas.width, canvas.height);
    if (a && b) paperOffset = [paperOffset[0] - (b[0] - a[0]), paperOffset[1] + (b[1] - a[1])];
  }
  lastCam = cam;
  lastTarget = target;

  renderer.render({
    camera: cam,
    hero: {
      x: hero.x,
      y: hero.y,
      h,
      yaw: hero.yaw,
      walk: hero.walk,
      swing: swingK,
    },
    boil: Math.floor(t * TUNING.boilHz),
    time: t,
    paperOffset,
    palette: PALETTES[paletteIndex]!,
  });
  if (statsWanted) {
    lastStats = renderer.readStats();
    statsSerial += 1;
    statsWanted = false;
  }
  renderer.adapt(dt);

  frames += 1;
  fpsFrames += 1;
  fpsClock += dt;
  if (fpsClock >= 0.5) {
    fps = fpsFrames / fpsClock;
    fpsFrames = 0;
    fpsClock = 0;
    statsEl.textContent = `${fps.toFixed(0)} fps · 解析度 ${Math.round(renderer.scale * 100)}% · ${quality.name} · 種子 ${seed}`;
  }
  requestAnimationFrame(frame);
}
let lastCam: ReturnType<typeof orbitCamera> | null = null;
let lastTarget: [number, number, number] = [0, 0, 0];

// Read-only hook for the e2e tests.
(window as unknown as { __proto: unknown }).__proto = {
  state: () => ({
    frames,
    fps,
    scale: renderer.scale,
    quality: quality.name,
    seed,
    palette: paletteIndex,
    hero: { x: hero.x, y: hero.y, h: heightAt(world, hero.x, hero.y), swinging: hero.swingUntil > now() },
    swings,
    stats: lastStats,
    statsSerial,
  }),
  requestStats: () => {
    statsWanted = true;
  },
};

requestAnimationFrame(frame);
