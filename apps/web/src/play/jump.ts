// The ranger's vertical jump is pure sim (no displacement); this turns its progress into a drawn lift.

/** Height above the ground (world units) for a jump that is `progress` (0..1) through its arc. */
export function jumpLift(progress: number, peak: number): number {
  if (progress <= 0 || progress >= 1) return 0;
  return Math.sin(Math.PI * progress) * peak;
}

/** Progress through a dash that ends at `endsAt` and lasts `duration`, at sim time `now`. */
export function dashProgress(endsAt: number, duration: number, now: number): number {
  return duration > 0 ? 1 - (endsAt - now) / duration : 1;
}
