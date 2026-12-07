# Roadmap

Each phase ends with its acceptance criteria met and `npm run check` + `npm run test:e2e` green. Don't start
a phase's work early (see "not yet").

Stack: GitHub (repo + CI + Issues) · Vercel (web client) · Neon (Postgres + Auth, Phase 7) · a long-running
host for the game server (Phase 3+). Owner's skill sets from `dinxnai-skills` are noted where they apply.

| Phase                                       | Goal                                                                                                                                                                                                                             | Acceptance                                                                                     | Skills                                                                       |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| **1 — Game foundation** ✅                  | Vite + TS + Phaser sandbox: iso transform + tests, test map, placeholder player, WASD 8-dir, camera follow, mouse aim, depth sorting, resize                                                                                     | Moves smoothly; aim correct after camera move, zoom and resize; depth correct around obstacles | `init-checklist` (adapted: not Next.js)                                      |
| **1.5 — Ship pipeline** ✅                  | Vercel project linked to GitHub; preview deploy per PR; production on `main`; browser tests on every deployment (private repo on GitHub Free: CI can't be _required_, merge on green by convention)                              | Every PR has a preview URL, green CI and green deployed-site e2e                               | `ship-prerequisites` → `ship-setup` → `ship-checklist`                       |
| **2 — Combat prototype** (single player) ✅ | Basic attack, projectiles, hit detection, HP/damage, dash, cooldowns, hit/death states, test dummies — all as pure logic in `packages/shared`                                                                                    | Can attack a dummy: hit → damage → death → reset                                               | —                                                                            |
| **3 — Multiplayer foundation** ✅           | `apps/server` (Node + `ws`), rooms, join/leave, snapshots, client prediction + reconciliation, remote interpolation; pick & deploy server host                                                                                   | Two browsers see each other move smoothly                                                      | `ship-setup` (server part — needs a WebSocket-host section added to dinxnai) |
| **4 — Authoritative combat** ✅             | Server-side movement, collision, damage, cooldown validation, death/respawn, basic disconnect handling                                                                                                                           | Two players fight; server decides hits; client can't set damage                                | —                                                                            |
| **5 — Complete FFA** ✅                     | 8-player rooms, countdown, 5-min timer, K/D, ranking, results; bot clients for load tests                                                                                                                                        | 8 test players finish a match; results match server events                                     | —                                                                            |
| **5.5 — Mobile** ✅                         | Play on phones: forced landscape (rotate prompt in portrait, fullscreen + orientation lock where supported), touch controls (virtual stick to move, aim by touch, buttons for attack / slash / dash), UI sized for small screens | A phone in landscape can join, move, aim and finish a match against desktop players            | —                                                                            |
| **6a — Game feel** ✅                       | Speed and impact before classes: faster movement and dash, faster missiles, knockback (shared rules); hit-stop, screen shake, hit flash, sparks, trails, dash afterimages, synthesized sound with M to mute (client only)        | Moving, dashing and landing hits feel fast and punchy; tuning numbers listed for feedback      | —                                                                            |
| **6b — Classes** ✅                         | 4 classes × Q / E / R (ultimate charged by damage) + class dash, as data in shared rules; class picker, class HUD, E / R on mobile, skill telegraphs and effects; placeholder sprites per class                                  | Each class plays differently and every skill works offline and online                          | —                                                                            |
| **6 — Characters & content**                | 4 classes × 3 skills, telegraphs, real map, HUD, sound, real pixel art                                                                                                                                                           | All 4 classes playable and readable                                                            | —                                                                            |
| **7 — Persistence & accounts**              | Neon Postgres + migrations, Neon Auth, profiles, match history, stats, leaderboard; server-only result writes                                                                                                                    | After re-login, profile/history/stats are there                                                | `db-*` → `auth-*`                                                            |
| **8 — Production**                          | WSS, reconnect, monitoring, error tracking, load test, capacity                                                                                                                                                                  | Outside players join reliably at target concurrency                                            | `domain-*`, `launch-*`                                                       |

## Built in from Phase 1 for AI self-repair (dstack)

The finished game is the test bed for dstack: a user files a bug, dstack's `ai-fix` flow opens a PR. Fixes
are only trustworthy if bugs can be reproduced and verified automatically, so every phase keeps:

- **Pure, deterministic logic** in `packages/shared` → bugs reproduce in Vitest without a browser.
- **Browser tests** (`e2e/`) through the read-only `window.__arena` hook, run in CI on every PR.
- **Preview deploys per PR** (Phase 1.5) → a human can try the fix before merging.
- **Input recording & replay** ✅ (Phase 2): `window.__arena.recording()` exports the last 15–30 s; it replays
  exactly (browser → Node verified); files in `packages/shared/replays/` run as tests with invariant checks.
- **In-game bug report** (Phase 5–6): button captures screenshot + state + last seconds of inputs and opens a
  GitHub Issue labelled `ai-fix`. Jira can feed the same flow later by syncing tickets to Issues.

## Not yet (scope guard)

Phase 1–2 do **not** include: networking/WebSocket server, matchmaking/rooms, login/Neon/database,
character progression, inventory, shop. Ask before pulling any of these forward.
