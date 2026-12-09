# Product requirements (summary) — original PvP game

> **History.** This describes the 8-player PvP game the repo started as. It was replaced by the
> single-player open-world redesign and removed in December 2026; see `ROADMAP.md` for the current plan.

Full source: [`blueprint/isometric_arena_prd_technical_blueprint.pdf`](blueprint/isometric_arena_prd_technical_blueprint.pdf)
(v1.0, 2026-12-05). This file summarises it and records where this repo deliberately differs.

## Product

RO-inspired isometric pixel-art arena where up to 8 players fight a 5-minute Free-for-All in the browser.
Skill decides: movement, continuous mouse aim, skill hits, dodging, positioning. No levels, gear or
paid stats affect combat.

| Item         | v1                                                                                                 |
| ------------ | -------------------------------------------------------------------------------------------------- |
| Art          | Modern high-res pixel art, **original assets only**                                                |
| Camera       | True 2D isometric (64 × 32 px tiles)                                                               |
| Mode         | 8-player FFA, rank by kills; ties → fewer deaths → reached the kill count first                    |
| Match        | 5 min, respawn after 3 s                                                                           |
| Platform     | Desktop browser, keyboard + mouse                                                                  |
| Map          | One 30 × 30 arena, 8 spawns, obstacles (pillars, walls, trees, rocks)                              |
| Classes      | Warrior, Mage, Archer, Assassin — 3 skills each (Q/E/R), no ultimate in v1                         |
| Controls     | WASD move · mouse aim (continuous angle) · LMB attack · Q/E/R skills · Space dash · Tab scoreboard |
| Starting HP  | 100; basic attacks ~8–15, skills ~15–30 (prototype values, to be balanced)                         |
| Server model | **Server-authoritative**: clients send intents, the server decides hits, damage, deaths, results   |

Non-goals for v1: MMORPG progression, social features (guilds, chat, spectating), mobile-first, large-scale
MMO servers, pay-to-win.

## Decisions that differ from the blueprint

| Blueprint                        | This repo                                                                                          | Why                                                                                                                                        |
| -------------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Phaser 3                         | **Phaser 4** (4.2.x)                                                                               | Current major version at project start; same scene/camera/input model.                                                                     |
| Colyseus game server             | **Own Node.js + `ws` server** (Phase 3)                                                            | Full control of tick loop, input queue, snapshots and reconciliation; the netcode is a learning goal. Same authoritative design.           |
| Supabase (Auth + Postgres + RLS) | **Neon** Postgres + Neon Auth (Phase 7)                                                            | Owner's chosen stack. The game server writes results with server credentials; the browser never writes match data, so RLS isn't the guard. |
| Hosting unspecified              | **Vercel** for the web client; a long-running host (Fly.io / Railway / Render) for the game server | Vercel functions can't hold WebSocket connections or run a 30 Hz loop.                                                                     |
| `supabase/migrations/`           | `db/migrations/` (Phase 7)                                                                         | Follows the Neon setup.                                                                                                                    |
| Engine-coupled game logic        | Pure logic in `packages/shared`                                                                    | Lets the server reuse it and makes bugs reproducible in unit tests, which AI-driven fixes rely on.                                         |
