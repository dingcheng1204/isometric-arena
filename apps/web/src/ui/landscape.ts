// Phones play in landscape. In portrait a full-screen prompt asks to turn the phone (and the game ignores
// input meanwhile). On the first touch we also ask for fullscreen and a landscape orientation lock — Android
// browsers allow it; iOS Safari doesn't, so there the prompt does the job.

export class LandscapeGuard {
  private readonly prompt: HTMLDivElement;
  private triedLock = false;

  constructor(parent: HTMLElement = document.body) {
    this.prompt = document.createElement('div');
    this.prompt.id = 'rotate-prompt';
    this.prompt.innerHTML =
      '<div class="phone" aria-hidden="true"></div><div>Turn your phone sideways to play</div>' +
      '<div class="small">Isometric Arena is played in landscape</div>';
    parent.appendChild(this.prompt);
    window.addEventListener('pointerdown', this.onFirstTouch, { passive: true });
  }

  /** True while the screen is taller than wide: the game should ignore input. */
  get blocked(): boolean {
    return window.innerHeight > window.innerWidth;
  }

  /** Call once a frame: shows the prompt in portrait. */
  update(): void {
    const show = this.blocked;
    if (this.prompt.hidden === show) this.prompt.hidden = !show;
  }

  destroy(): void {
    window.removeEventListener('pointerdown', this.onFirstTouch);
    this.prompt.remove();
  }

  private readonly onFirstTouch = (e: PointerEvent) => {
    if (e.pointerType !== 'touch' || this.triedLock) return;
    this.triedLock = true;
    void lockLandscape();
  };
}

/** Fullscreen, then lock to landscape, where the browser supports it; quietly does nothing elsewhere. */
async function lockLandscape(): Promise<void> {
  try {
    if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
      await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    }
    const orientation = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
    await orientation.lock?.('landscape');
  } catch {
    /* not supported here (iOS Safari, desktop): the rotate prompt covers it */
  }
}
