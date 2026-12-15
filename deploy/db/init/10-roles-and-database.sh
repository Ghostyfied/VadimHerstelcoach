#!/bin/sh
# Run once by the postgres image, as postgres over its socket, when the data volume is new. Makes
# the owner and application roles with their passwords from the secret files, the application's
# database owned by the owner role, and that database's rights. psql reads each password itself,
# so none is in a process's arguments; the heredoc is quoted, so the shell expands nothing in it.
set -eu

for secret in owner_db_password app_db_password; do
  if [ ! -s "/run/secrets/$secret" ]; then
    echo "10-roles-and-database.sh: /run/secrets/$secret is missing or empty" >&2
    exit 1
  fi
done

psql -v ON_ERROR_STOP=1 --no-psqlrc --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<'SQL'
\set owner_password `cat /run/secrets/owner_db_password`
\set app_password `cat /run/secrets/app_db_password`
create role herstelcoach_owner login nosuperuser nocreaterole nocreatedb noreplication nobypassrls password :'owner_password';
create role herstelcoach_app login nosuperuser nocreaterole nocreatedb noreplication nobypassrls password :'app_password';
create database herstelcoach owner herstelcoach_owner;
\connect herstelcoach
\set owner_role herstelcoach_owner
\set app_role herstelcoach_app
\i /herstelcoach/database-rights.sql
SQL
