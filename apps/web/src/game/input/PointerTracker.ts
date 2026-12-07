// Remembers the last mouse position in client (CSS) pixels — so the world point under the cursor can be
// recomputed every frame, since the camera moves even when the mouse doesn't — and whether the left
// button is held (basic attack). Touches are ignored: fingers drive the on-screen TouchControls instead
// (otherwise a thumb on the move stick would aim and fire at the thumb).

export class PointerTracker {
  clientX = 0;
  clientY = 0;
  /** False until the mouse has been over the page at least once. */
  hasPosition = false;
  /** Left mouse button held. */
  primaryDown = false;

  private readonly onMove = (e: PointerEvent) => {
    if (e.pointerType === 'touch') return;
    this.clientX = e.clientX;
    this.clientY = e.clientY;
    this.hasPosition = true;
    // `buttons` is authoritative: it also catches a release that happened outside the window.
    this.primaryDown = (e.buttons & 1) === 1;
  };
  private readonly onDown = (e: PointerEvent) => {
    if (e.pointerType === 'touch') return;
    this.onMove(e);
    if (e.button === 0) this.primaryDown = true;
  };
  private readonly onUp = (e: PointerEvent) => {
    if (e.pointerType === 'touch') return;
    this.onMove(e);
    if (e.button === 0) this.primaryDown = false;
  };
  private readonly onBlur = () => {
    this.primaryDown = false;
  };

  constructor(private readonly target: Window = window) {
    target.addEventListener('pointermove', this.onMove);
    target.addEventListener('pointerdown', this.onDown);
    target.addEventListener('pointerup', this.onUp);
    target.addEventListener('blur', this.onBlur);
  }

  destroy(): void {
    this.target.removeEventListener('pointermove', this.onMove);
    this.target.removeEventListener('pointerdown', this.onDown);
    this.target.removeEventListener('pointerup', this.onUp);
    this.target.removeEventListener('blur', this.onBlur);
  }
}
