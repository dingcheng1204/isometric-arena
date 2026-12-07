# Network protocol (v1, Phase 3)

Own Node.js + `ws` server (`apps/server`), server-authoritative. Types, limits and validation live in
`packages/shared/src/protocol.ts`, so client and server share them. JSON over one WebSocket per player.

## Timing

| What              | Rate             | Why                                                                                           |
| ----------------- | ---------------- | --------------------------------------------------------------------------------------------- |
| Simulation        | 60 Hz (`SIM_DT`) | Same step as the client, so client prediction runs the exact same code with the exact same dt |
| Snapshots         | 20 Hz            | Every 3rd tick; remote players are interpolated 100 ms behind                                 |
| Client input send | every frame      | Inputs (one per sim step, with `seq`) are batched and flushed once per rendered frame         |
| Ping              | every 2 s        | Round-trip time for the HUD                                                                   |
| Heartbeat         | every 5 s        | WebSocket ping; a connection that misses one is closed                                        |

## Connection

1. Client opens `wss://<game-host>/play`. The server refuses the upgrade (403) if the browser `Origin` is not
   in `ALLOWED_ORIGINS` (patterns with `*` allowed, e.g. every Vercel preview of the project).
2. Client → `hello { protocol: 1, name, resumeToken?, room? }` within 5 s.
3. Server → `welcome { protocol, playerId, roomId, resumeToken, simHz, snapshotHz, world, names }`. The
   full world is sent once; the client builds its model from it.
4. Joining picks the first public room with a free slot (8 players per room), or opens a new one. With
   `room` (lowercase letters, digits, dashes, ≤ 24; from `?room=` in the page URL) the player joins or opens
   that private room instead; a full private room answers `error { code: 'full' }` and close code 4004.
5. If the socket drops, the player stays in the world for 30 s, **away**: standing still, and can't be hit,
   damaged or targeted. A `hello` with the `resumeToken` (kept in `sessionStorage`, so a page reload resumes)
   gets the same player back, and starts a fresh input sequence (`seq` may restart at 1). The client
   reconnects with exponential backoff (0.5 s → 10 s).
6. Protocol mismatch → `error { code: 'protocol' }` and close code 4003 (the client stops retrying).

## Client → server

| Type    | Payload                                                                                                                      | Notes                                                                                                                                                                       |
| ------- | ---------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `hello` | `{ protocol, name, resumeToken?, room?, matchSeconds?, classId? }`                                                           | name sanitised, ≤ 16 chars; `room` private room; `matchSeconds` (30–600) its match length if this hello opens it; `classId` knight / ranger / mage / rogue (default ranger) |
| `input` | `{ inputs: PlayerInput[] }` — each `{ seq, up, down, left, right, aimAngle, attack, skill, dash, ability?, ult?, aimDist? }` | ≤ 30 per message; one per sim step. `ability` = E, `ult` = R, `aimDist` = tiles to the aimed point (capped at 20)                                                           |
| `class` | `{ classId }`                                                                                                                | Phase 6b: switch class — at once outside a running match, otherwise at the player's next respawn                                                                            |
| `ping`  | `{ clientTime }`                                                                                                             |                                                                                                                                                                             |

Inputs are validated field by field (`parseInput`); unknown fields are dropped, bad messages counted (20 →
disconnect). Messages are capped at 8 KB.

## Server → client

| Type       | Payload                                                                                                        |
| ---------- | -------------------------------------------------------------------------------------------------------------- |
| `welcome`  | see above                                                                                                      |
| `snapshot` | `{ tick, time, ackSeq, fighters, projectiles, events, match, names? }` (`names` only when someone joined/left) |
| `pong`     | `{ clientTime, serverTime }`                                                                                   |
| `error`    | `{ code: 'protocol' \| 'full' \| 'bad-message' \| 'not-joined', message }`                                     |

## Matches

Every room runs matches (`match` in `welcome` and every snapshot: `{ phase, phaseEndsAt, number, results }`,
times in server world seconds): **waiting** (fewer than 2 connected players; free practice with training
dummies) → **countdown** (5 s) → **playing** (5 min, or the private room's length) → **results** (12 s, final
ranking in `results`) → countdown again, or waiting. During countdown and results the server still consumes and
acks inputs but applies none (a player sits the tick out), so the client stops predicting then too. The match
start resets every player (stats, health, cooldowns, a spawn each); the server computes the ranking when the
clock runs out. Servers from before Phase 5 send no `match`: clients treat that as free play.

## Inputs on the server: exactly once, never invented

Each player has an input queue. Every tick the server applies **one** queued input per player — never
repeats one and never makes one up. A player whose next input hasn't arrived **sits the tick out** (`null`
in `InputsById`: no movement, velocity kept). The server waits until 2 inputs are queued before applying a
player's input (jitter buffer: absorbs uneven delivery). The queue holds at most 16 inputs (~0.27 s); older
ones are dropped after a long stall.

Because the server applies exactly the inputs the client predicted with, in the same order, with the same
`dt` and the same code (`applyPlayerStep`), prediction matches the server exactly while nothing else
touches the player (tested: `room.test.ts`, `netModel.test.ts`, and the e2e correction check).

## Client: prediction, reconciliation, interpolation (`apps/web/src/net/netModel.ts`)

- **Local player**: each sim step runs `applyPlayerStep` locally and keeps the input in a pending list.
- **Reconciliation**: on each snapshot, drop pending inputs with `seq ≤ ackSeq`, reset the local player to
  the server's state and replay the rest. Any visual jump is smoothed out over a few frames (snapped if
  > 1.5 tiles).
- **Remote players**: drawn 100 ms behind the server clock, interpolated between the two snapshots around
  that time. Projectiles are extrapolated from their velocity.
- **Clock**: server time is estimated from snapshot times with a smoothed offset.

## Hosting

Vercel can't hold WebSockets or run a tick loop, so the server runs separately: Render free plan now, Fly.io
later (same Dockerfile). The web client reads the server URL from `VITE_GAME_SERVER_URL`. See `DEPLOY.md`.
