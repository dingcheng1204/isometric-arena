// Arrow rain visuals: the sim only knows "a zone goes off at time `at`"; this turns that into arrows that
// really fall from the sky into the marked circle, stick in the ground for a moment, then vanish.
// Pure and deterministic (positions come from a hash of the zone id and arrow index), client-side only.

export const RAIN = {
  /** Arrows drawn per zone. */
  arrows: 16,
  /** Height they start falling from, world units above the ground. */
  fallHeight: 9,
  /** How long one arrow takes to fall. */
  fallSeconds: 0.3,
  /** Landing times are spread over this window ending at the zone's `at`. */
  spreadSeconds: 0.25,
  /** Seconds an arrow stays stuck in the ground after landing. */
  stickSeconds: 0.45,
  /** Height of a stuck arrow's tip above the ground. */
  stuckHeight: 0.18,
  /** Drawn scale of an arrow (the shader makes it 14 times this long, point down). */
  arrowRadius: 0.07,
} as const;

export interface RainZone {
  id: string;
  x: number;
  y: number;
  radius: number;
  /** World time the zone goes off. */
  at: number;
}

export interface RainArrow {
  x: number;
  y: number;
  /** Height of the arrow tip above the ground. */
  h: number;
  r: number;
  /** Colour index (the renderer wraps it over its rainbow); neighbouring arrows differ. */
  colour: number;
}

/** Stable pseudo-random number in [0, 1) from a string and an index. */
function unit(seed: string, i: number): number {
  let h = 2166136261 ^ i;
  for (let k = 0; k < seed.length; k++) h = Math.imul(h ^ seed.charCodeAt(k), 16777619);
  h ^= h >>> 15;
  h = Math.imul(h, 2246822519);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

/** Arrows of one zone at world time `now` (falling, or stuck after landing). Empty when none are visible. */
export function rainArrows(z: RainZone, now: number, tuning = RAIN): RainArrow[] {
  const out: RainArrow[] = [];
  for (let i = 0; i < tuning.arrows; i++) {
    // an even spread of landing spots over the circle (sunflower pattern) with a little jitter
    const rad = z.radius * Math.sqrt((i + 0.5) / tuning.arrows) * (0.85 + 0.15 * unit(z.id, i));
    const ang = i * 2.399963 + unit(z.id, i + 100) * 0.6;
    const land = z.at - unit(z.id, i + 200) * tuning.spreadSeconds;
    const start = land - tuning.fallSeconds;
    if (now < start || now > land + tuning.stickSeconds) continue;
    const k = Math.min(1, (now - start) / tuning.fallSeconds);
    const h = now >= land ? tuning.stuckHeight : tuning.stuckHeight + (1 - k * k) * tuning.fallHeight;
    out.push({
      x: z.x + Math.cos(ang) * rad,
      y: z.y + Math.sin(ang) * rad,
      h,
      r: tuning.arrowRadius,
      colour: i,
    });
  }
  return out;
}
