import { defineConfig, devices } from '@playwright/test';

// Browser tests. Two modes:
//  - default: build the client and test it on a local `vite preview` server;
//  - E2E_BASE_URL set: test an already deployed site (a host's preview or production URL). If the
//    deploy is behind Vercel Deployment Protection, VERCEL_AUTOMATION_BYPASS_SECRET is sent as the
//    bypass header.
// Locally without Playwright's own browsers, point at an installed Chrome:
//   PW_CHROMIUM_PATH=/usr/bin/google-chrome npm run test:e2e
const executablePath = process.env.PW_CHROMIUM_PATH || undefined;
const remoteBaseURL = process.env.E2E_BASE_URL?.trim() || undefined;
const bypass = process.env.VERCEL_AUTOMATION_BYPASS_SECRET?.trim();
// E2E_SUITE splits the tests so CI runs them side by side: `sketch` = the hand-drawn shader pages (slow on
// software WebGL, no game server), `arena` = everything else. Unset = all of them.
const SKETCH_SPECS = ['**/proto.spec.ts', '**/play.spec.ts', '**/report.spec.ts'];
const suite = process.env.E2E_SUITE?.trim();
// Local runs also start a game server for e2e/multiplayer.spec.ts (its port is fixed so the spec knows it).
export const LOCAL_GAME_SERVER_PORT = 8788;

export default defineConfig({
  testDir: 'e2e',
  testMatch: suite === 'sketch' ? SKETCH_SPECS : undefined,
  testIgnore: suite === 'arena' ? SKETCH_SPECS : undefined,
  timeout: 60_000,
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: remoteBaseURL ?? 'http://localhost:4173',
    viewport: { width: 1280, height: 800 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    extraHTTPHeaders: bypass
      ? { 'x-vercel-protection-bypass': bypass, 'x-vercel-set-bypass-cookie': 'true' }
      : undefined,
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 800 },
        launchOptions: {
          executablePath,
          // Software WebGL so headless CI machines render the same way as desktops.
          args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
        },
      },
    },
  ],
  webServer: remoteBaseURL
    ? undefined
    : [
        {
          command: 'npm run build && npm run preview -w @arena/web -- --port 4173 --strictPort',
          url: 'http://localhost:4173',
          reuseExistingServer: !process.env.CI,
          timeout: 120_000,
        },
        ...(suite === 'sketch'
          ? []
          : [
              {
                command: 'npm run start:ts -w @arena/server',
                url: `http://localhost:${LOCAL_GAME_SERVER_PORT}/healthz`,
                // Short countdown and results keep the match e2e quick (the deployed server uses the real ones).
                env: {
                  PORT: String(LOCAL_GAME_SERVER_PORT),
                  ALLOWED_ORIGINS: 'http://localhost:4173',
                  COUNTDOWN_SECONDS: '2',
                  RESULTS_SECONDS: '4',
                },
                reuseExistingServer: !process.env.CI,
                timeout: 60_000,
              },
            ]),
      ],
});
