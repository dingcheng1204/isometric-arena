// Remembers the last mouse position in client (CSS) pixels, so the world point under the cursor can be
// recomputed every frame — the camera moves even when the mouse doesn't.

export class PointerTracker {
  clientX = 0;
  clientY = 0;
  /** False until the mouse has been over the page at least once. */
  hasPosition = false;
  private readonly onMove = (e: PointerEvent) => {
    this.clientX = e.clientX;
    this.clientY = e.clientY;
    this.hasPosition = true;
  };

  constructor(private readonly target: EventTarget = window) {
    target.addEventListener('pointermove', this.onMove as EventListener);
    target.addEventListener('pointerdown', this.onMove as EventListener);
  }

  destroy(): void {
    this.target.removeEventListener('pointermove', this.onMove as EventListener);
    this.target.removeEventListener('pointerdown', this.onMove as EventListener);
  }
}
