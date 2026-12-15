#!/bin/sh
# Writes one backup of the database to BACKUP_DIR as herstelcoach-<YYYYMMDDTHHMMSSZ>.dump, keeps
# the newest 14 there, and prints the new file's name and size.
# Reads only PGHOST, PGPORT, PGUSER, PGPASSWORD, PGDATABASE and BACKUP_DIR.
set -eu
umask 077

: "${BACKUP_DIR:?BACKUP_DIR must name the folder the backups are written to}"

# 16.10 is the first release whose dumps mark their SQL so that psql refuses meta-commands in it.
found=$(pg_dump --version 2>/dev/null) || found='no pg_dump on PATH'
major=$(printf '%s\n' "$found" | sed -n 's/^pg_dump (PostgreSQL) \([0-9][0-9]*\)\.\([0-9][0-9]*\).*$/\1/p')
minor=$(printf '%s\n' "$found" | sed -n 's/^pg_dump (PostgreSQL) \([0-9][0-9]*\)\.\([0-9][0-9]*\).*$/\2/p')
if [ "$major" != 16 ] || [ "$minor" -lt 10 ]; then
  echo "backup.sh needs pg_dump 16.10 or later within version 16; found: $found" >&2
  exit 1
fi

stamp=$(date -u +%Y%m%dT%H%M%SZ)
name="herstelcoach-$stamp.dump"
partial="$BACKUP_DIR/.herstelcoach-$stamp.partial"

# A failed or stopped run leaves no partial file behind.
trap 'rm -f -- "$partial"' EXIT
trap 'exit 1' HUP INT TERM

pg_dump --format=custom --file="$partial"
mv -- "$partial" "$BACKUP_DIR/$name"

# The names sort by time, oldest first: remove all but the last 14.
set -- "$BACKUP_DIR"/herstelcoach-*.dump
while [ "$#" -gt 14 ]; do
  rm -f -- "$1"
  shift
done

size=$(wc -c < "$BACKUP_DIR/$name")
echo "$name $((size)) bytes"
