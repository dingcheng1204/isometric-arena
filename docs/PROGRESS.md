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
- ⚠️ Vercel doesn't send `repository_dispatch` / `deployment_status` yet, so deployed-site e2e is started by
  hand (`workflow_dispatch`). Likely Vercel GitHub App permissions — see `dinxnai/ship.md`

## Next: Phase 2 — Combat prototype
