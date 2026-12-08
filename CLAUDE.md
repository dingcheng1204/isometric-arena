# Isometric Arena — agent instructions

Real-time 8-player FFA PvP browser game: isometric pixel art, WASD + mouse aim. Built phase by phase from
`docs/blueprint/isometric_arena_prd_technical_blueprint.pdf` (summary and changed decisions in `docs/PRD.md`).

**Read first:** `docs/PROGRESS.md` (where we are), `docs/ROADMAP.md` (what each phase must deliver),
`docs/ARCHITECTURE.md` (how the code is organised and why).

## Rules

1. **Stay inside the current phase.** `docs/ROADMAP.md` lists each phase's scope and its "not yet" list. Do not
   add multiplayer, accounts, combat, etc. before their phase. If a task needs it, say so and stop.
2. **Gameplay runs in world coordinates** (Cartesian, 1 unit = 1 tile). Convert to iso screen pixels only
   for rendering, via `worldToScreen` / `screenToWorld` in `packages/shared`. Never move, collide or aim in
   screen space.
3. **Game logic lives in `packages/shared` and is pure**: no Phaser, no DOM, no Node APIs, no `Math.random` /
   `Date.now` (ESLint enforces all of these). All combat rules go through `stepWorld`; the client only sends
   `PlayerInput` and draws `world.events`. The world must stay JSON-safe (no Map/Set/undefined/Infinity).
   From Phase 3 the server runs this same code.
4. **Fixed timestep.** Simulation advances in `SIM_DT` steps through `createFixedStepper`; rendering
   interpolates. Never scale gameplay by the raw frame delta.
5. **Depth = ground anchor.** Sort with `depthKey(anchor)` (`applyDepth` on the client). Sprites draw upward
   from their feet / footprint centre; collision shapes are separate from sprite bounds.
6. **Camera is moved in `update()` by `CameraController.update`, before aim is computed.** Don't switch to
   Phaser's `startFollow` — it moves the camera in `preRender`, after `update()`, and the aim then lags one
   frame (measured: one sim step, 0.075 tiles, while walking).
7. **No magic numbers**: gameplay tuning in `packages/shared/src/constants.ts`, client/render tuning in
   `apps/web/src/game/config/gameConfig.ts`.
8. **Original art only.** Never use Ragnarok Online (or any other) copyrighted sprites, sounds or maps.
9. **Every behaviour change gets a test.** Pure logic → Vitest next to the file. Something only visible in
   the browser → `e2e/*.spec.ts` via the read-only `window.__arena` hook. A bug fix starts with a failing test
   that reproduces it — if the report has a recording (`window.__arena.recording()`), save it under
   `packages/shared/replays/`, register it in `replays/index.ts`, and assert the bug in `src/replays.test.ts`.
10. **Done means `npm run check` passes** (typecheck, lint, unit tests, build), plus `npm run test:e2e` when
    the change affects the running game. Update `docs/PROGRESS.md` when a phase item is finished.

## Commands

```sh
npm install
npm run dev          # http://localhost:5173
npm run check        # typecheck + lint + unit tests + build
npm run test:e2e     # Playwright against the production build
                     # also starts a local game server for e2e/multiplayer.spec.ts
                     # (no Playwright browsers? PW_CHROMIUM_PATH=/path/to/chrome npm run test:e2e)
                     # E2E_SUITE=sketch → only the shader pages (proto, play); E2E_SUITE=arena → the rest
                     # (CI runs the two side by side)
npm run format       # prettier
```

## Layout

- `packages/shared/` — pure game logic + network protocol, shared by client and server (`@arena/shared`)
- `apps/web/` — Phaser 4 client (Vite)
- `e2e/` — Playwright browser tests
- `docs/` — PRD, architecture, roadmap, progress, network protocol, deploy, original blueprint PDF
- `packages/shared/replays/` — recorded sessions replayed as tests
- `apps/server/` — Node + `ws` authoritative game server (`npm run dev -w @arena/server`)
