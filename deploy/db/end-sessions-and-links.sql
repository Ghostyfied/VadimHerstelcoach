-- The backup's SQL runs before this file in the same session. These two settings make the names
-- below resolve to PostgreSQL's own, not to a schema or temporary table of the backup's, and make
-- a table whose rows a policy hides from the owner role fail the update, rather than let it end
-- nothing and the check below see nothing.
set search_path = pg_catalog, pg_temp;
set row_security = off;

-- Ends every session and every open invitation, password-reset and second-step setup link of a
-- restored database, so that none from before the backup can be used again. An end already set
-- is kept.
update public.sessions set ended_at = now() where ended_at is null;
update public.invitations set ended_at = now() where ended_at is null;
update public.password_resets set ended_at = now() where ended_at is null;
update public.second_step_links set ended_at = now() where ended_at is null;

-- Then refuses the restored database unless every one of them is ended, and every table that
-- holds an organisation's data — organisations itself, and each table with an organisation_id —
-- has row-level security on and a policy: the backup's SQL ran as the tables' owner and could
-- have changed either.
do $$
declare
  table_name text;
  still_open boolean;
  unguarded text;
begin
  foreach table_name in array
      array['sessions', 'invitations', 'password_resets', 'second_step_links'] loop
    execute format('select exists (select 1 from public.%I where ended_at is null)', table_name)
      into still_open;
    if still_open then
      raise exception 'restore refused: the table % still has a row with no ended_at after the '
        'restore ended them', table_name;
    end if;
  end loop;

  select string_agg(c.relname, ', ' order by c.relname) into unguarded
    from pg_class c
   where c.relnamespace = 'public'::regnamespace
     and c.relkind in ('r', 'p')
     and (c.relname = 'organisations'
          or exists (select 1 from pg_attribute a
                      where a.attrelid = c.oid and a.attname = 'organisation_id'
                        and not a.attisdropped))
     and (not c.relrowsecurity
          or not exists (select 1 from pg_policy p where p.polrelid = c.oid));
  if unguarded is not null then
    raise exception 'restore refused: these tables hold an organisation''s data but have '
      'row-level security off or no policy: %', unguarded;
  end if;
end
$$;
