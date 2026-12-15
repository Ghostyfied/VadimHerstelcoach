#!/bin/sh
# generate-secrets.sh [--local] <folder>: writes the stack's six secret files into <folder>. The
# three database passwords are 64 hexadecimal characters and the two keys 32 random bytes in
# base64, from openssl rand. The mail password is asked for and not shown, or read from standard
# input when that is not a terminal; with --local, a random one is used, which the local mail
# viewer accepts.
#
# It refuses a folder that already holds any of the six, a folder that holds anything else, and a
# path that is not a folder. A folder that does not exist is made; an empty one is taken. Its mode
# is 0700 before the first file is written, and each file has mode 0444 and no trailing newline.
# It prints the names of the files it wrote, never a value.
set -eu
umask 077
set -C

usage() {
  echo 'usage: generate-secrets.sh [--local] <folder>' >&2
  exit 2
}

refuse() {
  echo "generate-secrets.sh: $1" >&2
  exit 1
}

random_mail_password=false
if [ "${1:-}" = --local ]; then
  random_mail_password=true
  shift
fi
[ "$#" -eq 1 ] && [ -n "$1" ] || usage
folder=$1

if [ -L "$folder" ] || { [ -e "$folder" ] && [ ! -d "$folder" ]; }; then
  refuse "$folder is not a folder; nothing was written"
fi
if [ -d "$folder" ]; then
  for name in postgres_password owner_db_password app_db_password second_step_key address_hash_key smtp_password; do
    if [ -e "$folder/$name" ] || [ -L "$folder/$name" ]; then
      refuse "$folder already holds secrets, and none is replaced: the database keeps the passwords it was first given"
    fi
  done
  contents=$(ls -A -- "$folder")
  if [ -n "$contents" ]; then
    refuse "$folder holds other files; give an empty folder or one that does not exist"
  fi
fi

if [ "$random_mail_password" = false ]; then
  mail_password=''
  if [ -t 0 ]; then
    printf 'Your email service'"'"'s password (not shown): ' >&2
    trap 'stty echo' EXIT
    trap 'exit 1' HUP INT TERM
    stty -echo
    IFS= read -r mail_password || :
    stty echo
    trap - EXIT
    echo >&2
  else
    IFS= read -r mail_password || :
  fi
  [ -n "$mail_password" ] || refuse 'no mail password was given; nothing was written'
fi

# The files can be read by every user, so the folder is closed to others before the first one.
if [ -d "$folder" ]; then
  chmod 0700 -- "$folder"
else
  mkdir -m 0700 -- "$folder"
fi

# write <name> <value>: the value with no trailing newline, readable by all and writable by none.
write() {
  printf '%s' "$2" > "$folder/$1"
  chmod 0444 -- "$folder/$1"
  echo "wrote $folder/$1"
}

for name in postgres_password owner_db_password app_db_password; do
  value=$(openssl rand -hex 32)
  write "$name" "$value"
done
for name in second_step_key address_hash_key; do
  value=$(openssl rand -base64 32)
  write "$name" "$value"
done
if [ "$random_mail_password" = true ]; then
  mail_password=$(openssl rand -hex 32)
fi
write smtp_password "$mail_password"
