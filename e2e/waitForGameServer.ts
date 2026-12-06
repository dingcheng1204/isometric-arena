// Waits until the deployed game server lists every SERVER_FEATURES entry on /healthz, i.e. runs the server
// code of this commit (Render redeploys after merge, a minute or two after Vercel). Used by the deployed-site
// e2e workflow for production runs. Usage: tsx e2e/waitForGameServer.ts wss://host/play [timeoutSeconds]

import { SERVER_FEATURES } from '@arena/shared';

const [wsUrl, timeoutArg] = process.argv.slice(2);
if (!wsUrl) {
  console.error('usage: waitForGameServer.ts <wss://host/play> [timeoutSeconds]');
  process.exit(2);
}
const health = new URL(wsUrl);
health.protocol = health.protocol === 'wss:' ? 'https:' : 'http:';
health.pathname = '/healthz';
const deadline = Date.now() + Number(timeoutArg ?? 480) * 1000;

for (;;) {
  let missing: string[] = [...SERVER_FEATURES];
  let version = '?';
  try {
    const h = (await (await fetch(health, { signal: AbortSignal.timeout(90_000) })).json()) as {
      features?: string[];
      version?: string;
    };
    missing = SERVER_FEATURES.filter((f) => !(h.features ?? []).includes(f));
    version = h.version ?? '?';
  } catch (err) {
    console.log(`not reachable yet (${(err as Error).message})`);
  }
  if (missing.length === 0) {
    console.log(`game server ready: version ${version}`);
    process.exit(0);
  }
  if (Date.now() > deadline) {
    console.error(`game server still missing ${missing.join(', ')} (version ${version})`);
    process.exit(1);
  }
  console.log(`waiting: server version ${version} is missing ${missing.join(', ')}`);
  await new Promise((r) => setTimeout(r, 15_000));
}
