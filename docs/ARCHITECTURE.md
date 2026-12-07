# Architecture

## Packages

```
packages/shared   @arena/shared — pure TypeScript game logic. No Phaser, no DOM (ESLint-enforced).
                  Used by the client (offline + prediction) and by the game server.
apps/web          @arena/web — Phaser 4 + Vite client: rendering, input, camera, debug UI.
apps/server       Node + ws authoritative game server running @arena/shared (rooms, snapshots).
e2e/              Playwright browser tests against the production build.
```

`@arena/shared` is consumed as TypeScript source (`exports: ./src/index.ts`); Vite compiles it for the client.

## Coordinate spaces

| Space  | Units                 | Used for                                      | Converted by                        |
| ------ | --------------------- | --------------------------------------------- | ----------------------------------- |
| world  | tiles, Cartesian      | movement, collision, aim, (later) projectiles | —                                   |
| iso    | pixels (Phaser world) | where things are drawn                        | `worldToScreen` / `screenToWorld`   |
| game   | canvas pixels         | what the camera shows                         | `isoToGame` / `gameToIso`           |
| client | CSS pixels (mouse)    | browser events                                | `clientToGame` (undoes CSS scaling) |

Projection (64 × 32 tile): `iso.x = (x − y)·32`, `iso.y = (x + y)·16`; inverse `x = iso.x/64 + iso.y/32`,
`y = iso.y/32 − iso.x/64`. World +x runs to the screen's lower right, +y to its lower left.

Movement is **screen-relative**: W moves up the screen, which is world (−1, −1)/√2. Speed is constant in
world units, so all 8 directions cover the same ground distance (on screen, horizontal movement looks faster
than vertical because of the 2:1 projection — that's correct for isometric).

## Combat world (Phase 2)

`packages/shared/src/world.ts` holds the whole game state in one JSON-safe `CombatWorld` (fighters,
projectiles, time, next id) and advances it with `stepWorld(world, inputsById, dt, map)`:

1. Respawn anyone whose 3 s timer is up (0.5 s spawn protection).
2. Each live fighter acts. Players: finish a slash wind-up → start dash → start slash → fire missile →
   move (dash movement, or normal movement slowed during the wind-up). Dummies follow their patrol (a pure
   function of world time). The turret shoots the nearest player in range.
3. Projectiles move in ≤ 0.1-tile sub-steps: first target touched along the segment is hit (owner and
   invulnerable fighters ignored), walls stop them, they fizzle after their lifetime.
4. Everything that happened is in `world.events` (attack, cast, slash, dash, hit, death, respawn,
   projectileEnd) — the client draws effects from these and nothing else.

Determinism is enforced: no `Math.random` / `Date.now` / `performance.now` in shared code (ESLint), iteration in
array order, sequential ids. Tuning lives in `combatConfig.ts` and, since Phase 6b, `classConfig.ts`.

**Classes (Phase 6b).** Each fighter has a `classId`; `classConfig.ts` describes every kit as data (`KITS`):
basic attack, Q, E, R and dash, each a skill of one `kind` (projectile, sector, circle, line, zone, blink,
shadowStep, rush, rapidFire, bladeStorm). `applyPlayerStep` starts and resolves skills generically:
changes to the caster itself (blink, charges, buffs, cooldowns, ultimate charge) happen there and are
predicted exactly; anything touching others goes through the `PlayerStepEffects` the world passes in
(projectiles, strikes, delayed `zones`, dash contacts). Events name the skill (`skill: "mage.meteor"`), and
the client draws telegraphs and effects from the same `KITS` numbers. The original kit lives on as the
hidden `classic` class, so recordings made before classes replay unchanged. Inputs are held-button states
(`attack`, `skill`, `dash`), not presses, so a lost or repeated network packet can't drop or double an action.

## Input recording and replay

The client records every step's inputs (`createInputRecorder`, two rolling 15 s segments) together with the
world at the start of the older segment. `window.__arena.recording(note)` exports the last 15–30 s as JSON;
`replayRecording(rec, map)` reproduces it exactly — verified in e2e: a recording taken in the browser
replays in Node to the identical world. `checkWorldInvariants` lists anything impossible (NaN, HP out of
range, inside a wall, …). Recordings saved under `packages/shared/replays/` are replayed by
`src/replays.test.ts` with invariants checked on every step: a recorded bug becomes a regression test.

## Frame order (client)

`ArenaScene.update(time, delta)`:

1. Read WASD / Q / Space and the left mouse button.
2. Aim for the simulation: the fighter under the cursor (aim snaps to its feet — see below) or the ground
   point under the cursor, measured from the player's simulated position.
3. `FixedStepper.advance(delta)` runs `stepWorld` 0..n times at `SIM_HZ` (60), recording each step's input.
4. Fighter and projectile views placed at α-interpolated positions; depth = `depthKey(feet)`.
5. **Camera moved** toward the player (`CameraController.update`, exponential smoothing, frame-rate independent).
6. **Displayed aim** recomputed with this frame's camera (aim line, hovered tile, hover ring).
7. Effects from this frame's events (telegraphs, slash flash, impacts, damage numbers); HUD and debug panel.

Step 5 happens before step 6 on purpose. Phaser's built-in `startFollow` moves the camera later, in
`preRender`, so aim computed in `update()` would use last frame's camera and lag one frame while scrolling.
That lag was measured at one sim step (0.075 tiles at full speed) and is gone with the custom follow;
`e2e/phase1.spec.ts` checks aim against Phaser's own `getWorldPoint` while the camera moves.

**Aim snapping.** In isometric view the ground point under the cursor is behind a character's drawn body, so
clicking on a dummy's chest used to aim past it (measured: 28 shots, 0 hits from 3 tiles). When the cursor is
over a fighter's sprite box (`input/hoverTarget.ts`, scaled by zoom, top-most sprite wins), the aim goes to that
fighter's feet. This only changes how the client reads the cursor; the simulation still decides hits.

## Art (Phase 6c)

All art is generated by `tools/art/` (Python + Pillow, see its README) into `apps/web/public/assets/`. The
scene loads it in `preload()`. Players are two sprites in their `FighterView` container (body + an additive
glow sheet) playing `char-<class>-<front|back>-<state>` animations (`entities/characterArt.ts`); the view
picks the state from the fighter (down, attack swing started by events, hurt, walk, idle) and the facing
from its aim. The floor is baked from the tile sheet onto one canvas texture (`floorTiles.ts` picks the
tiles); obstacles are images anchored at their tile centre and depth-sorted like everything else.

## Depth sorting

Every sorted object has a ground anchor (player: feet; obstacle: centre of its tile footprint). Depth is
`anchor.x + anchor.y`, proportional to the anchor's projected screen Y. Multi-tile walls are one object per
tile so each piece sorts on its own. Ground tiles, grid and ground overlays use fixed low depth layers.

Collision uses a separate world-space circle (`PLAYER_RADIUS`) against blocked unit tiles, resolved one axis
at a time so the player slides along walls.

## Test hook

`window.__arena` (read-only, used by Playwright): `snapshot()` (player incl. HP/cooldowns, every fighter,
projectile count, mouse world point, hover target, aim, zoom, depth, event totals), `worldToClient(x, y)` (to aim at
things) and `recording(note)` (replayable input recording). It never exposes live objects for writing.

## Later phases (planned)

- **Phase 3** ✅: `apps/server` runs `stepWorld` at 60 Hz authoritatively and sends 20 Hz snapshots; the
  client predicts the local player and interpolates the rest. See `NETWORK_PROTOCOL.md`.
- **Sessions** (`apps/web/src/game/session/`): `ArenaScene` draws a `GameSession` — `LocalSession`
  (offline training, simulation in the browser, recordings) or `NetSession` (online, `net/netModel.ts`).
  `chooseSession` picks one from `?offline` / `?server=` / `VITE_GAME_SERVER_URL`.
- **Phase 4** ✅: hostile-client tests (`apps/server/src/cheating.test.ts`), fair respawn
  (`pickRespawnPoint`), away players during the resume grace (`setAway`), private rooms (`?room=`), kill feed.
- **Phase 5** ✅: matches per room (`packages/shared/src/match.ts`: phases, freeze rule, ranking, match reset;
  the server's `Room` drives it and sends `match` in snapshots; the client's `NetModel` stops predicting while
  frozen; `ui/matchHud.ts` shows banner, scoreboard, results). Bots in `apps/server/src/bots/` (brain, socket
  client, load-test CLI).
- **Phase 5.5** ✅: phones — `input/TouchControls.ts` (DOM sticks and buttons, pointer events per finger),
  `input/touchMath.ts` (pure: stick → keys, screen → world aim, aim assist, zoom), `ui/landscape.ts` (rotate
  prompt, fullscreen + orientation lock). The scene merges keyboard and touch into the same `PlayerInput`, so
  the simulation and server don't know what device a player uses.
