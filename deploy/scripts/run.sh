#!/bin/sh
# The entry point of the cli and restore services: run.sh <command> [arguments], from the image's
# folder. migrate, setup and owner-recovery run with node; backup and restore [--without-videos] <file>
# run the scripts beside this one, as the owner role, with the password from MIGRATION_DATABASE_PASSWORD_FILE.
set -eu

usage() {
  echo 'usage: run.sh migrate | setup <options> | owner-recovery <options> | backup | restore [--without-videos] <file>' >&2
  exit 2
}

# The PostgreSQL client reads every variable beginning with PG that it knows (PGOPTIONS,
# PGSERVICE, PGSSLMODE among them); the scripts are given none but these five. The password is
# set through the environment alone, never as an argument.
owner_role_environment() {
  for name in $(env | sed -n 's/^\(PG[A-Za-z0-9_]*\)=.*$/\1/p'); do
    case $name in
      PGHOST | PGPORT | PGUSER | PGDATABASE) ;;
      *) unset "$name" ;;
    esac
  done
  if [ -z "${MIGRATION_DATABASE_PASSWORD_FILE:-}" ]; then
    echo "run.sh: MIGRATION_DATABASE_PASSWORD_FILE must name the owner role's password file" >&2
    exit 1
  fi
  PGPASSWORD=$(cat -- "$MIGRATION_DATABASE_PASSWORD_FILE")
  if [ -z "$PGPASSWORD" ]; then
    echo 'run.sh: the file MIGRATION_DATABASE_PASSWORD_FILE names is empty' >&2
    exit 1
  fi
  export PGPASSWORD
}

[ "$#" -gt 0 ] || usage
requested=$1
shift

case $requested in
  migrate) exec node apps/api/src/cli/migrate.ts "$@" ;;
  setup | owner-recovery) exec node apps/api/src/cli/host-commands.ts "$requested" "$@" ;;
  backup)
    [ "$#" -eq 0 ] || usage
    owner_role_environment
    exec "$(dirname -- "$0")/backup.sh"
    ;;
  restore)
    owner_role_environment
    exec "$(dirname -- "$0")/restore.sh" "$@"
    ;;
  *) usage ;;
esac
