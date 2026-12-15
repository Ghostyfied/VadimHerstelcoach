-- The database-level rights of the database this runs in: only its owner and the application role
-- may connect, and only its owner may make temporary tables. Takes the application role's name as
-- the psql variable app_role. The owner role owns the database and needs no grant.
set herstelcoach.app_role = :'app_role';

do $$
begin
  execute format('revoke connect, temporary on database %I from public', current_database());
  execute format('grant connect on database %I to %I',
                 current_database(), current_setting('herstelcoach.app_role'));
end
$$;
