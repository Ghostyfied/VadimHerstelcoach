# The server image, built from the repository root:
#   docker build -f deploy/server.Dockerfile .
# It runs the TypeScript source with Node.js in the workspace layout, with production dependencies
# only, Debian 12's ffmpeg for the uploaded videos, and the PostgreSQL 16 client tools for the
# backup and the restore. The base names its Debian release, bookworm: ffmpeg is that release's
# package, and the converter's tests are checked on its version (docs/references/ffmpeg.md).

FROM node:24.23.0-bookworm-slim AS build
RUN npm install --global pnpm@10.33.0
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile --prod --filter @herstelcoach/api...

FROM node:24.23.0-bookworm-slim
# ffmpeg from the release's own sources, installed before the PostgreSQL repository is added.
RUN apt-get update \
  && apt-get install --yes --no-install-recommends ffmpeg \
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
  && rm -rf /var/lib/apt/lists/* \
  && install -d -o node -g node -m 0700 /videos
# Where the ffmpeg package puts the two programs. /videos is where the Compose files mount the video
# volume: Docker gives a new volume the folder's owner and mode, so the server can write there.
ENV FFMPEG_PATH=/usr/bin/ffmpeg FFPROBE_PATH=/usr/bin/ffprobe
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
