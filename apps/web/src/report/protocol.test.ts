import { describe, expect, it } from 'vitest';
import { REPORT_LIMITS, validateReport } from './protocol';

const good = {
  kind: 'bug',
  title: '  Dash goes   through walls ',
  description: 'Press Space next to a cliff and the knight ends up inside it.',
  context: {
    page: 'play',
    url: 'https://isometric-arena.vercel.app/play.html',
    build: 'abc123',
    userAgent: 'UA',
    viewport: '1280x800',
    game: { seed: 2026, classId: 'knight', alive: true, bad: { nested: 1 }, inf: Infinity },
    errors: ['e1', 42, 'e2'],
  },
};

describe('validateReport', () => {
  it('accepts a good report, tidies the title and drops context values that are not flat', () => {
    const v = validateReport(good);
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    expect(v.report.title).toBe('Dash goes through walls');
    expect(v.report.context.game).toEqual({ seed: 2026, classId: 'knight', alive: true });
    expect(v.report.context.errors).toEqual(['e1', 'e2']);
  });

  it('rejects a missing or unknown kind, short title, short description', () => {
    expect(validateReport({ ...good, kind: 'praise' }).ok).toBe(false);
    expect(validateReport({ ...good, title: 'hi' }).ok).toBe(false);
    expect(validateReport({ ...good, description: 'short' }).ok).toBe(false);
    expect(validateReport({ ...good, description: 'x'.repeat(REPORT_LIMITS.descriptionMax + 1) }).ok).toBe(
      false,
    );
    expect(validateReport(null).ok).toBe(false);
    expect(validateReport([good]).ok).toBe(false);
  });

  it('rejects anything with the honeypot filled', () => {
    expect(validateReport({ ...good, website: 'http://spam' })).toEqual({ ok: false, error: 'rejected' });
  });

  it('trims oversized context instead of failing, and tolerates a missing context', () => {
    const big = {
      ...good,
      context: {
        ...good.context,
        userAgent: 'u'.repeat(5000),
        errors: Array.from({ length: 50 }, (_, i) => `e${i}`),
      },
    };
    const v = validateReport(big);
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    expect(v.report.context.userAgent.length).toBe(REPORT_LIMITS.contextValueMax);
    expect(v.report.context.errors).toHaveLength(REPORT_LIMITS.errorsMax);
    expect(v.report.context.errors.at(-1)).toBe('e49');
    expect(validateReport({ ...good, context: undefined }).ok).toBe(true);
  });
});
