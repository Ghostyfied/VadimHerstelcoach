-- The database-level rights of the database this runs in: only its owner and the application role
-- may connect, and only its owner may make temporary tables. Takes the application role's name as
-- the psql variable app_role. The owner role owns the database and needs no grant. A role that may
-- not change the rights only gets a warning from the revoke, so the result is checked after it,
-- in the same statement, which therefore changes nothing when the check fails.
set herstelcoach.app_role = :'app_role';

do $$
declare
  app_role text := current_setting('herstelcoach.app_role');
begin
  execute format('revoke connect, temporary on database %I from public', current_database());
  execute format('grant connect on database %I to %I', current_database(), app_role);

  -- A null datacl stands for the defaults, which give PUBLIC both rights.
  if exists (select 1
               from pg_database d,
                    aclexplode(coalesce(d.datacl, acldefault('d', d.datdba))) a
              where d.datname = current_database()
                and a.grantee = 0
                and a.privilege_type in ('CONNECT', 'TEMPORARY'))
     or not has_database_privilege(app_role, current_database(), 'CONNECT') then
    raise exception 'the database-level rights of % were not set: PUBLIC still holds CONNECT or '
      'TEMPORARY there, or % lacks CONNECT', current_database(), app_role;
  end if;
end
$$;
