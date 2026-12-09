# Roadmap

Single-player open-world action RPG, drawn by shaders in pen and coloured pencil. Decided 2026-12-08; full
plan (what is kept and dropped, risks): https://claude.ai/artifact/EBKD27Ab7jMzMAhmrxvXyr

Each phase ends with its acceptance criteria met and `npm run check` + `npm run test:e2e` green. Don't start
a phase's work early (see "not yet"). Phases 1–6c built the original 8-player PvP game; it was removed in
December 2026 (history in `PROGRESS.md` and git).

| Phase                            | Goal                                                                                                                          | Acceptance                                                        |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| **P0 — Hand-drawn prototype** ✅ | WebGL2 raymarched terrain + pencil composite, no image files; seeded land; a knight that walks and swings                     | Close to 60 fps on Ding's phone; a palette chosen                 |
| **P1 — Skeleton** (in progress)  | The shared combat sim on generated land: training ground, 3D aim, all 4 classes, HUD                                          | Ding plays it and all 12 skills feel right                        |
| **P2 — World & heroes**          | Generated infinite world (chunks, streaming); SDF models for the 4 classes                                                    | Walk far without seams or stalls; each class readable at a glance |
| **P3 — Random monsters**         | Monsters generated per world seed (20–40 per bestiary), elites with affixes, bot-tested balance                               | Fights vary by seed and stay winnable                             |
| **P4 — Loot & progression**      | Drops, equipment, levels, skill upgrades                                                                                      | A run gets stronger in ways the player can feel                   |
| **P5 — Town & quests**           | A town, NPCs, simple quests                                                                                                   | A short loop of town → quest → reward                             |
| **P6 — Save, mobile, UI**        | Local saves (cloud later), touch controls, menus                                                                              | Close and come back on a phone without losing progress            |
| **P7 — Cleanup**                 | Remove the PvP leftovers ✅ (Phaser client, server, pixel art, network code — Dec 2026); later, whatever the redesign retired | Nothing in the repo serves the old game                           |

Still open in the plan: monster variety scope, camera rotation, death penalty, accounts / cloud save.

## Built in for AI self-repair (dstack)

The game is the test bed for dstack: a player reports a bug or wishes for a feature in the game, and
dstack's `ai-fix` flow opens a PR (`PLAYER-REPORTS.md`). Fixes are only trustworthy if bugs reproduce and
verify automatically, so every phase keeps:

- **Pure, deterministic logic** (`packages/shared`, seeded world generation) → bugs reproduce in Vitest.
- **Browser tests** (`e2e/`) through the read-only `window.__play` hook, on every PR and every deployment.
- **Preview deploys per PR** → a human can try the fix before merging.
- **Input recording & replay** in the shared sim (the new page does not export recordings yet).

## Not yet (scope guard)

No accounts, cloud saves, databases, multiplayer or payments before their phase. Ask before pulling any of
these forward.
