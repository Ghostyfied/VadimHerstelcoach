#!/bin/sh
# Restores a backup that backup.sh made into the empty database PGDATABASE names, as the owner
# role, in one transaction: the restore's checks, the backup's SQL, the database-level rights, and
# the ending of every session and open link. A refused or failed restore of a backup that backup.sh
# made changes nothing; the checks after the load are a tripwire for a damaged or altered backup,
# not a proof against one written to pass them.
# Reads only PGHOST, PGPORT, PGUSER, PGPASSWORD, PGDATABASE and the backup file's path.
set -eu
umask 077

if [ "$#" -ne 1 ]; then
  echo 'usage: restore.sh <backup file>' >&2
  exit 2
fi
file=$1

# 16.10 is the first release whose pg_restore marks a dump's SQL so that psql refuses
# meta-commands in it.
for tool in pg_restore psql; do
  found=$("$tool" --version 2>/dev/null) || found="no $tool on PATH"
  major=$(printf '%s\n' "$found" | sed -n "s/^$tool (PostgreSQL) \([0-9][0-9]*\)\.\([0-9][0-9]*\).*\$/\1/p")
  minor=$(printf '%s\n' "$found" | sed -n "s/^$tool (PostgreSQL) \([0-9][0-9]*\)\.\([0-9][0-9]*\).*\$/\2/p")
  if [ "$major" != 16 ] || [ "$minor" -lt 10 ]; then
    echo "restore.sh needs $tool 16.10 or later within version 16; found: $found" >&2
    exit 1
  fi
done

db=$(dirname -- "$0")/../db
sql=$(mktemp /tmp/herstelcoach-restore.XXXXXXXX)
trap 'rm -f -- "$sql"' EXIT
trap 'exit 1' HUP INT TERM

# A damaged or truncated backup fails here, before the database is touched.
pg_restore --file="$sql" -- "$file"

psql -X -v ON_ERROR_STOP=1 --single-transaction \
  -v owner_role=herstelcoach_owner -v app_role=herstelcoach_app \
  -f "$db/restore-check.sql" -f "$sql" -f "$db/database-rights.sql" \
  -f "$db/end-sessions-and-links.sql"
