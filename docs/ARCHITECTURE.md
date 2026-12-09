# Architecture

## Packages

```
packages/shared   @arena/shared — pure TypeScript combat sim. No DOM, no Node, no randomness or wall clock
                  (ESLint-enforced). Consumed as TypeScript source (exports: ./src/index.ts).
apps/web          @arena/web — Vite client, no framework:
  src/play/         the game (index.html, home page /): input, sim loop, aim, HUD, training ground
  src/proto/        WebGL2 pencil renderer, GLSL, orbit camera, seeded world generation (also proto.html)
  src/report/       in-game bug / feature report form and the intake logic for api/report.ts
api/report.ts     Vercel Function: player reports -> GitHub issues (see PLAYER-REPORTS.md)
e2e/              Playwright browser tests against the production build
```

The original 8-player PvP game (Phaser 4 client, Node + `ws` server, matches, network protocol, pixel art)
was removed in December 2026; git history has it. `docs/PRD.md` describes it.

## Coordinates

World units are tiles: x and y on the ground, height up. GL vectors are `(x, height, y)`. Movement is
camera-relative: `MoveKeys.viewYaw` (the camera's yaw) turns W/A/S/D into a world direction inside the sim
(`keysToWorldDir`); missing `viewYaw` means the old fixed isometric mapping, so old recordings replay
unchanged. Aim is a world angle: a ray from the camera through the cursor picks a body under it
(`pickBody`) or the point where it meets the ground (`groundHit`), in `apps/web/src/play/aim.ts`.

## Combat world

`packages/shared/src/world.ts` holds the whole game state in one JSON-safe `CombatWorld` (fighters,
projectiles, zones, time, next id) and advances it with `stepWorld(world, inputsById, dt, map)`:

1. Respawn anyone whose timer is up.
2. Each live fighter acts. Players: skills, dash, right-click hop (`evade`), basic attack, then movement.
   Dummies follow their patrol (a pure function of world time). The turret shoots the nearest player in range.
3. Projectiles move in short sub-steps: the first target touched is hit, walls stop them, they fizzle after
   their lifetime.
4. Everything that happened is in `world.events` (attack, cast, hit, blink, death, …); the page draws effects
   from these and nothing else.

**Classes.** Each fighter has a `classId`; `classConfig.ts` describes every kit as data (`KITS`): basic
attack, Q, E, R (ultimate, charged by damage) and dash, each a skill of one `kind` (projectile, sector,
circle, line, zone, blink, shadowStep, rush, rapidFire, bladeStorm). `applyPlayerStep` starts and resolves
skills generically; events name the skill (`skill: "mage.meteor"`) and the page draws telegraphs from the
same numbers. Inputs are held-button states, not presses.

Tuning lives in `constants.ts`, `combatConfig.ts` and `classConfig.ts`.

## Input recording and replay

`createInputRecorder` keeps every step's inputs with the world at the start of the window;
`replayRecording(rec, map)` reproduces it exactly and `checkWorldInvariants` lists anything impossible
(NaN, HP out of range, inside a wall, …). Recordings saved under `packages/shared/replays/` are replayed by
`src/replays.test.ts`: a recorded bug becomes a regression test. (The new page does not export recordings yet.)

## World generation

`apps/web/src/proto/world.ts` builds a seeded 160×160 patch: height field (ridged mountains, snow, cliffs),
rivers and lakes, paths, biomes, props (trees, bushes, rocks, ruins). Pure and deterministic, so the same
seed always makes the same land and it is unit-tested. `apps/web/src/play/training.ts` turns it into the
sim's tile map (`mapFromTerrain`) and places the player, two dummies and a turret on open tiles.

## Rendering

`apps/web/src/proto/renderer.ts` + `shaders.ts`, WebGL2, no libraries, no image files:

1. **World pass** raymarches the height field and signed-distance models (hero, dummies, turret,
   projectiles, ground marks) into two RGBA8 targets at an adaptive resolution (scaled to hold the frame
   rate).
2. **Composite pass** at full resolution draws it as pencil on paper: hatching by light, ink outlines from
   depth and material edges, paper grain. Three palettes; cream paper with warm pencils is the default.

GLSL must compile on phone GPUs: no array constructors (`shaders.test.ts`).

## Frame order (play page)

Each animation frame: read input → advance the sim in fixed `SIM_DT` steps (`createFixedStepper`) → place
the camera (follows the hero, user yaw and zoom) → cast the aim ray from the cursor → collect effects from
`world.events` (floating numbers, hit flashes, ground marks, hop trail) → render with interpolated positions
→ HUD.

## Test hooks

Read-only, for Playwright: `window.__play` on the game (`state()`: frames, hero, class, cooldowns, marks,
…) and `window.__proto` on the prototype. They never expose live objects for writing.

## In-game reports

`apps/web/src/report/dialog.ts` (the 回報 button) posts the player's text plus game state to `/api/report`;
`intake.ts` checks it and files a GitHub issue that dstack's `ai-issue.yml` can pick up. Details in
`PLAYER-REPORTS.md`.
