# Isometric Arena

A single-player open-world action RPG in the browser, drawn entirely by WebGL2 shaders in pen and coloured
pencil: no image files. Generated land, four classes, skills, and (coming) random monsters.

**Play it: https://isometric-arena.vercel.app** (deployed from `main`)

**Status: P1 skeleton.** A training ground on generated land with dummies and a turret; all four classes and
their skills. The old 8-player PvP game this repo started as was removed in December 2026
([roadmap](docs/ROADMAP.md)).

URL options: `?seed=2026` (the world) · `?quality=high|low|test` (render resolution) · `/proto.html` (the P0
prototype).

## Controls

| Input                       | Action                                     |
| --------------------------- | ------------------------------------------ |
| W / A / S / D               | Walk (relative to the view)                |
| Mouse                       | Aim (snaps onto a target under the cursor) |
| Left mouse / Q / E / R      | Basic attack / skills / ultimate           |
| Space                       | Dash                                       |
| Right click + W / A / S / D | Short hop in that direction                |
| Right drag or ← / →         | Turn the view                              |
| Mouse wheel                 | Zoom                                       |
| 1–4                         | Switch class                               |
| 回報 (top right)            | Report a bug or wish for a feature         |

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

## How it is built

- `packages/shared` — pure, deterministic combat sim (classes, skills, projectiles, movement, collision,
  replay)
- `apps/web/src/play` — the game page; `apps/web/src/proto` — renderer, shaders, camera, world generation
- `api/report.ts` — in-game reports become GitHub issues, which an AI can turn into PRs
  ([player reports](docs/PLAYER-REPORTS.md))

More in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md); progress in [docs/PROGRESS.md](docs/PROGRESS.md).
