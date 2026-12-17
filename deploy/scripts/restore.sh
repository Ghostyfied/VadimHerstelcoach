#!/bin/sh
# Restores a backup that backup.sh made: its dump into the empty database PGDATABASE names, as the
# owner role, in one transaction — the restore's checks, the backup's SQL, the database-level
# rights, and the ending of every session and open link — and the run's video folder beside the
# dump, <the dump's name without .dump>.videos, into the empty video directory VIDEO_DIR. Then
# prints a line for each exercise whose ready video has no file, and their count as its last line.
# With --without-videos it restores the database alone, into whatever VIDEO_DIR holds, and writes
# nothing there, so VIDEO_DIR need only be readable; every ready video without its file in
# VIDEO_DIR is listed. A file counts as the server serves one: a regular file the restoring user
# can read, neither it nor its organisation folder a link.
# A restore of a backup that backup.sh made, refused or failed before its load commits, changes
# nothing; one that fails to move the videos into place after the load committed leaves the
# database restored, lists the exercises left without their file, and exits 1. The checks after
# the load are a tripwire for a damaged or altered backup, not a proof against one written to pass
# them.
# Reads only PGHOST, PGPORT, PGUSER, PGPASSWORD, PGDATABASE, VIDEO_DIR and its arguments.
set -eu
umask 077

usage() {
  echo 'usage: restore.sh [--without-videos] <backup file>' >&2
  exit 2
}

with_videos=yes
if [ "$#" -eq 2 ] && [ "$1" = --without-videos ]; then
  with_videos=no
  shift
fi
[ "$#" -eq 1 ] || usage
case $1 in
  -*) usage ;;
esac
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

: "${VIDEO_DIR:?VIDEO_DIR must name the video directory}"
if [ ! -d "$VIDEO_DIR" ] || [ ! -r "$VIDEO_DIR" ] || [ ! -x "$VIDEO_DIR" ]; then
  echo "restore.sh cannot read the folder VIDEO_DIR names: $VIDEO_DIR" >&2
  exit 1
fi
if [ "$with_videos" = yes ] && [ ! -w "$VIDEO_DIR" ]; then
  echo "restore.sh cannot write the folder VIDEO_DIR names: $VIDEO_DIR" >&2
  exit 1
fi
# As the database may hold no relation, the video directory the videos are restored into may hold
# nothing of a library: only the server's own incoming/, from which nothing is served. Without the
# videos nothing is written there, and what it holds is kept.
if [ "$with_videos" = yes ]; then
  taken=$(find "$VIDEO_DIR/." ! -name . -prune ! \( -name incoming -type d \) -print -quit)
  if [ -n "$taken" ]; then
    # The name may have been written by a server taken over: shown without control characters.
    taken=$(printf '%s' "${taken##*/}" | LC_ALL=C tr -c '[:print:]' '?')
    echo "restore refused: the video directory $VIDEO_DIR is not empty; it holds $taken" >&2
    exit 1
  fi
fi

videos=${file%.dump}.videos
if [ "$with_videos" = yes ]; then
  if [ -L "$videos" ] || [ ! -d "$videos" ]; then
    echo "restore refused: the backup's video folder $videos is not there as a folder; put it beside its dump, or restore without the videos with --without-videos, after which every uploaded video is listed as missing" >&2
    exit 1
  fi
  if [ ! -r "$videos" ] || [ ! -x "$videos" ]; then
    echo "restore.sh cannot read the backup's video folder $videos" >&2
    exit 1
  fi
fi

db=$(dirname -- "$0")/../db
sql=$(mktemp /tmp/herstelcoach-restore.XXXXXXXX)
staging=
trap 'rm -f -- "$sql"; if [ -n "$staging" ]; then rm -rf -- "$staging"; fi' EXIT
trap 'exit 1' HUP INT TERM

h='[0-9a-f]'
h4=$h$h$h$h
uuid=$h4$h4-$h4-$h4-$h4-$h4$h4$h4

# The videos are copied first into a folder inside the video directory, on its file system, and
# moved into place once the database is restored: the regular files named
# <organisation id>/<video id>.mp4, nothing through a link. Each copy is a file of its own, never
# a link to the backup's, owned by the user that restores and kept from others.
if [ "$with_videos" = yes ]; then
  # Named only once made, so that the exit never removes a folder of that name this run did not
  # make.
  mkdir -- "$VIDEO_DIR/.herstelcoach-restore.$$.partial"
  staging="$VIDEO_DIR/.herstelcoach-restore.$$.partial"
  for folder in "$videos"/$uuid; do
    if [ -L "$folder" ] || [ ! -d "$folder" ]; then
      continue
    fi
    if [ ! -r "$folder" ] || [ ! -x "$folder" ]; then
      echo "restore.sh cannot read the video folder $folder" >&2
      exit 1
    fi
    organisation=${folder##*/}
    for video in "$folder"/$uuid.mp4; do
      if [ -L "$video" ] || [ ! -f "$video" ]; then
        continue
      fi
      if [ ! -d "$staging/$organisation" ]; then
        mkdir -- "$staging/$organisation"
      fi
      copy="$staging/$organisation/${video##*/}"
      cp -P -- "$video" "$copy"
      # A link that took the file's place meanwhile was copied as a link: removed.
      if [ -L "$copy" ] || [ ! -f "$copy" ]; then
        rm -f -- "$copy"
        continue
      fi
      chmod 0600 -- "$copy"
    done
  done
fi

# A damaged or truncated backup fails here, before the database is touched.
pg_restore --file="$sql" -- "$file"

psql -X -v ON_ERROR_STOP=1 --single-transaction \
  -v owner_role=herstelcoach_owner -v app_role=herstelcoach_app \
  -f "$db/restore-check.sql" -f "$sql" -f "$db/database-rights.sql" \
  -f "$db/end-sessions-and-links.sql"

# Prints a line for each exercise of the restored database whose ready video has no file in
# VIDEO_DIR, and their count. The rows are read past no policy and with no function the backup
# made. A file counts only as the server serves one: a regular file it can read, neither it nor its
# organisation folder a link.
list_missing() {
  ready=$(psql -X -q -A -t -F ' ' -v ON_ERROR_STOP=1 \
    -c 'set search_path = pg_catalog, pg_temp' -c 'set row_security = off' \
    -c "select id, organisation_id, video_id from public.exercises where video_state = 'ready' order by organisation_id, id")
  missing=0
  while read -r exercise organisation video; do
    if [ -z "$exercise" ]; then
      continue
    fi
    held="$VIDEO_DIR/$organisation"
    served="$held/$video.mp4"
    if [ -L "$held" ] || [ ! -d "$held" ] || [ -L "$served" ] || [ ! -f "$served" ] ||
      [ ! -r "$served" ]; then
      echo "video file missing: exercise $exercise of organisation $organisation, video $video"
      missing=$((missing + 1))
    fi
  done <<EOF
$ready
EOF
  echo "restore.sh: exercises with a ready video but no file: $missing"
}

if [ -n "$staging" ]; then
  for folder in "$staging"/$uuid; do
    if [ -d "$folder" ] && ! mv -T -- "$folder" "$VIDEO_DIR/${folder##*/}"; then
      echo "restore.sh restored the database but could not move every video into $VIDEO_DIR" >&2
      list_missing
      exit 1
    fi
  done
fi

list_missing
