#!/bin/sh
# generate-secrets.sh [--local] <folder>: writes the stack's six secret files into <folder>. The
# three database passwords are 64 hexadecimal characters and the two keys 32 random bytes in
# base64, from openssl rand. The mail password is asked for and not shown, or read from standard
# input when that is not a terminal; with --local, a random one is used, which the local mail
# viewer accepts.
#
# It refuses a folder that already holds any of the six, a folder that holds anything else, a
# folder of another user, and a path that is not a folder. A folder that does not exist is made; an
# empty one is taken. Every value is made before the folder is made or changed, so a refusal or a
# failing openssl leaves nothing behind. The folder's mode is 0700 before the first file is
# written, and each file is made with mode 0444 and no trailing newline. It prints the names of the
# files it wrote, never a value.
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
case $folder in
  -*) folder=./$folder ;;
esac

command -v openssl > /dev/null 2>&1 || refuse 'openssl is not on PATH; nothing was written'

if [ -L "$folder" ] || { [ -e "$folder" ] && [ ! -d "$folder" ]; }; then
  refuse "$folder is not a folder; nothing was written"
fi
if [ -d "$folder" ]; then
  if [ -z "$(find "$folder" -prune -user "$(id -u)")" ]; then
    refuse "$folder belongs to another user; nothing was written"
  fi
  for name in postgres_password owner_db_password app_db_password second_step_key address_hash_key smtp_password; do
    if [ -e "$folder/$name" ] || [ -L "$folder/$name" ]; then
      refuse "$folder already holds secrets, and none is replaced: the database keeps the passwords it was first given"
    fi
  done
  if [ -n "$(ls -A -- "$folder")" ]; then
    refuse "$folder holds other files; give an empty folder or one that does not exist"
  fi
fi

# random <openssl rand options>: one random value in $value.
random() {
  value=$(openssl rand "$@") || refuse 'openssl rand failed; nothing was written'
  [ -n "$value" ] || refuse 'openssl rand printed nothing; nothing was written'
}

if [ "$random_mail_password" = true ]; then
  random -hex 32
  mail_password=$value
else
  mail_password=''
  if [ -t 0 ]; then
    trap 'stty echo' EXIT
    trap 'exit 1' HUP INT TERM
    stty -echo
    printf 'Your email service'"'"'s password (not shown): ' >&2
    IFS= read -r mail_password || :
    stty echo
    trap - EXIT
    echo >&2
  else
    IFS= read -r mail_password || :
  fi
  # The server reads the file with the white space around it removed.
  blank=$(printf ' \t')
  case $mail_password in
    '' | [$blank]* | *[$blank])
      refuse 'the mail password is empty, or begins or ends with a space or a tab; nothing was written'
      ;;
  esac
fi
random -hex 32
postgres_password=$value
random -hex 32
owner_db_password=$value
random -hex 32
app_db_password=$value
random -base64 32
second_step_key=$value
random -base64 32
address_hash_key=$value

# The files can be read by every user, so the folder is closed to others before the first one.
if [ -d "$folder" ]; then
  chmod 0700 -- "$folder"
else
  mkdir -m 0700 -- "$folder"
fi

# Each file is made readable by all and writable by none; the writer still writes what it opened.
umask 0333

# write <name> <value>: the value with no trailing newline.
write() {
  printf '%s' "$2" > "$folder/$1"
  echo "wrote $folder/$1"
}

write postgres_password "$postgres_password"
write owner_db_password "$owner_db_password"
write app_db_password "$app_db_password"
write second_step_key "$second_step_key"
write address_hash_key "$address_hash_key"
write smtp_password "$mail_password"
