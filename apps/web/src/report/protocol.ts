// In-game reports (bug or feature request) — the shape the client sends to /api/report and the checks both
// sides run. Pure: no DOM, no Node, so the browser form and the Vercel Function share one definition.

export type ReportKind = 'bug' | 'feature';

/** What the game knows when the form is opened; filled in by the page, never typed by the player. */
export interface ReportContext {
  page: string;
  url: string;
  build: string;
  userAgent: string;
  viewport: string;
  /** Free-form game state from the page (seed, class, position, fps…). Flat, short values only. */
  game: Record<string, string | number | boolean>;
  /** Last few uncaught errors seen on the page. */
  errors: string[];
}

export interface Report {
  kind: ReportKind;
  title: string;
  description: string;
  context: ReportContext;
}

export const REPORT_LIMITS = {
  titleMin: 4,
  titleMax: 80,
  descriptionMin: 10,
  descriptionMax: 4000,
  contextValueMax: 300,
  contextKeysMax: 30,
  errorsMax: 10,
  errorMax: 500,
} as const;

export type Validation = { ok: true; report: Report } | { ok: false; error: string };

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n) : s);
const str = (v: unknown, n: number) => clip(typeof v === 'string' ? v : '', n);

/**
 * Checks a report coming off the wire. The player's own text must meet the limits (an error comes back);
 * the page-supplied context is trimmed to size instead, so a weird browser never blocks a report.
 * `website` is a honeypot field the real form keeps empty and hidden; bots tend to fill it.
 */
export function validateReport(input: unknown): Validation {
  if (!isObj(input)) return { ok: false, error: 'body must be a JSON object' };
  if (typeof input.website === 'string' && input.website.trim() !== '')
    return { ok: false, error: 'rejected' };
  const kind = input.kind;
  if (kind !== 'bug' && kind !== 'feature') return { ok: false, error: 'kind must be "bug" or "feature"' };
  const L = REPORT_LIMITS;
  const title = typeof input.title === 'string' ? input.title.replace(/\s+/g, ' ').trim() : '';
  if (title.length < L.titleMin || title.length > L.titleMax)
    return { ok: false, error: `title must be ${L.titleMin}–${L.titleMax} characters` };
  const description = typeof input.description === 'string' ? input.description.trim() : '';
  if (description.length < L.descriptionMin || description.length > L.descriptionMax)
    return { ok: false, error: `description must be ${L.descriptionMin}–${L.descriptionMax} characters` };

  const c = isObj(input.context) ? input.context : {};
  const game: ReportContext['game'] = {};
  if (isObj(c.game)) {
    for (const [k, v] of Object.entries(c.game).slice(0, L.contextKeysMax)) {
      if (typeof v === 'number' && Number.isFinite(v)) game[clip(k, 40)] = v;
      else if (typeof v === 'boolean') game[clip(k, 40)] = v;
      else if (typeof v === 'string') game[clip(k, 40)] = clip(v, L.contextValueMax);
    }
  }
  const errors = Array.isArray(c.errors)
    ? c.errors
        .filter((e): e is string => typeof e === 'string')
        .slice(-L.errorsMax)
        .map((e) => clip(e, L.errorMax))
    : [];
  const V = L.contextValueMax;
  return {
    ok: true,
    report: {
      kind,
      title,
      description,
      context: {
        page: str(c.page, 40),
        url: str(c.url, V),
        build: str(c.build, 64),
        userAgent: str(c.userAgent, V),
        viewport: str(c.viewport, 40),
        game,
        errors,
      },
    },
  };
}
