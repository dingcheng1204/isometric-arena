// Right-click hop / blink: the fighter jumps instantly, so we leave a trail of fading ground rings along the
// path. Without it the hop reads as a frame stutter. Pure and client-only (no simulation state).

export interface BlinkTrail {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  bornAt: number;
}

export interface TrailMark {
  x: number;
  y: number;
  r: number;
}

export interface BlinkTrailTuning {
  seconds: number;
  /** Tiles between rings along the path. */
  spacing: number;
  /** Ring radius (tiles) at birth; shrinks to 0 over `seconds`. */
  radius: number;
}

/** Rings for one trail at time `t` (empty once it has expired). The last ring sits on the fighter's new spot. */
export function trailMarks(tr: BlinkTrail, t: number, tune: BlinkTrailTuning): TrailMark[] {
  const age = t - tr.bornAt;
  if (age < 0 || age >= tune.seconds) return [];
  const dist = Math.hypot(tr.toX - tr.fromX, tr.toY - tr.fromY);
  if (dist < 1e-6) return [];
  const n = Math.max(1, Math.ceil(dist / tune.spacing));
  const r = tune.radius * (1 - age / tune.seconds);
  const out: TrailMark[] = [];
  for (let i = 0; i <= n; i++) {
    const k = i / n;
    out.push({ x: tr.fromX + (tr.toX - tr.fromX) * k, y: tr.fromY + (tr.toY - tr.fromY) * k, r });
  }
  return out;
}
