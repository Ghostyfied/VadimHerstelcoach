# The proxy image, built from the repository root:
#   docker build -f deploy/proxy.Dockerfile .
# Caddy with the built web app.

FROM node:24.23.0-slim AS build
RUN npm install --global pnpm@10.33.0
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile --filter @herstelcoach/web...
COPY tsconfig.base.json ./
COPY apps/web apps/web
COPY packages/shared packages/shared
# Vite's build with this image's Node.js: pnpm run would act on useNodeVersion.
WORKDIR /app/apps/web
RUN node node_modules/vite/bin/vite.js build

FROM caddy:2
COPY --from=build /app/apps/web/dist /srv
COPY deploy/proxy/Caddyfile /etc/caddy/Caddyfile
RUN SITE_ADDRESS=example.com caddy validate --config /etc/caddy/Caddyfile
