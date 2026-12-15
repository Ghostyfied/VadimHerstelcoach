-- Refuses a restore, before anything changes, unless it is connected as the owner role, the
-- database's public schema is empty and the two roles are as the init script makes them. Takes the
-- role names as the psql variables owner_role and app_role. The checks run in the order below,
-- each over both roles before the next, and the first that fails raises the error that names the
-- reason.
set herstelcoach.owner_role = :'owner_role';
set herstelcoach.app_role = :'app_role';

do $$
declare
  owner_role text := current_setting('herstelcoach.owner_role');
  roles text[] := array[owner_role, current_setting('herstelcoach.app_role')];
  role_name text;
begin
  -- The session's own role as well as the current one: a superuser that connects and switches to
  -- the owner role could switch back inside the dump's SQL.
  if session_user <> owner_role or current_user <> owner_role
     or exists (select 1 from pg_roles where rolname = owner_role and rolsuper) then
    raise exception 'restore refused: it must connect as the owner role %, which may not be a '
      'superuser; it is connected as %', owner_role, session_user;
  end if;

  if exists (select 1 from pg_class where relnamespace = 'public'::regnamespace) then
    raise exception 'restore refused: the public schema already holds relations; '
      'a backup is restored only into an empty database';
  end if;

  foreach role_name in array roles loop
    if not exists (select 1 from pg_roles where rolname = role_name) then
      raise exception 'restore refused: the role % does not exist', role_name;
    end if;
  end loop;

  foreach role_name in array roles loop
    if exists (select 1 from pg_auth_members m join pg_roles r on r.oid in (m.member, m.roleid)
                where r.rolname = role_name) then
      raise exception 'restore refused: the role % is a member of another role, or another role '
        'is a member of it', role_name;
    end if;
  end loop;

  foreach role_name in array roles loop
    if exists (select 1 from pg_db_role_setting s
                where s.setrole = (select oid from pg_roles where rolname = role_name)
                   or s.setdatabase = (select oid from pg_database
                                        where datname = current_database())) then
      raise exception 'restore refused: the role % has role-level settings, or settings are '
        'stored for this database', role_name;
    end if;
  end loop;

  foreach role_name in array roles loop
    if not exists (select 1 from pg_roles r
                    where r.rolname = role_name
                      and r.rolcanlogin = true
                      and r.rolsuper = false
                      and r.rolcreaterole = false
                      and r.rolcreatedb = false
                      and r.rolreplication = false
                      and r.rolbypassrls = false) then
      raise exception 'restore refused: the role % has other attributes than the init script '
        'gives it: it must be able to log in, and not be a superuser, create roles or databases, '
        'replicate or bypass row-level security', role_name;
    end if;
  end loop;
end
$$;
