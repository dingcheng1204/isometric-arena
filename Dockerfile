# Game server image (apps/server). Used by Render now (render.yaml) and by Fly.io later (fly.toml).
# The server is bundled by esbuild into one file (ws and @arena/shared included), so the runtime image
# needs nothing but Node.

FROM node:22-slim AS build
WORKDIR /repo
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
# Only the server workspace and what it needs; skips Phaser, Playwright, etc.
RUN npm ci -w @arena/server -w @arena/shared --include-workspace-root=false --no-audit --no-fund
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/server apps/server
RUN npm run build -w @arena/server

FROM node:22-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /repo/apps/server/dist/server.mjs ./server.mjs
USER node
# Hosts set PORT (Render: 10000); 8787 otherwise.
ENV PORT=8787
EXPOSE 8787
CMD ["node", "server.mjs"]
