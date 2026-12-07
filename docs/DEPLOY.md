# Deploying the game server

The web client is on Vercel (see `docs/dinxnai/ship.md`). The game server (`apps/server`) needs a host that
keeps a process and WebSocket connections alive, so it runs elsewhere. One `Dockerfile` serves every host:
it bundles the server into a single `server.mjs` (no `node_modules` at runtime).

## Now: Render free plan (`render.yaml`)

No credit card. Good for testing with a handful of players.

**Live:** service `isometric-arena-server-2oog` (Blueprint `isometric-arena`, Singapore) —
`wss://isometric-arena-server-2oog.onrender.com/play`, health `https://isometric-arena-server-2oog.onrender.com/healthz`.
Vercel `VITE_GAME_SERVER_URL` (Production + Preview) points there; the deployed-site e2e uses it too.

- Sleeps after 15 minutes without traffic; the next connection wakes it in about a minute. The client
  keeps retrying and shows "the game server may be waking up".
- 750 free instance hours per workspace per month (one always-on service fits).
- Region: Singapore (closest Render region to Taiwan).

**One-time setup (owner):** Render dashboard → **New → Blueprint** → connect GitHub → pick
`dingcheng1204/isometric-arena` → Apply. Render reads `render.yaml`, builds the Dockerfile and deploys
`isometric-arena-server`; after that every push to `main` that touches the server redeploys it.

Then set the URL in Vercel (done by the agent through the Vercel connector):
`VITE_GAME_SERVER_URL = wss://<service>.onrender.com/play` for Production and Preview, and redeploy.

Changes outside the `buildFilter` paths (e.g. only `.dockerignore`) don't redeploy on their own: trigger a
deploy from the Render dashboard (or the Render connector).

Check: `https://<service>.onrender.com/healthz` → `{"ok":true,...,"version":"<commit>"}`.

Allowed browser origins (`ALLOWED_ORIGINS` in `render.yaml`): production
`https://isometric-arena.vercel.app` and every preview `https://isometric-arena-*-ding-4ed7.vercel.app`.

## Later: Fly.io (`fly.toml`)

When the game opens to outside players: Fly.io's free allowance needs a card, machines stop when idle and
start on the next connection (no one-minute wait), Tokyo region. Steps: `fly launch --copy-config
--no-deploy`, `fly deploy`, point `VITE_GAME_SERVER_URL` at `wss://isometric-arena-server.fly.dev/play`,
then suspend the Render service.

## Load test

Bots play real matches over WebSockets and check that every room's results match the events:

```sh
npm run bots -w @arena/server -- --url ws://localhost:8787/play --rooms 8 --match 30
npm run bots -w @arena/server -- --url wss://isometric-arena-server-2oog.onrender.com/play \
  --origin https://isometric-arena.vercel.app --rooms 1 --match 30
```

It prints each room's ranking and the server's tick time (avg / worst, from `/healthz`) while they played.

Against the deployed server, run the **Load test (bots)** workflow from the Actions tab (inputs: URL, rooms,
match length); this machine's shell can't reach the host, GitHub's runners can.

## Local

```sh
npm run dev -w @arena/server          # ws://localhost:8787/play, health http://localhost:8787/healthz
npm run dev                           # client; open http://localhost:5173/?server=ws://localhost:8787/play
```

URL options: `?server=<ws url>` picks a server, `?room=party` joins a private room, `?offline` forces the
offline training ground, `?name=Ding`
sets your name.
