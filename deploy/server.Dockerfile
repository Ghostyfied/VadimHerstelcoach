# The server image, built from the repository root:
#   docker build -f deploy/server.Dockerfile .
# It runs the TypeScript source with Node.js in the workspace layout, with production dependencies
# only and the PostgreSQL 16 client tools for the backup and the restore.

FROM node:24.23.0-slim AS build
RUN npm install --global pnpm@10.33.0
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile --prod --filter @herstelcoach/api...

FROM node:24.23.0-slim
RUN apt-get update \
  && apt-get install --yes --no-install-recommends ca-certificates curl \
  && install -d /usr/share/postgresql-common/pgdg \
  && curl --fail --silent --show-error --location --proto '=https' --tlsv1.2 \
    --output /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc \
    https://www.postgresql.org/media/keys/ACCC4CF8.asc \
  && echo 'deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt bookworm-pgdg main' \
    > /etc/apt/sources.list.d/pgdg.list \
  && apt-get update \
  && apt-get install --yes --no-install-recommends postgresql-client-16 \
  && apt-get purge --yes --auto-remove curl \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /app/node_modules node_modules
COPY --from=build /app/apps/api/node_modules apps/api/node_modules
COPY --from=build /app/packages/shared/node_modules packages/shared/node_modules
COPY package.json THIRD-PARTY-NOTICES.md ./
COPY apps/api/package.json apps/api/
COPY apps/api/src apps/api/src
COPY packages/shared packages/shared
COPY deploy/scripts deploy/scripts
COPY deploy/db/*.sql deploy/db/
USER node
CMD ["node", "apps/api/src/server.ts"]
