# Progress

> Phases 1–6c below built the original PvP game, removed in December 2026 (see P7). Current work:
> "Redesign" further down.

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
- CI (GitHub Actions): typecheck, lint, format, unit tests, build (browser tests run on the Vercel preview since 2026-12-10)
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

## Phase 3 — Multiplayer foundation ✅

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
- [x] Two browsers play each other on the deployed site (deployed-site e2e against the Render server)

Tests: 116 unit tests, 11 browser tests.

## Phase 4 — Authoritative combat ✅

The server already ran every rule from Phase 3 (clients only send inputs); Phase 4 proves it holds against a
hostile client and makes player-vs-player fair.

- [x] Hostile-client tests (`apps/server/src/cheating.test.ts`): input floods don't move faster than top
      speed; attack / dash / skill spam is held to the cooldowns; extra fields (`hp`, `damage`, `kills`, `x`…)
      are dropped; malformed values (NaN aim, bad seq, non-boolean keys, oversize batches) reject the message
- [x] Fair respawn: players respawn at the spawn farthest from the nearest living enemy (home spawn when
      alone, so offline play and recordings are unchanged)
- [x] Disconnect handling: a dropped player is **away** for the 30 s resume grace — can't be hit, damaged or
      targeted, drawn see-through with "(away)"; back to normal on resume
- [x] Bug fix: after a page reload the server ignored every input until the new page's `seq` caught up with
      the old one (minutes after a long session) — resume now starts a fresh input sequence (regression tests
      in `room.test.ts` and `multiplayer.spec.ts`)
- [x] Kill feed ("Alice defeated Bob", "You" for yourself), online and offline
- [x] Private rooms: `?room=name` joins/opens a named room nobody else lands in (play with friends; every
      online e2e uses a fresh one, so runs never share a room with real players or each other)
- [x] Online training dummies moved to the arena centre, out of the lanes between spawns
- [x] e2e: Alice shoots Bob dead — HP, kill, death, kill feed agree in both browsers; Bob respawns at the
      far spawn; a closed page shows the player away and untargetable

- [x] `/healthz` lists the server's features; online e2e tests skip on a web preview whose live server is
      older than the PR (the server deploys after merge), and production runs first wait for Render to deploy
      the merged server (`e2e/waitForGameServer.ts`), so new server behaviour is tested on the real host
- [x] `npm run typecheck` now also covers `e2e/` and `playwright.config.ts`

Tests: 139 unit tests, 13 browser tests.

Known limitations: no lag compensation (you aim at where remote players are drawn, ~100 ms + half the round
trip behind the server; slow missiles make this mostly fine); your own shots appear when the server echoes
them (one round trip); Render free sleeps after 15 min idle.

## Phase 5 — Complete FFA ✅

- [x] Match flow per room (`packages/shared/src/match.ts`): waiting (free practice, needs 2 present
      players) → 5 s countdown → 5-minute match → 12 s results → next countdown (or waiting)
- [x] Countdown and results freeze actions: the server uses up inputs without effect (still acked), the client
      stops predicting, in-flight shots are cleared
- [x] Match start resets every player: K/D/damage zeroed, full HP, ready cooldowns, a spawn each (join order)
- [x] Ranking: kills, then fewest deaths, then damage; equal stats share a rank. Results recorded by the server
      at the end (players still in the room, away included)
- [x] Training dummies only while waiting, so nobody farms them for match kills
- [x] Private rooms can choose the match length: `?room=party&match=120` (30–600 s)
- [x] HUD: banner (waiting / countdown / match clock, red in the last 30 s), scoreboard on Tab, results
      screen with "Next match in N s"
- [x] Bots (`apps/server/src/bots/`): deterministic bot brain; **8 bots play a full 5-minute match** (room
      level, simulated time) and the ranking equals the match's kill/death events; **8 socket bots finish a
      match** on a running server and all receive the same results, matching the events they saw
- [x] Load test CLI: `npm run bots -w @arena/server -- --url ws://… --rooms 8 --match 30`. Locally: 8 rooms ×
      8 bots (64 players), every room's results matched its events; server tick avg 0.9 ms, worst 7.6 ms of the
      16.7 ms budget (an 8-player room alone: ~0.013 ms per tick)
- [x] `/healthz` reports tick timing (avg / worst over 10 s) for load tests
- [x] e2e: a whole 30 s match in a private room — waiting, frozen countdown, clock, Tab scoreboard, a kill,
      identical results in both browsers, next match with fresh scores

Tests: 163 unit tests, 14 browser tests.

Load test on the deployed server (Render free, via the **Load test (bots)** workflow): 8 bots finished a
30 s match, results matched the events, server tick avg 0.22 ms (worst 3.5 ms) of the 16.7 ms budget.

## Phase 5.5 — Mobile ✅

- [x] Forced landscape: in portrait a full-screen "turn your phone sideways" prompt (input ignored meanwhile);
      on the first touch, fullscreen + landscape orientation lock where the browser allows (Android; iOS Safari
      can't, the prompt covers it); web app manifest with `orientation: landscape` for "Add to Home screen"
- [x] Touch controls (`apps/web/src/game/input/TouchControls.ts`): left half — a move stick where the thumb
      lands (8 directions, like WASD); right half — an aim stick that fires while pushed, with a light aim
      assist (snaps to an enemy within ~12° and missile range); Slash and Dash buttons with cooldowns; hold
      Scores for the scoreboard. Both thumbs at once (tracked per finger)
- [x] Touches no longer reach the mouse aim/fire path (`PointerTracker` ignores `pointerType: 'touch'`)
- [x] Small screens: camera zooms out to show ≥ 480 iso px of height (desktop keeps 1.25), smaller HUD,
      desktop key help and debug panel hidden on touch devices (`?debug` shows the panel), name labels drawn at
      device resolution, no page scroll / pinch zoom / long-press menus
- [x] Pure touch maths tested (`touchMath.ts`: sticks, screen→world aim, aim assist, zoom)
- [x] e2e on an emulated Pixel 7 (multi-touch through the Chrome DevTools Protocol, `e2e/touch.ts`): portrait
      prompt, landscape controls, stick moves, aim stick fires and hits, Slash, portrait blocks input; **a phone
      plays a whole match against a desktop player** and wins it

Tests: 171 unit tests, 16 browser tests.

## Phase 6a — Game feel ✅

Speed and impact first, before classes and art (the player's top priority: 遊玩性, 速度感, 招式帥氣).

- [x] Tuning (`packages/shared`, before → after): walk speed 4.5 → 5.6 tiles/s; acceleration / deceleration
      40 / 30 → 70 / 60 (snappier start and stop); dash 18 tiles/s × 0.16 s → 24 × 0.18 (≈2.9 → 4.3 tiles),
      cooldown 2 → 1.2 s; missile speed 12 → 18 tiles/s, interval 0.4 → 0.3 s, lifetime 0.8 → 0.55 s (range
      ≈9.6 → 9.9 tiles); slash wind-up 0.3 → 0.2 s, cooldown 3 → 2.5 s
- [x] Knockback (shared rules, so the server decides it): a slash shoves players ~1.2 tiles, a missile
      nudges ~0.2; a brief stagger (0.15 s) ignores movement keys while the shove bleeds off. Dummies and
      turrets stay put
- [x] Client feel (`apps/web/src/game/feel/`, pure rules unit-tested in `feelRules.test.ts`): hit-stop
      (45 ms landing a missile, 70 ms a slash, 65 ms getting hit, 110 ms a kill — visual only, the simulation
      keeps running); screen shake on getting hit, landing a slash, a kill, dying; white additive hit flash with
      a pop; hit sparks; death burst with a ring; tapering projectile trails; cyan dash afterimages; a
      sweeping bright edge on the slash
- [x] Original synthesized sound (WebAudio, no files): shoot, hit, hurt, slash, dash, kill, death; others'
      sounds only within 12 tiles; M mutes (remembered per browser, 🔇 badge)
- [x] `SERVER_FEATURES` gains `tuning-v2`: online e2e skips on a web preview whose server still runs the old
      numbers (client and server must predict with the same tuning)
- [x] e2e `feel.spec.ts`: hit-stop + sparks on hits, shake on the kill, sounds play, dash afterimages, M mute
      survives a reload

Tests: 183 unit tests, 19 browser tests.

## Phase 6b — Classes ✅

- [x] Four classes as data (`packages/shared/src/classConfig.ts`): basic attack (LMB), Q, E, ultimate R and
      a class dash (Space). HP / speed: 騎士 130 / 95%, 遊俠 90 / 105%, 法師 85 / 95%, 盜賊 95 / 112%
  - 騎士: 劍擊 (wide melee), 旋風斬 (spin), 盾衝 (charge that hits), 裂地斬 (6-tile line), 肩撞衝鋒
  - 遊俠: arrows, 貫穿射擊 (piercing), 箭雨 (zone at the cursor), 狂嵐連射 (3 s triple, faster), 後翻跳
  - 法師: missiles, 閃現 (blink to the cursor, walls stop it), 冰環 (damage + 50% slow), 奧術隕星
    (55 damage at the cursor after 1 s), 瞬間滑行
  - 盜賊: daggers, 影步 (behind the enemy near the cursor, next hit ×2), 飛刀扇 (5 knives), 千刃 (1.5 s
    blade storm), 隱身衝刺 (1.5 s stealth: hidden from enemies and turrets, attacking reveals)
- [x] Ultimate charge: 0.8 per damage dealt + 1.2 / s (ultimates don't charge themselves); offline training
      charges 15× faster so ultimates can be tried
- [x] Class choice: picker (C, or the 職業 button on phones; 1–4 keys), remembered per browser, `?class=` in
      the URL; offered on a first visit. Online: switch at once outside a running match, otherwise at the next
      respawn (`class` message, `hello.classId`); the original kit is the hidden `classic` class, so old
      recordings replay unchanged
- [x] Client: HUD with the class's five slots and an ultimate meter, mobile E / R (charge ring) buttons,
      telegraphs and effects for every skill shape (sector, circle, line, zone markers with a falling meteor,
      blink streaks, blade storm, frost / frenzy / empowered auras), pointed arrows and knives, placeholder
      sprite per class (sword & shield, bow, staff & hat, hood & daggers), new sounds (blink, boom, ultimate)
- [x] Bots play every class (melee classes close in; skills used within reach); the 8-bot full match runs
      two of each
- [x] Tests: every skill of every class, class switching, ultimate charge, prediction = server for blinks
      and dashes, protocol validation; e2e `classes.spec.ts` (picker, all Q / E / R, meteor hits, stealth;
      online class sync and stealth hiding)

Tests: 221 unit tests, 27 browser tests.

## Phase 6c — Art & map ✅

- [x] Original pixel art drawn in code (`tools/art/`, Python + Pillow), in the approved v2/v3 style:
      cool palette, 4-step shading, rim light, outlines and a separate glow layer drawn additively
- [x] Characters: a sheet per class with a front and a back view (mirrored for the other side, so a fighter
      faces down-right, down-left, up-right or up-left), idle, 4-frame walk, 6-frame attack swing, hurt and
      down frames; sprites replace the placeholder shapes
- [x] Animation follows the fighter: walk when moving or dashing, the swing on every shot, strike and skill
      wind-up, hurt when hit, down when defeated; facing from the aim
- [x] Map: textured ground tiles (grass variants, darker border, a flagstone ring around the pillars,
      glowing runes on the 8 spawn points), pixel-art pillars (with a glowing rune), walls, rocks and trees.
      The layout is unchanged (balanced for 8 players, and the e2e tests walk its lanes)
- [x] The floor is still baked into one texture (drawn from the tile sheet on a canvas)
- [x] e2e `art.spec.ts`: every sheet loads (no failed requests), walk / swing / facing; online helpers
      wait for the art to load before reading the game

Tests: 225 unit tests, 29 browser tests.

## Redesign: single-player open-world RPG, hand-drawn by shaders

Decided 2026-12-08: the game becomes a Brushwild-style single-player open-world action RPG drawn in pen
and coloured pencil entirely by shaders (WebGL2, no image files), with randomly generated monsters. No
more 8-player PvP. Plan (phases P0–P7, what is kept and dropped, risks):
https://claude.ai/artifact/EBKD27Ab7jMzMAhmrxvXyr

### P0 — hand-drawn prototype ✅

- [x] `/proto.html` (`apps/web/src/proto/`): a seeded patch of land (pure generator, unit-tested),
      raymarched with trees, rocks and an SDF knight into a G-buffer, then a full-resolution pencil
      composite: paper, hatching anchored to the world, a second deeper pencil for shade, bare paper for
      light, sepia ink contours and a bold dark one for the hero, strokes that boil 6× a second, distance
      fading to blank paper
- [x] WASD camera-relative walking, Q / E or right-drag to turn, wheel zoom, click to swing; touch
      (left half walk, right half turn / tap swing); three palettes (1–3); adaptive resolution; fps readout
- [x] e2e `proto.spec.ts` (picture not blank, palettes differ, walking, swinging)
- [x] Richer terrain: 160×160, ridged mountains with snow, steep slopes drawn as cliffs, rivers and lakes,
      dirt paths, biomes (broadleaf forest, pine forest, meadow with flowers, dry scrub), bushes, rings of
      ruined standing stones; props packed `kind*16+size`, materials ground 1–9 / props 16–22 / hero 24–28
- [x] Palette: cream paper with warm pencils (palette 1, the default)
- [x] Gate: runs close to 60 fps on Ding's phone (2026-12-08, after the array-constructor fix in #27)

### P1 — new skeleton (in progress)

- [x] `/play.html` (`apps/web/src/play/`): single-player training on generated land. The rules are the
      shared sim unchanged (`stepWorld` at `SIM_DT` through `createFixedStepper`); the tile map comes from
      the terrain (`mapFromTerrain`), two dummies and a turret stand on open tiles near the spawn
- [x] Camera-relative walking in the sim: `MoveKeys.viewYaw` (missing = the old isometric mapping, so
      recordings and the arena are unchanged)
- [x] 3D mouse aim: a ray through the cursor picks a body under it (`pickBody`) or the ground point it
      meets (`groundHit`); camera is placed before aim every frame
- [x] Renderer: training dummies, turret, projectiles, ground marks (zone telegraphs, landed blows), hit
      flash, per-class colours on the knight model (class SDF models come in P2)
- [x] HUD: five skill slots with cooldown hatching, HP bar, floating damage numbers; 1–4 switch class
- [x] e2e `play.spec.ts`: all 4 classes use LMB / Q / E / R (`?training=fast`), blows land on the dummy,
      view-relative walking and dash
- [x] Right click + WASD: instant 3-tile hop in the held direction (2 s cooldown, stops at walls, 0.1 s
      i-frames; `PlayerInput.evade`, `EVADE` in `combatConfig.ts`); a bare right click does nothing, dragging
      still turns the camera (#31)
- [ ] Gate: Ding plays it and all 12 skills feel right; touch controls come in P6

- [x] The open-world game is now the home page `/` (was `/play.html`, which redirects to `/` on Vercel)

### P7 — cleanup (started early, Dec 2026)

- [x] Removed the PvP game: Phaser client (`apps/web/src/game`, `net`, `ui`), the Node game server
      (`apps/server`, Dockerfile, Render/Fly configs, load test), pixel-art tools and sheets, match and network
      code in `packages/shared` (`protocol.ts`, `match.ts`, `depth.ts`), and its browser tests. The shared
      combat sim stays: it drives the new game
- [ ] Render service and the `VITE_GAME_SERVER_URL` Vercel variable (outside the repo; Ding decides)

### dstack testbed — in-game reports (in progress)

- [x] 回報 button + form on the game page (bug / feature, title, description; game state attached), keys typed
      in it never reach the game; `POST /api/report` Vercel Function files a `player-report` issue
      (origin check, honeypot, size limits, daily cap counted on GitHub, `@mentions` broken)
- [x] dstack `ai-issue.yml` + issue forms: `ai-fix` label → issue playbook → `ai/` branch + PR link
- [x] Tests: `report/protocol.test.ts`, `report/intake.test.ts`, e2e `report.spec.ts`
- [ ] Setup by Ding: report token in Vercel, Claude GitHub App + `CLAUDE_CODE_OAUTH_TOKEN`, labels
      (`docs/PLAYER-REPORTS.md`)
- [ ] First end-to-end run: a report from production → issue → `ai-fix` → PR

## Later (pre-redesign notes)

Balance from playtesting; true side views (8 drawn directions) and skill-specific character poses can
come with feedback. Then Phase 7 — persistence & accounts.
