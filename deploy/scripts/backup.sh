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

# A run that was killed left its partial file: removed once it is a day old, when no run is still
# writing it.
find "$BACKUP_DIR/." ! -name . -prune -name '.herstelcoach-*.partial' -mtime +0 -exec rm -f -- {} +

stamp=$(date -u +%Y%m%dT%H%M%SZ)
name="herstelcoach-$stamp.dump"
# The process number keeps two runs in the same second apart.
partial="$BACKUP_DIR/.herstelcoach-$stamp.$$.partial"

# A failed or stopped run leaves no partial file behind.
trap 'rm -f -- "$partial"' EXIT
trap 'exit 1' HUP INT TERM

pg_dump --format=custom --file="$partial"
# A link fails where a rename would replace a backup of the same name.
if ! ln -- "$partial" "$BACKUP_DIR/$name"; then
  echo "backup.sh could not name the backup $name; nothing was overwritten" >&2
  exit 1
fi
rm -f -- "$partial"

# The names sort by time, oldest first. Only names in the stamp format count, and the backup this
# run made is kept even when the clock is behind the newest name.
set -- "$BACKUP_DIR"/herstelcoach-[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]T[0-9][0-9][0-9][0-9][0-9][0-9]Z.dump
excess=$(($# - 14))
for file do
  if [ "$excess" -gt 0 ] && [ "$file" != "$BACKUP_DIR/$name" ]; then
    rm -f -- "$file"
    excess=$((excess - 1))
  fi
done

size=$(wc -c < "$BACKUP_DIR/$name")
echo "$name $((size)) bytes"
