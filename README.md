# Isometric Arena

Real-time 8-player Free-for-All PvP in the browser, with isometric pixel art. Move with WASD, aim with the
mouse, and outplay everyone in a 5-minute match.

**Play it: https://isometric-arena.vercel.app** (deployed from `main`)

**Status: Phases 1–5.5 done.** Online Free-for-All matches on desktop and phones: two or more players start a
5-minute match (countdown, clock, scoreboard, results); the game server decides every hit. On a phone, turn it
sideways: left thumb moves, right thumb aims and fires, buttons for Slash and Dash. Classes and real pixel art,
then accounts come next ([roadmap](docs/ROADMAP.md)).

URL options: `?name=Ding` (your name) · `?room=party` (a private room for you and friends with the same link;
add `&match=120` for 2-minute matches)
· `?offline` (single-player training ground with dummies and a turret).

## Run it

Requires Node.js 22.12+.

```sh
npm install
npm run dev        # → http://localhost:5173
```

| Command            | What it does                                               |
| ------------------ | ---------------------------------------------------------- |
| `npm run dev`      | Vite dev server with hot reload                            |
| `npm run build`    | Typecheck + production build → `apps/web/dist`             |
| `npm run preview`  | Serve the production build                                 |
| `npm test`         | Unit tests (Vitest)                                        |
| `npm run test:e2e` | Browser tests (Playwright) against the production build    |
| `npm run check`    | Typecheck + lint + unit tests + build (what CI runs first) |
| `npm run format`   | Prettier                                                   |

The first time you run browser tests, install Playwright's Chromium with `npx playwright install chromium`,
or use a Chrome you already have: `PW_CHROMIUM_PATH=/usr/bin/google-chrome npm run test:e2e`.

## Controls

| Input         | Action                                                                                  |
| ------------- | --------------------------------------------------------------------------------------- |
| W / A / S / D | Move (screen-relative, 8 directions)                                                    |
| Mouse         | Aim (continuous angle, shown as a ground line; snaps onto a character under the cursor) |
| Left mouse    | Magic missile (hold to keep firing)                                                     |
| Q             | Slash (short wind-up, wide arc)                                                         |
| Space         | Dash (brief invulnerability)                                                            |
| Mouse wheel   | Zoom (0.5×–3×)                                                                          |
| 0             | Reset zoom                                                                              |
| G             | Toggle tile grid, coordinates and collision circle                                      |
| F3 or `       | Toggle the debug panel                                                                  |

## Architecture

```
packages/shared/   pure game logic (no Phaser, no DOM) — the game server runs the same code
  isometric.ts       world ↔ screen projection
  input.ts           keys → world direction, PlayerInput type
  movement.ts        fixed-step movement with acceleration
  collision.ts       circle vs blocked tiles, wall sliding
  map.ts             deterministic test arena
  depth.ts           ground-anchor depth key
  fixedStep.ts       fixed-timestep accumulator
  world.ts           combat world + stepWorld: attacks, projectiles, slash, dash, damage, respawn
  combatConfig.ts    combat tuning (HP, damage, cooldowns, speeds)
  recording.ts       input recording + exact replay; invariants.ts: world sanity checks
packages/shared/replays/  recorded sessions replayed as regression tests
apps/web/src/
  game/scenes/       ArenaScene — wires everything together
  game/camera/       follow, zoom, pointer → world (viewport.ts, unit-tested)
  game/entities/     FighterView (player, dummies, turret)
  game/systems/      ground (baked texture), obstacles, depth, projectiles + combat effects
  game/input/        keyboard, pointer, aim snapping onto sprites (hoverTarget.ts)
  ui/                DOM HUD and debug panel
e2e/                 Playwright tests
docs/                PRD, architecture, roadmap, progress, network protocol draft, blueprint PDF
```

Key ideas (details in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)):

- **All gameplay is in world coordinates** (1 unit = 1 tile). Screen coordinates are for drawing only.
- **Fixed 60 Hz simulation** with interpolated rendering, so movement doesn't depend on frame rate.
- **Depth = ground anchor's projected Y**, never the sprite's centre.
- **Camera moves in `update()` before aim is computed**, so aim is exact even while the camera scrolls.

## Deployment

- **Web client → Vercel.** `vercel.json` builds the monorepo and serves `apps/web/dist`. Each PR gets a
  preview, `main` deploys to production, and `.github/workflows/deployed-e2e.yml` runs the browser tests
  against every successful deployment. Setup, decisions and rollback: [docs/dinxnai/ship.md](docs/dinxnai/ship.md).
- Every build serves `/version.json` with its commit SHA (also shown in the debug panel).
- **Game server** → Render free plan for now (`render.yaml`), Fly.io later (`fly.toml`); same `Dockerfile`.
  Vercel can't hold WebSocket connections. See [docs/DEPLOY.md](docs/DEPLOY.md).
- **Database & auth (Phase 7)** → Neon.

## Known limitations

- Placeholder art drawn with Phaser Graphics. Real pixel-art sprites come in Phase 6.
- The player sprite mirrors left/right only; 8-direction animation comes in Phase 6.
- Movement is screen-relative and constant in world units, so horizontal movement looks faster on screen
  than vertical. That is how isometric projection works, and it keeps gameplay fair.
- Online play is the Phase 3 foundation: movement and combat run on the server, not yet hardened. No accounts yet.
- Fighters don't block each other's movement; the slash ignores line of sight.
- Desktop keyboard + mouse only.

## Credits

All art is original placeholder geometry. No Ragnarok Online or other copyrighted assets are used.
