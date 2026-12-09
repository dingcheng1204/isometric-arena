// `?timescale=0.1` slows the game down (sim and effects) without touching the fixed timestep: the page feeds
// the stepper scaled wall time, so the sim still advances in SIM_DT steps. For screenshots of short effects
// on slow software renderers (dstack's verifier); players never need it.

export const TIMESCALE = { min: 0.02, max: 1, normal: 1 } as const;

/** Reads the URL value; anything missing, unparsable or out of range falls back to normal speed or the limit. */
export function parseTimescale(raw: string | null): number {
  if (raw === null || raw.trim() === '') return TIMESCALE.normal;
  const v = Number(raw);
  if (!Number.isFinite(v) || v <= 0) return TIMESCALE.normal;
  return Math.min(TIMESCALE.max, Math.max(TIMESCALE.min, v));
}
