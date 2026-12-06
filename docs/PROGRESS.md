# Progress

<!-- ship-checklist test PR: safe to delete -->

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

## Phase 1.5 — Ship pipeline 🟡 (blocked on Vercel account)

Notes, decisions and remaining steps: [`dinxnai/ship.md`](dinxnai/ship.md).

- [x] Inventory (`ship-prerequisites`): repo, parts, clean CI build, secrets scan, access
- [x] Decisions: trunk-based, previews owner-only + CI bypass, merge = production; repo stays private
      (no branch protection on GitHub Free)
- [x] `/version.json` + build SHA in the debug panel; CI checks the build is stamped with its commit
- [x] Playwright can test a deployed URL (`E2E_BASE_URL`, Vercel bypass header); `e2e/deploy.spec.ts`
- [x] `deployed-e2e.yml`: browser tests on every successful preview/production deployment (production run
      = post-deploy health check)
- [x] Dependabot (npm + GitHub Actions)
- [ ] Vercel project — **blocked**: Vercel team "exceeded fair use limits" (402). Owner action needed.
- [ ] Bypass secret in GitHub, first preview + production deploy verified, `ship-checklist`

## Next: Phase 2 — Combat prototype

Can start before the Vercel block is resolved; it doesn't depend on deployment.
