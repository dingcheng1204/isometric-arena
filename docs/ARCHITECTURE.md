# Architecture

## Packages

```
packages/shared   @arena/shared — pure TypeScript game logic. No Phaser, no DOM (ESLint-enforced).
                  Used by the client now and by the game server from Phase 3.
apps/web          @arena/web — Phaser 4 + Vite client: rendering, input, camera, debug UI.
apps/server       (Phase 3) Node + ws authoritative server running @arena/shared.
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

## Frame order (client)

`ArenaScene.update(time, delta)`:

1. Read WASD → `MoveKeys`.
2. `FixedStepper.advance(delta)` runs `stepMovement` 0..n times at `SIM_HZ` (60). Returns interpolation α.
3. Player view placed at the α-interpolated position; depth = `depthKey(feet)`.
4. **Camera moved** toward the player (`CameraController.update`, exponential smoothing, frame-rate independent).
5. **Aim**: last mouse client position → `clientToWorld` with this frame's camera → angle from the player.
6. Ground overlay (hovered tile, aim line) redrawn; debug panel refreshed at 10 Hz.

Step 4 happens before step 5 on purpose. Phaser's built-in `startFollow` moves the camera later, in
`preRender`, so aim computed in `update()` would use last frame's camera and lag one frame while scrolling.
That lag was measured at one sim step (0.075 tiles at full speed) and is gone with the custom follow;
`e2e/phase1.spec.ts` checks aim against Phaser's own `getWorldPoint` while the camera moves.

## Depth sorting

Every sorted object has a ground anchor (player: feet; obstacle: centre of its tile footprint). Depth is
`anchor.x + anchor.y`, proportional to the anchor's projected screen Y. Multi-tile walls are one object per
tile so each piece sorts on its own. Ground tiles, grid and ground overlays use fixed low depth layers.

Collision uses a separate world-space circle (`PLAYER_RADIUS`) against blocked unit tiles, resolved one axis
at a time so the player slides along walls.

## Test hook

`window.__arena.snapshot()` returns a read-only copy of player state, mouse world point, aim angle, zoom
and player depth. Playwright tests use it; it never exposes live objects for writing.

## Later phases (planned)

- **Phase 2**: combat state and rules (HP, attacks, projectiles, cooldowns, dash) go in `packages/shared` as
  pure step functions, tested headlessly; Phaser only draws them.
- **Phase 3–5**: `apps/server` runs the same steps at 30 Hz authoritatively; see `NETWORK_PROTOCOL.md`.
- **Input recording**: inputs are already `PlayerInput { seq, keys, aimAngle }`. Recording them makes any bug
  replayable in a unit test — the basis for AI self-repair.
