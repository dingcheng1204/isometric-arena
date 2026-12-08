// Vercel Function: POST /api/report — in-game bug reports and feature requests become GitHub issues.
// The logic lives in apps/web/src/report/intake.ts (tested there); this file only wires in the environment.
//   GITHUB_REPORT_TOKEN  fine-grained token, Issues: read and write, this repo only (unset = reports off)
//   GITHUB_REPORT_REPO   owner/name, default dingcheng1204/isometric-arena
//   REPORT_DAILY_LIMIT   reports accepted per UTC day, default 30
// Setup and the rest of the flow: docs/PLAYER-REPORTS.md.

import { defaultAllowedOrigin, handleReport } from '../apps/web/src/report/intake.js';

export default {
  fetch(request: Request): Promise<Response> {
    return handleReport(request, {
      token: process.env.GITHUB_REPORT_TOKEN?.trim() || undefined,
      repo: process.env.GITHUB_REPORT_REPO?.trim() || 'dingcheng1204/isometric-arena',
      dailyLimit: Number(process.env.REPORT_DAILY_LIMIT) || 30,
      fetch,
      now: () => new Date(),
      isAllowedOrigin: defaultAllowedOrigin,
    });
  },
};
