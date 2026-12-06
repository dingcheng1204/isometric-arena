# Progress

## Phase 1 — Game foundation ✅ (2026-12-06)

Blueprint §7.3 checklist:

- [x] `npm install` and `npm run dev` start the game
- [x] `npm run build` succeeds (typechecks first)
- [x] Isometric forward / inverse transforms pass tests (known points + 1000-point round trip, < 1e-9)
- [x] world → screen → world and screen → world → screen round trips within float tolerance
- [x] WASD moves in 8 directions at the same speed; diagonals aren't faster (unit test: equal to 1e-9;
      browser: steady-state speed equals max speed in all 8 directions, direction checked)
- [x] Mouse aim correct while the camera moves (browser test compares with Phaser's `getWorldPoint`: 0 error)
- [x] Mouse aim correct after zoom and after resizing the window (browser test)
- [x] Player depth sorts correctly in front of / behind obstacles (unit test + manual)
- [x] README documents setup, controls, architecture, known limitations

Also done:

- Monorepo: `packages/shared` (pure logic) + `apps/web` (Phaser 4 client)
- Fixed 60 Hz simulation with render interpolation; movement independent of frame rate (tested at 30/60/144 FPS)
- Collision: player circle vs blocked tiles and map bounds, sliding along walls
- Deterministic 30 × 30 test arena: pillar ring, wall segments, trees, rocks, 8 spawns
- Camera: frame-rate-independent follow done in `update()` (fixes a one-frame aim lag of Phaser's
  `startFollow`), wheel zoom 0.5–3×, map bounds
- Debug panel (FPS, positions, mouse world, aim angle, move dir, speed, zoom, camera cross-check),
  grid/coordinate/collision overlay toggle (G)
- CI (GitHub Actions): typecheck, lint, format, unit tests, build, Playwright e2e
- `vercel.json` for the static client

Tests: 41 unit tests (Vitest), 3 browser tests (Playwright).

## Phase 1.5 — Ship pipeline ✅ (2026-12-06)

Notes, decisions, checklist evidence and rollback: [`dinxnai/ship.md`](dinxnai/ship.md).

- [x] Vercel project `isometric-arena`: PRs → protected previews, `main` → production
      (`https://isometric-arena.vercel.app`), Node 22, settings from `vercel.json`
- [x] `/version.json` + build SHA in the debug panel; CI checks the stamp
- [x] Deployed-site e2e (`deployed-e2e.yml`): browser tests against a preview or production URL, through
      Vercel's protection bypass. Verified on production and on two previews (5/5 each)
- [x] Rollback rehearsed (Instant Rollback ~15 s, promote back ~10 s)
- [x] Dependabot (TypeScript majors ignored until typescript-eslint supports them); Actions on v7
- [x] `ship-checklist` run — verdict: verified, with ⚠️ items
- ⚠️ No branch protection (private repo on GitHub Free): merge on green by convention
- [x] Deployed-site e2e runs automatically on every successful preview and production deployment
      (`deployment_status`); verified on production `fc82bba` and preview `5633e19`

## Phase 2 — Combat prototype ✅ (2026-12-06)

Acceptance — "can attack a dummy: hit → damage → death → reset": ✅ unit tests + browser test
(`e2e/combat.spec.ts`: 10 missiles kill the dummy, it respawns 3 s later with full HP at its home).

- [x] `CombatWorld` + `stepWorld` in `packages/shared`: pure, deterministic, JSON-safe; tuning in `combatConfig.ts`
- [x] Basic attack (LMB, hold): magic missile, 10 dmg, 0.4 s interval, sub-stepped flight, stops at walls,
      no tunnelling at 30 Hz
- [x] Q slash: 0.3 s telegraphed wind-up (slower movement), 120° / 1.6-tile arc, 25 dmg, 3 s cooldown
- [x] Space dash: ~2.9 tiles, stops at walls, 2 s cooldown, i-frames (projectiles pass through)
- [x] HP 100, death, kill/death credit, respawn after 3 s with 0.5 s spawn protection
- [x] Training ground: still dummy, patrolling dummy, turret that shoots back (player can be hit and die)
- [x] Client: fighter/projectile views, telegraph, slash flash, impacts, damage numbers, HP bars, respawn
      countdown, HUD (HP, cooldowns, K/D, death overlay), aim snapping onto sprites under the cursor
- [x] Input recording & replay + world invariants; recorded session fixture replayed in tests;
      browser recording replays identically in Node
- [x] ESLint: no `Math.random` / `Date.now` / Node APIs in shared simulation code
- [x] Floor baked into one texture (was ~2,700 primitives redrawn every frame)

Tests: 84 unit tests (Vitest), 8 browser tests (Playwright).

Known limitations: fighters don't block each other's movement (bodies overlap); the slash has no line-of-sight
check through pillars; dummies don't fight back (only the turret does); placeholder art.

## Phase 3 — Multiplayer foundation (in progress)

- [x] Protocol v1 in `packages/shared/src/protocol.ts` (types, limits, validation) — `docs/NETWORK_PROTOCOL.md`
- [x] `apps/server`: Node + `ws`, rooms of 8 (auto-create), join/leave, resume token (30 s grace), origin
      allowlist with wildcards, `/healthz`, 60 Hz sim / 20 Hz snapshots, per-player ack
- [x] Inputs applied exactly once behind a 2-tick jitter buffer (never repeated) → prediction matches the
      server exactly (bug found by e2e: repeating inputs caused a 0.15-tile correction; regression test added)
- [x] Client: `GameSession` (offline / online), prediction + reconciliation + smoothing, remote
      interpolation, name labels, connection status (with "server waking up" hint)
- [x] e2e: two browsers on a local game server see each other move; reload resumes; `?offline`
- [x] Deploy config: `Dockerfile` (one bundled file, built and smoke-tested in CI), `render.yaml` (Render free, now), `fly.toml` (later)
- [x] Render service live (`isometric-arena-server-2oog`, Singapore) and `VITE_GAME_SERVER_URL` set in Vercel
- [ ] Two browsers play each other on the deployed site

Tests: 116 unit tests, 11 browser tests.

Known limitations: combat runs on the server but isn't hardened yet (Phase 4); no lag compensation for
hits on remote players; Render free sleeps after 15 min idle (~1 min to wake).
