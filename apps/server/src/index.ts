// Entry point: reads configuration from the environment and starts the game server.
//   PORT             listen port (default 8787)
//   ALLOWED_ORIGINS  comma-separated browser origins allowed to connect; `*` matches one DNS label part
//                    (empty = any; set it in production)
//   GIT_SHA          build version shown by /healthz (Render's RENDER_GIT_COMMIT is used if unset)
//   COUNTDOWN_SECONDS, MATCH_SECONDS, RESULTS_SECONDS
//                    match phase lengths (defaults 5 / 300 / 12; local e2e uses short ones)

import { startGameServer } from './server';

const port = Number(process.env.PORT ?? 8787);
const allowedOrigins = (process.env.ALLOWED_ORIGINS ?? '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

/** A positive number from the environment, or undefined. */
function seconds(name: string): number | undefined {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v > 0 ? v : undefined;
}
const matchTimings = Object.fromEntries(
  Object.entries({
    countdown: seconds('COUNTDOWN_SECONDS'),
    playing: seconds('MATCH_SECONDS'),
    results: seconds('RESULTS_SECONDS'),
  }).filter(([, v]) => v !== undefined),
);

const server = await startGameServer({
  port,
  allowedOrigins,
  matchTimings,
  version: (process.env.GIT_SHA ?? process.env.RENDER_GIT_COMMIT)?.trim() || 'dev',
});
console.log(
  `game server listening on :${server.port} (ws path /play, health /healthz)` +
    (allowedOrigins.length ? `, origins: ${allowedOrigins.join(' ')}` : ', any origin'),
);

const shutdown = (signal: string) => {
  console.log(`${signal}: shutting down`);
  void server.close().then(() => process.exit(0));
};
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
