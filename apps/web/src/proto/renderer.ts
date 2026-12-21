// WebGL2 renderer for the P0 prototype: the world pass into two RGBA8 targets at an adaptive resolution,
// then the full-resolution pencil composite. No libraries.

import { COMPOSITE_FS, FULLSCREEN_VS, WORLD_FS } from './shaders';
import { WORLD, worldTextures, type World } from './world';

export interface Palette {
  name: string;
  paper: [number, number, number];
  inkScene: [number, number, number];
  inkHero: [number, number, number];
  shadeTint: [number, number, number];
  highlight: [number, number, number] | null;
  /** Indexed by material id: ground 1–9 (world.ts MAT), props 16–22, hero 24–28, effects 29–33. */
  mats: Record<number, [number, number, number]>;
}

const BASE_MATS: Palette['mats'] = {
  // ground
  1: [0.45, 0.66, 0.3],
  2: [0.74, 0.69, 0.36],
  3: [0.56, 0.56, 0.62],
  4: [0.88, 0.77, 0.52],
  5: [0.35, 0.55, 0.8],
  6: [0.8, 0.86, 0.96],
  7: [0.72, 0.56, 0.38],
  8: [0.3, 0.5, 0.26],
  9: [0.56, 0.72, 0.32],
  // props
  16: [0.52, 0.34, 0.2],
  17: [0.32, 0.56, 0.28],
  18: [0.52, 0.52, 0.58],
  19: [0.3, 0.52, 0.26],
  20: [0.2, 0.44, 0.32],
  21: [0.93, 0.55, 0.62],
  22: [0.7, 0.67, 0.6],
  // hero
  24: [0.82, 0.2, 0.18],
  25: [0.62, 0.67, 0.76],
  26: [0.93, 0.73, 0.58],
  27: [0.42, 0.29, 0.2],
  28: [0.88, 0.67, 0.14],
  // effects and training props
  29: [1.0, 0.98, 0.92],
  30: [0.9, 0.42, 0.32],
  31: [0.3, 0.16, 0.12],
  32: [0.86, 0.74, 0.42],
  33: [0.98, 0.78, 0.2],
  // arrow-rain rainbow (red, orange, yellow, green, blue, purple): see ARROW_MAT_BASE
  34: [0.9, 0.15, 0.18],
  35: [0.98, 0.5, 0.1],
  36: [0.98, 0.84, 0.1],
  37: [0.25, 0.75, 0.3],
  38: [0.2, 0.45, 0.92],
  39: [0.62, 0.3, 0.85],
};

/** Material ids of the arrow-rain colours: arrow colour index `c` uses `ARROW_MAT_BASE + c % ARROW_COLOURS`. */
export const ARROW_MAT_BASE = 34;
export const ARROW_COLOURS = 6;

/** Three looks to choose from (P0 asks which one to keep). */
export const PALETTES: Palette[] = [
  {
    name: '奶油紙・暖色鉛筆',
    paper: [0.965, 0.935, 0.85],
    inkScene: [0.42, 0.27, 0.15],
    inkHero: [0.12, 0.09, 0.1],
    shadeTint: [0.3, 0.27, 0.55],
    highlight: null,
    mats: BASE_MATS,
  },
  {
    name: '灰白紙・冷色鉛筆',
    paper: [0.93, 0.94, 0.95],
    inkScene: [0.2, 0.25, 0.36],
    inkHero: [0.08, 0.09, 0.14],
    shadeTint: [0.22, 0.28, 0.5],
    highlight: null,
    mats: {
      ...BASE_MATS,
      1: [0.42, 0.62, 0.48],
      2: [0.66, 0.68, 0.5],
      4: [0.82, 0.78, 0.62],
      5: [0.32, 0.5, 0.78],
      17: [0.28, 0.5, 0.42],
      24: [0.72, 0.22, 0.3],
    },
  },
  {
    name: '牛皮紙・濃色＋白鉛筆',
    paper: [0.79, 0.67, 0.5],
    inkScene: [0.22, 0.13, 0.08],
    inkHero: [0.1, 0.06, 0.05],
    shadeTint: [0.2, 0.16, 0.32],
    highlight: [0.98, 0.96, 0.9],
    mats: {
      ...BASE_MATS,
      1: [0.32, 0.52, 0.22],
      2: [0.6, 0.52, 0.22],
      5: [0.22, 0.42, 0.66],
      17: [0.2, 0.42, 0.2],
      24: [0.7, 0.12, 0.1],
    },
  },
];

export interface Camera {
  pos: [number, number, number];
  right: [number, number, number];
  up: [number, number, number];
  fwd: [number, number, number];
  tanHalfFov: number;
}

export interface FrameInput {
  camera: Camera;
  hero: { x: number; y: number; h: number; yaw: number; walk: number; swing: number };
  boil: number;
  time: number;
  paperOffset: [number, number];
  palette: Palette;
  /** P1 extras (all optional, so the P0 page draws as before). */
  actors?: Array<{ x: number; y: number; h: number; yaw: number; kind: 'dummy' | 'turret'; flash: boolean }>;
  shots?: Array<{ x: number; y: number; h: number; r: number }>;
  /** Arrow-rain arrows, point down: `h` is the tip height, `r` the scale (length is 14 r). */
  arrows?: Array<{ x: number; y: number; h: number; r: number; colour: number }>;
  /** Piercing shots in flight: arrow tip, unit heading on the ground, scale (length is 14 r). */
  flying?: Array<{ x: number; y: number; h: number; dx: number; dy: number; r: number }>;
  marks?: Array<{ x: number; y: number; r: number; kind: 'telegraph' | 'flash' }>;
  heroFlash?: boolean;
  /** Per-frame material colour overrides (the hero's class colours). */
  mats?: Palette['mats'];
}

export const LIMITS = { actors: 8, shots: 16, arrows: 16, flying: 4, marks: 8 } as const;

export interface Quality {
  name: string;
  steps: number;
  shadows: boolean;
  /** Render scale bounds (fraction of canvas pixels per side). */
  minScale: number;
  maxScale: number;
}

export const QUALITIES: Record<string, Quality> = {
  high: { name: 'high', steps: 140, shadows: true, minScale: 0.45, maxScale: 1 },
  low: { name: 'low', steps: 72, shadows: false, minScale: 0.3, maxScale: 0.6 },
  // CI: software WebGL is very slow — tiny targets, few steps.
  test: { name: 'test', steps: 40, shadows: false, minScale: 0.2, maxScale: 0.2 },
};

function compile(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const s = gl.createShader(type)!;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    throw new Error(`shader compile failed: ${gl.getShaderInfoLog(s) ?? ''}`);
  }
  return s;
}

function program(gl: WebGL2RenderingContext, fs: string): WebGLProgram {
  const p = gl.createProgram()!;
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, FULLSCREEN_VS));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    throw new Error(`program link failed: ${gl.getProgramInfoLog(p) ?? ''}`);
  }
  return p;
}

export class PencilRenderer {
  readonly gl: WebGL2RenderingContext;
  private readonly worldProg: WebGLProgram;
  private readonly compProg: WebGLProgram;
  private readonly heightTex: WebGLTexture;
  private readonly tilesTex: WebGLTexture;
  private fbo: WebGLFramebuffer | null = null;
  private targets: WebGLTexture[] = [];
  private targetSize = [0, 0];
  private readonly loc = new Map<string, WebGLUniformLocation | null>();
  /** Fraction of canvas pixels per side the world pass renders at. */
  scale: number;
  private frameTimes: number[] = [];

  constructor(
    readonly canvas: HTMLCanvasElement,
    private readonly world: World,
    public quality: Quality,
  ) {
    const gl = canvas.getContext('webgl2', { antialias: false, preserveDrawingBuffer: false });
    if (!gl) throw new Error('WebGL2 is not available');
    this.gl = gl;
    this.worldProg = program(gl, WORLD_FS);
    this.compProg = program(gl, COMPOSITE_FS);
    this.scale = quality.maxScale;
    const tex = worldTextures(world);
    this.heightTex = this.texture(gl.R8, gl.RED, world.size, world.size, tex.height, gl.LINEAR);
    this.tilesTex = this.texture(gl.RGBA8, gl.RGBA, world.size, world.size, tex.tiles, gl.NEAREST);
    gl.bindVertexArray(gl.createVertexArray());
  }

  private texture(
    internal: number,
    format: number,
    w: number,
    h: number,
    data: Uint8Array | null,
    filter: number,
  ): WebGLTexture {
    const gl = this.gl;
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, gl.UNSIGNED_BYTE, data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  private u(prog: WebGLProgram, name: string): WebGLUniformLocation | null {
    const key = `${prog === this.worldProg ? 'w' : 'c'}:${name}`;
    if (!this.loc.has(key)) this.loc.set(key, this.gl.getUniformLocation(prog, name));
    return this.loc.get(key)!;
  }

  /** World-pass size for the current canvas and scale; (re)makes the targets when it changes. */
  private ensureTargets(): [number, number] {
    const gl = this.gl;
    const w = Math.max(16, Math.round(this.canvas.width * this.scale));
    const h = Math.max(16, Math.round(this.canvas.height * this.scale));
    if (w === this.targetSize[0] && h === this.targetSize[1] && this.fbo) return [w, h];
    if (this.fbo) gl.deleteFramebuffer(this.fbo);
    for (const t of this.targets) gl.deleteTexture(t);
    this.targets = [
      this.texture(gl.RGBA8, gl.RGBA, w, h, null, gl.NEAREST),
      this.texture(gl.RGBA8, gl.RGBA, w, h, null, gl.NEAREST),
    ];
    this.fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.targets[0]!, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, this.targets[1]!, 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    this.targetSize = [w, h];
    return [w, h];
  }

  /**
   * Adaptive resolution: keep a short history of frame times; render smaller when frames run long, larger
   * when there is headroom. Steps are coarse so the picture doesn't pump.
   */
  adapt(frameSeconds: number): void {
    this.frameTimes.push(frameSeconds);
    if (this.frameTimes.length < 30) return;
    const avg = this.frameTimes.reduce((a, b) => a + b, 0) / this.frameTimes.length;
    this.frameTimes = [];
    const q = this.quality;
    if (avg > 1 / 42 && this.scale > q.minScale) this.scale = Math.max(q.minScale, this.scale - 0.1);
    else if (avg < 1 / 57 && this.scale < q.maxScale) this.scale = Math.min(q.maxScale, this.scale + 0.05);
  }

  render(f: FrameInput): void {
    const gl = this.gl;
    const [rw, rh] = this.ensureTargets();
    const c = f.camera;
    const pal = f.palette;

    // 1. world → targets
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.viewport(0, 0, rw, rh);
    gl.useProgram(this.worldProg);
    const wp = this.worldProg;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.heightTex);
    gl.uniform1i(this.u(wp, 'uHeight'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.tilesTex);
    gl.uniform1i(this.u(wp, 'uTiles'), 1);
    gl.uniform1f(this.u(wp, 'uSize'), this.world.size);
    gl.uniform1f(this.u(wp, 'uHScale'), WORLD.heightScale);
    gl.uniform1f(this.u(wp, 'uSea'), WORLD.seaLevel);
    gl.uniform2f(this.u(wp, 'uRes'), rw, rh);
    gl.uniform3fv(this.u(wp, 'uCamPos'), c.pos);
    gl.uniform3fv(this.u(wp, 'uCamRight'), c.right);
    gl.uniform3fv(this.u(wp, 'uCamUp'), c.up);
    gl.uniform3fv(this.u(wp, 'uCamFwd'), c.fwd);
    gl.uniform1f(this.u(wp, 'uTanHalfFov'), c.tanHalfFov);
    gl.uniform3f(this.u(wp, 'uHero'), f.hero.x, f.hero.h, f.hero.y);
    gl.uniform1f(this.u(wp, 'uHeroYaw'), f.hero.yaw);
    gl.uniform1f(this.u(wp, 'uWalk'), f.hero.walk);
    gl.uniform1f(this.u(wp, 'uSwing'), f.hero.swing);
    const actors = (f.actors ?? []).slice(0, LIMITS.actors);
    const av = new Float32Array(LIMITS.actors * 4);
    const ai = new Float32Array(LIMITS.actors * 4);
    actors.forEach((a, i) => {
      av.set([a.x, a.h, a.y, a.yaw], i * 4);
      ai.set([a.kind === 'dummy' ? 1 : 2, a.flash ? 1 : 0, 0, 0], i * 4);
    });
    gl.uniform4fv(this.u(wp, 'uActor'), av);
    gl.uniform4fv(this.u(wp, 'uActorInfo'), ai);
    gl.uniform1i(this.u(wp, 'uActorCount'), actors.length);
    const shots = (f.shots ?? []).slice(0, LIMITS.shots);
    const sv = new Float32Array(LIMITS.shots * 4);
    shots.forEach((p, i) => sv.set([p.x, p.h, p.y, p.r], i * 4));
    gl.uniform4fv(this.u(wp, 'uShot'), sv);
    gl.uniform1i(this.u(wp, 'uShotCount'), shots.length);
    const arrows = (f.arrows ?? []).slice(0, LIMITS.arrows);
    const arv = new Float32Array(LIMITS.arrows * 4);
    arrows.forEach((p, i) => arv.set([p.x, p.h, p.y, p.r], i * 4));
    gl.uniform4fv(this.u(wp, 'uArrow'), arv);
    const arm = new Float32Array(LIMITS.arrows);
    arrows.forEach((p, i) => (arm[i] = ARROW_MAT_BASE + (p.colour % ARROW_COLOURS)));
    gl.uniform1fv(this.u(wp, 'uArrowMat'), arm);
    gl.uniform1i(this.u(wp, 'uArrowCount'), arrows.length);
    const fly = (f.flying ?? []).slice(0, LIMITS.flying);
    const flv = new Float32Array(LIMITS.flying * 4);
    fly.forEach((p, i) => flv.set([p.x, p.h, p.y, p.r], i * 4));
    gl.uniform4fv(this.u(wp, 'uFly'), flv);
    const fld = new Float32Array(LIMITS.flying * 2);
    fly.forEach((p, i) => fld.set([p.dx, p.dy], i * 2));
    gl.uniform2fv(this.u(wp, 'uFlyDir'), fld);
    gl.uniform1i(this.u(wp, 'uFlyCount'), fly.length);
    const marks = (f.marks ?? []).slice(0, LIMITS.marks);
    const mv = new Float32Array(LIMITS.marks * 4);
    marks.forEach((m, i) => mv.set([m.x, m.y, m.r, m.kind === 'flash' ? 1 : 0], i * 4));
    gl.uniform4fv(this.u(wp, 'uMark'), mv);
    gl.uniform1i(this.u(wp, 'uMarkCount'), marks.length);
    gl.uniform1f(this.u(wp, 'uHeroFlash'), f.heroFlash ? 1 : 0);
    gl.uniform1i(this.u(wp, 'uSteps'), this.quality.steps);
    gl.uniform1i(this.u(wp, 'uShadows'), this.quality.shadows ? 1 : 0);
    const sun = [0.55, 0.62, 0.42];
    const sl = Math.hypot(sun[0]!, sun[1]!, sun[2]!);
    gl.uniform3f(this.u(wp, 'uSun'), sun[0]! / sl, sun[1]! / sl, sun[2]! / sl);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // 2. pencil composite → canvas
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(this.compProg);
    const cp = this.compProg;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.targets[0]!);
    gl.uniform1i(this.u(cp, 'uA'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.targets[1]!);
    gl.uniform1i(this.u(cp, 'uB'), 1);
    gl.uniform2f(this.u(cp, 'uRes'), this.canvas.width, this.canvas.height);
    gl.uniform2f(this.u(cp, 'uRenderRes'), rw, rh);
    gl.uniform1f(this.u(cp, 'uBoil'), f.boil);
    gl.uniform2f(this.u(cp, 'uPaperOffset'), f.paperOffset[0], f.paperOffset[1]);
    gl.uniform1f(this.u(cp, 'uTime'), f.time);
    gl.uniform1f(this.u(cp, 'uDpr'), Math.max(1, this.canvas.width / Math.max(1, this.canvas.clientWidth)));
    gl.uniform3fv(this.u(cp, 'uPaper'), pal.paper);
    gl.uniform3fv(this.u(cp, 'uInkScene'), pal.inkScene);
    gl.uniform3fv(this.u(cp, 'uInkHero'), pal.inkHero);
    gl.uniform3fv(this.u(cp, 'uShadeTint'), pal.shadeTint);
    gl.uniform3fv(this.u(cp, 'uHighlight'), pal.highlight ?? [1, 1, 1]);
    gl.uniform1f(this.u(cp, 'uHighlightOn'), pal.highlight ? 1 : 0);
    const mats = new Float32Array(40 * 3);
    for (const [id, rgb] of Object.entries({ ...pal.mats, ...f.mats })) mats.set(rgb, Number(id) * 3);
    gl.uniform3fv(this.u(cp, 'uMat'), mats);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** Mean colour and spread of the last frame (tests: the picture is not blank, palettes differ). */
  readStats(): { mean: [number, number, number]; spread: number } {
    const gl = this.gl;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const px = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    let r = 0;
    let g = 0;
    let b = 0;
    let lum2 = 0;
    let lum = 0;
    const n = w * h;
    for (let i = 0; i < n; i++) {
      const R = px[i * 4]!;
      const G = px[i * 4 + 1]!;
      const B = px[i * 4 + 2]!;
      r += R;
      g += G;
      b += B;
      const l = (R + G + B) / 3;
      lum += l;
      lum2 += l * l;
    }
    const mean = lum / n;
    return {
      mean: [r / n / 255, g / n / 255, b / n / 255],
      spread: Math.sqrt(Math.max(0, lum2 / n - mean * mean)) / 255,
    };
  }
}
