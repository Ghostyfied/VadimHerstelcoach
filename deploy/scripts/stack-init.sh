#!/bin/sh
# pnpm stack:init: prepares the local stack in deploy/ — the six secrets in secrets.local, the
# backup folder backups.local with mode 0700, made by the developer and not by the Docker daemon as
# root, and .env copied from local.env. Each step is left out when what it makes is already there;
# no secret is ever replaced.
set -eu

deploy=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)

if [ -e "$deploy/backups.local" ] && [ ! -d "$deploy/backups.local" ]; then
  echo 'stack-init.sh: deploy/backups.local is not a folder; move it away and run this again' >&2
  exit 1
fi

all_six=true
for name in postgres_password owner_db_password app_db_password second_step_key address_hash_key smtp_password; do
  [ -f "$deploy/secrets.local/$name" ] || all_six=false
done
if [ "$all_six" = true ]; then
  echo 'deploy/secrets.local already holds the six secrets; left as they are.'
else
  "$deploy/scripts/generate-secrets.sh" --local "$deploy/secrets.local"
fi

if [ -e "$deploy/backups.local" ]; then
  echo 'deploy/backups.local is there; left as it is.'
else
  mkdir -m 0700 -- "$deploy/backups.local"
  echo 'made deploy/backups.local'
fi

if [ -e "$deploy/.env" ]; then
  echo 'deploy/.env is there; left as it is.'
else
  cp -- "$deploy/local.env" "$deploy/.env"
  echo 'copied deploy/local.env to deploy/.env'
fi
