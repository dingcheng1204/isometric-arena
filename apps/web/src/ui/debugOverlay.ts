// DOM debug panel (top-left) and controls help (bottom-left). Plain DOM so it never affects game
// rendering or depth sorting. Toggle with F3 or the backquote key.

export interface DebugInfo {
  fps: number;
  playerWorld: { x: number; y: number };
  playerIso: { x: number; y: number };
  playerCanvas: { x: number; y: number };
  mouseWorld: { x: number; y: number } | null;
  aimAngleDeg: number | null;
  moveDir: string;
  speed: number;
  zoom: number;
  cameraCheckPx: number | null;
  viewport: { width: number; height: number };
  /** One-line combat summary (HP, cast/dash, cooldowns, projectiles, recording length). */
  combat?: string;
  /** Network line (online) or session status (offline). */
  net?: string;
}

const f2 = (n: number) => n.toFixed(2);
const f1 = (n: number) => n.toFixed(1);

export class DebugOverlay {
  private readonly panel: HTMLPreElement;
  private visible = true;

  constructor(parent: HTMLElement = document.body) {
    this.panel = document.createElement('pre');
    this.panel.id = 'debug-panel';
    this.panel.setAttribute('aria-live', 'off');
    parent.appendChild(this.panel);

    const help = document.createElement('div');
    help.id = 'controls-help';
    help.innerHTML =
      '<b>WASD</b> move · <b>Mouse</b> aim · <b>LMB</b> attack · <b>Q</b> <b>E</b> skills · <b>R</b> ultimate · ' +
      '<b>Space</b> dash · <b>C</b> class · ' +
      '<b>Wheel</b> zoom · <b>0</b> reset zoom · ' +
      '<b>G</b> grid &amp; collision · <b>F3</b> / <b>`</b> debug panel';
    parent.appendChild(help);

    window.addEventListener('keydown', (e) => {
      if (e.code === 'F3' || e.code === 'Backquote') {
        e.preventDefault();
        this.visible = !this.visible;
        this.panel.style.display = this.visible ? '' : 'none';
      }
    });
  }

  /** Starts hidden (phones: the panel would cover the game); F3 / ` still toggles it. */
  hide(): void {
    this.visible = false;
    this.panel.style.display = 'none';
  }

  update(d: DebugInfo): void {
    if (!this.visible) return;
    const lines = [
      `FPS            ${f1(d.fps)}`,
      `viewport       ${d.viewport.width} × ${d.viewport.height}   zoom ${f2(d.zoom)}`,
      `player world   ${f2(d.playerWorld.x)}, ${f2(d.playerWorld.y)}`,
      `player iso px  ${f1(d.playerIso.x)}, ${f1(d.playerIso.y)}`,
      `player canvas  ${f1(d.playerCanvas.x)}, ${f1(d.playerCanvas.y)}`,
      `mouse world    ${d.mouseWorld ? `${f2(d.mouseWorld.x)}, ${f2(d.mouseWorld.y)}` : '—'}`,
      `aim angle      ${d.aimAngleDeg === null ? '—' : `${f1(d.aimAngleDeg)}°`}`,
      `move dir       ${d.moveDir}   speed ${f2(d.speed)} t/s`,
      `camera check   ${d.cameraCheckPx === null ? '—' : `${d.cameraCheckPx.toExponential(1)} px`}`,
      // Lets bug reports and screenshots name the exact build.
      `combat         ${d.combat ?? '—'}`,
      `net            ${d.net ?? '—'}`,
      `build          ${__BUILD_SHA__.slice(0, 7)}`,
    ];
    this.panel.textContent = lines.join('\n');
  }
}
