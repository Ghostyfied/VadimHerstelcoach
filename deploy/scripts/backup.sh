#!/bin/sh
# Writes one backup to BACKUP_DIR: the database as herstelcoach-<YYYYMMDDTHHMMSSZ>.dump and, beside
# it, the folder herstelcoach-<the same stamp>.videos with every organisation's video files of
# VIDEO_DIR as <organisation id>/<video id>.mp4. Keeps the newest 14 dumps, each with its folder,
# and prints the new dump's name and size.
# Reads only PGHOST, PGPORT, PGUSER, PGPASSWORD, PGDATABASE, BACKUP_DIR and VIDEO_DIR.
set -eu
umask 077

: "${BACKUP_DIR:?BACKUP_DIR must name the folder the backups are written to}"
: "${VIDEO_DIR:?VIDEO_DIR must name the folder of the video files}"

# 16.10 is the first release whose dumps mark their SQL so that psql refuses meta-commands in it.
found=$(pg_dump --version 2>/dev/null) || found='no pg_dump on PATH'
major=$(printf '%s\n' "$found" | sed -n 's/^pg_dump (PostgreSQL) \([0-9][0-9]*\)\.\([0-9][0-9]*\).*$/\1/p')
minor=$(printf '%s\n' "$found" | sed -n 's/^pg_dump (PostgreSQL) \([0-9][0-9]*\)\.\([0-9][0-9]*\).*$/\2/p')
if [ "$major" != 16 ] || [ "$minor" -lt 10 ]; then
  echo "backup.sh needs pg_dump 16.10 or later within version 16; found: $found" >&2
  exit 1
fi

# A folder that cannot be listed would give a backup without its videos.
if [ ! -d "$VIDEO_DIR" ] || [ ! -r "$VIDEO_DIR" ] || [ ! -x "$VIDEO_DIR" ]; then
  echo "backup.sh cannot read the folder VIDEO_DIR names: $VIDEO_DIR" >&2
  exit 1
fi

# A run that was killed left its partial file and folder: removed once they are a day old, when
# no run is still writing them.
find "$BACKUP_DIR/." ! -name . -prune -name '.herstelcoach-*.partial' -mtime +0 -exec rm -rf -- {} +

stamp=$(date -u +%Y%m%dT%H%M%SZ)
name="herstelcoach-$stamp.dump"
videos="herstelcoach-$stamp.videos"
# The process number keeps two runs in the same second apart.
partial="$BACKUP_DIR/.herstelcoach-$stamp.$$.partial"
partial_videos="$BACKUP_DIR/.herstelcoach-$stamp.$$.videos.partial"
# The dump's path once this run has named it, until its folder is named too.
named=

# A failed or stopped run leaves no partial file or folder behind, and no dump without its folder.
trap 'rm -f -- "$partial"; rm -rf -- "$partial_videos"; if [ -n "$named" ]; then rm -f -- "$named"; fi' EXIT
trap 'exit 1' HUP INT TERM

h='[0-9a-f]'
h4=$h$h$h$h
uuid=$h4$h4-$h4-$h4-$h4-$h4$h4$h4
stamped='herstelcoach-[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]T[0-9][0-9][0-9][0-9][0-9][0-9]Z'

# The previous completed run: the newest dump with its video folder beside it. A run that failed
# left no dump, or no folder, so it is never linked from.
previous=
for file in "$BACKUP_DIR"/$stamped.dump; do
  if [ -f "$file" ] && [ -d "${file%.dump}.videos" ] && [ ! -L "${file%.dump}.videos" ]; then
    previous=${file%.dump}.videos
  fi
done

# Puts in the run's folder each video file it does not hold yet: the regular files named
# <organisation id>/<video id>.mp4 in VIDEO_DIR, so never incoming/, and nothing through a link. A
# file the previous completed run holds is a hard link to that run's file; any other is copied
# (-P: a link that took the file's place meanwhile is copied as a link, then removed) and given the
# dumps' mode, whatever the source's was. A video removed while it is copied is left out, as one
# removed before.
copy_videos() {
  for folder in "$VIDEO_DIR"/$uuid; do
    if [ -L "$folder" ] || [ ! -d "$folder" ]; then
      continue
    fi
    if [ ! -r "$folder" ] || [ ! -x "$folder" ]; then
      echo "backup.sh cannot read the video folder $folder" >&2
      exit 1
    fi
    organisation=${folder##*/}
    for video in "$folder"/$uuid.mp4; do
      copy="$partial_videos/$organisation/${video##*/}"
      if [ -L "$video" ] || [ ! -f "$video" ] || [ -e "$copy" ]; then
        continue
      fi
      if [ ! -d "$partial_videos/$organisation" ]; then
        mkdir -- "$partial_videos/$organisation"
      fi
      kept="$previous/$organisation/${video##*/}"
      if [ -n "$previous" ] && [ -f "$kept" ] && [ ! -L "$kept" ]; then
        cp -l -P -- "$kept" "$copy"
      elif ! failure=$(cp -P -- "$video" "$copy" 2>&1); then
        rm -f -- "$copy"
        if [ -e "$video" ] || [ -L "$video" ]; then
          printf '%s\n' "$failure" >&2
          exit 1
        fi
      elif [ -L "$copy" ] || [ ! -f "$copy" ]; then
        rm -f -- "$copy"
      else
        chmod 0600 -- "$copy"
      fi
    done
  done
}

# Copied before the dump and once more after it, so that a video that became ready meanwhile is
# held.
mkdir -- "$partial_videos"
copy_videos
pg_dump --format=custom --file="$partial"
copy_videos

# A link fails where a rename would replace a backup of the same name.
if ! ln -- "$partial" "$BACKUP_DIR/$name"; then
  echo "backup.sh could not name the backup $name; nothing was overwritten" >&2
  exit 1
fi
named="$BACKUP_DIR/$name"
rm -f -- "$partial"
# Named after the dump, whose name no other run can have taken, and never moved into a folder of
# that name (-T).
if ! mv -T -- "$partial_videos" "$BACKUP_DIR/$videos"; then
  echo "backup.sh could not name the video folder $videos; its dump is removed" >&2
  exit 1
fi
named=

# The names sort by time, oldest first. Only names in the stamp format count, and the backup this
# run made is kept even when the clock is behind the newest name. A dump goes with its folder; a
# file the folder shares with a newer run stays there, as a hard link.
set -- "$BACKUP_DIR"/$stamped.dump
excess=$(($# - 14))
for file do
  if [ "$excess" -gt 0 ] && [ "$file" != "$BACKUP_DIR/$name" ]; then
    rm -f -- "$file"
    rm -rf -- "${file%.dump}.videos"
    excess=$((excess - 1))
  fi
done
# A folder whose dump is gone — a run stopped between the two removals above — goes too. Only
# names in the stamp format count.
for folder in "$BACKUP_DIR"/$stamped.videos; do
  if [ -d "$folder" ] && [ ! -e "${folder%.videos}.dump" ]; then
    rm -rf -- "$folder"
  fi
done

size=$(wc -c < "$BACKUP_DIR/$name")
echo "$name $((size)) bytes"
