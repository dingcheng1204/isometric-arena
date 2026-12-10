# Isometric Arena — agent instructions

Single-player open-world action RPG in the browser, everything drawn by WebGL2 shaders in pen and coloured
pencil (Brushwild-style), no image files. It began as an 8-player isometric PvP game; that game, its Phaser
client and its game server were removed in December 2026. The deterministic combat sim from it lives on in
`packages/shared` and drives the new game.

**Read first:** `docs/PROGRESS.md` (where we are), `docs/ROADMAP.md` (what each phase must deliver),
`docs/ARCHITECTURE.md` (how the code is organised and why).

## Rules

1. **Stay inside the current phase.** `docs/ROADMAP.md` lists each phase's scope and its "not yet" list. Do not
   add accounts, cloud saves, multiplayer etc. before their phase. If a task needs it, say so and stop.
2. **Gameplay runs in world coordinates** (Cartesian, 1 unit = 1 tile, height up). Movement is
   camera-relative through `MoveKeys.viewYaw`. The renderer and camera (`apps/web/src/proto/camera.ts`) only
   turn world positions into pixels; never move, collide or aim in screen space.
3. **Game logic lives in `packages/shared` and is pure**: no DOM, no Node APIs, no `Math.random` / `Date.now`
   (ESLint enforces all of these). All combat rules go through `stepWorld`; the page only builds
   `PlayerInput` and draws `world.events`. The world must stay JSON-safe (no Map/Set/undefined/Infinity).
   World generation (`apps/web/src/proto/world.ts`) is pure and seeded too: same seed, same world.
4. **Fixed timestep.** Simulation advances in `SIM_DT` steps through `createFixedStepper`; rendering
   interpolates. Never scale gameplay by the raw frame delta.
5. **Camera before aim.** Each frame: place the camera, then cast the aim ray from the cursor
   (`apps/web/src/play/aim.ts`), so aim never lags a frame behind the view.
6. **Shaders must compile on phone GPUs.** No GLSL array constructors (`shaders.test.ts` forbids them); keep the
   adaptive resolution working. Check new shader features on the slowest target you have.
7. **No magic numbers**: gameplay tuning in `packages/shared/src/constants.ts`, `combatConfig.ts` and
   `classConfig.ts`; client and render tuning in the page's `TUNING` objects.
8. **Original art only.** Everything is drawn in code; never copy another game's characters, art, sounds or
   maps.
9. **Every behaviour change gets a test.** Pure logic → Vitest next to the file. Something only visible in
   the browser → `e2e/*.spec.ts` through the read-only `window.__play` hook (`window.__proto` on the
   prototype). A bug fix starts with a failing test that reproduces it.
10. **Done means `npm run check` passes** (typecheck, lint, format check, unit tests, build; `npm run format` fixes formatting), plus `npm run test:e2e` when
    the change affects the running game. Update `docs/PROGRESS.md` when a phase item is finished.

## Commands

```sh
npm install
npm run dev          # http://localhost:5173  (the game is the home page; /proto.html is the P0 prototype)
npm run check        # typecheck + lint + format check + unit tests + build
npm run test:e2e     # Playwright against the production build
                     # (no Playwright browsers? PW_CHROMIUM_PATH=/path/to/chrome npm run test:e2e)
                     # software WebGL is slow: open pages with ?quality=test
npm run format       # prettier
```

## For the AI's browser walk (dstack issue / verify runs)

- Specs that cover a change: `npx playwright test e2e/<name>.spec.ts` (the config builds and serves the app).
- To walk the game yourself: `npm run build && npm run preview -w @arena/web -- --port 4173` in the background,
  then open `http://localhost:4173/?quality=test` with the playwright tools. Pick a class with 1–4.
- Software WebGL is slow (about 1 frame a second on CI): give the first frame a few seconds. For short effects
  (hop trail, arrow rain, flashes) add `&timescale=0.1`: the sim and every effect run at a tenth of the speed,
  so a 0.4 s effect stays on screen for 4 s. `window.__play.state().timescale` confirms it.
- `window.__play.state()` (read-only) reports frames, hero position, class, cooldowns, marks and effect state.

## Layout

- `packages/shared/` — pure deterministic combat sim: fighters, classes, skills, projectiles, movement,
  collision, recording/replay (`@arena/shared`)
- `apps/web/` — Vite client, no framework: `src/play/` the game (home page `/`), `src/proto/` renderer,
  shaders, camera and world generation (also the P0 prototype page), `src/report/` in-game bug/feature
  reports
- `api/report.ts` — Vercel Function that files player reports as GitHub issues (`docs/PLAYER-REPORTS.md`)
- `e2e/` — Playwright browser tests
- `docs/` — roadmap, progress, architecture, player reports; `docs/PRD.md` and `docs/blueprint/` describe
  the original PvP game (history)
