# Network protocol (draft — implemented in Phase 3)

Own Node.js + `ws` server, server-authoritative. Nothing here is built yet; this is the plan the Phase 3
work starts from. Message types will live in `packages/shared/src/protocol.ts` so both sides share them.

## Principles

- Clients send **intents** (keys held, aim angle, "use skill Q") with a sequence number. Never results.
- The server runs `@arena/shared` at **30 ticks/s**, decides movement, collision, hits, damage, deaths.
- The server broadcasts **snapshots** at ~15–20 Hz plus discrete **events** (hit, death, respawn, kill feed).
- Local player: client-side prediction + reconciliation against the last acknowledged input `seq`.
- Remote players: interpolation ~100 ms behind the newest snapshot.
- JSON first; switch to binary / delta encoding only if measurements say so.

## Connection

1. Client opens `wss://<game-host>/play`.
2. `hello { protocol: 1, name, classId, resumeToken? }`
3. Server replies `welcome { playerId, roomId, resumeToken, tickRate, map: mapId, you: PlayerState }`.
4. Room fills up to 8 players; joining picks any room with a free slot (no matchmaking rating in v1).
5. Heartbeat every 5 s; no message for 15 s → disconnect.
6. Reconnect within 30 s with `resumeToken` → same player, same stats.

## Client → server

| Type     | Payload                                                                           | Rate                                         |
| -------- | --------------------------------------------------------------------------------- | -------------------------------------------- |
| `input`  | `{ seq, up, down, left, right, aimAngle }`                                        | every sim step with a change, at least 10 Hz |
| `action` | `{ seq, kind: 'attack' \| 'skillQ' \| 'skillE' \| 'skillR' \| 'dash', aimAngle }` | on press                                     |
| `ping`   | `{ t }`                                                                           | 1 Hz                                         |

## Server → client

| Type       | Payload                                                                                    |
| ---------- | ------------------------------------------------------------------------------------------ |
| `snapshot` | `{ tick, ackSeq, players: [{ id, x, y, vx, vy, hp, alive, facing }], projectiles: [...] }` |
| `event`    | `{ tick, kind: 'hit' \| 'death' \| 'respawn' \| 'kill', ... }`                             |
| `match`    | `{ status: 'waiting' \| 'countdown' \| 'playing' \| 'finished', remainingMs, scoreboard }` |
| `pong`     | `{ t, serverTime }`                                                                        |

`ackSeq` is the last input `seq` the server applied for the receiving player; the client drops older
buffered inputs and replays newer ones on top of the server position (reconciliation).

## Hosting

Vercel can't hold WebSockets or run a tick loop, so the server deploys separately (Fly.io / Railway /
Render — decided in Phase 3). The web client reads the server URL from `VITE_GAME_SERVER_URL`.
