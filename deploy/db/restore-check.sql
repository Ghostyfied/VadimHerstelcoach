-- Refuses a restore, before anything changes, unless the database's public schema is empty and
-- the two roles are as the init script makes them. Takes the role names as the psql variables
-- owner_role and app_role. The checks run in the order below, and the first that fails raises
-- the error that names the reason.
set herstelcoach.owner_role = :'owner_role';
set herstelcoach.app_role = :'app_role';

do $$
declare
  roles text[] := array[current_setting('herstelcoach.owner_role'),
                        current_setting('herstelcoach.app_role')];
  role_name text;
begin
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
    if exists (select 1 from pg_auth_members m join pg_roles r on r.oid = m.member
                where r.rolname = role_name) then
      raise exception 'restore refused: the role % is a member of another role', role_name;
    end if;
  end loop;

  foreach role_name in array roles loop
    if exists (select 1 from pg_db_role_setting s join pg_roles r on r.oid = s.setrole
                where r.rolname = role_name) then
      raise exception 'restore refused: the role % has role-level settings', role_name;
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
