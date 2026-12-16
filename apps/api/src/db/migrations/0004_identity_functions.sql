-- The identity lookups: the only reads made before an organisation is known. Each function runs
-- as its owner, the owner role, whom the policies do not bind, so it sees every organisation's
-- rows. Each therefore takes one exact key, compares it by plain equality, returns at most one
-- row and only the columns its caller needs, and may be executed by the application role alone.
-- STRICT: a null key returns no row without the body running.
CREATE FUNCTION public.account_by_email(text)
RETURNS TABLE (
  organisation_id uuid,
  account_id uuid,
  role text,
  state text,
  password_hash text,
  second_step_confirmed boolean,
  name text,
  language text,
  email text
)
LANGUAGE sql STABLE STRICT SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT a.organisation_id, a.id, a.role, a.state, a.password_hash,
         a.second_step_confirmed_at IS NOT NULL, a.name, a.language, a.email
    FROM public.accounts a
   WHERE a.email = $1
   LIMIT 1
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.account_by_email(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.account_by_email(text) TO "herstelcoach_app";
--> statement-breakpoint
CREATE FUNCTION public.session_by_token_hash(bytea)
RETURNS TABLE (
  organisation_id uuid,
  session_id uuid,
  kind text,
  expires_at timestamptz,
  ended_at timestamptz,
  second_step_at timestamptz,
  account_id uuid,
  role text,
  is_owner boolean,
  state text,
  name text,
  language text,
  email text
)
LANGUAGE sql STABLE STRICT SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT s.organisation_id, s.id, s.kind, s.expires_at, s.ended_at, s.second_step_at,
         a.id, a.role, a.is_owner, a.state, a.name, a.language, a.email
    FROM public.sessions s
    JOIN public.accounts a ON a.organisation_id = s.organisation_id AND a.id = s.account_id
   WHERE s.token_hash = $1
   LIMIT 1
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.session_by_token_hash(bytea) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.session_by_token_hash(bytea) TO "herstelcoach_app";
--> statement-breakpoint
CREATE FUNCTION public.invitation_by_token_hash(bytea)
RETURNS TABLE (
  organisation_id uuid,
  link_id uuid,
  expires_at timestamptz,
  used_at timestamptz,
  ended_at timestamptz,
  account_id uuid,
  state text,
  role text,
  second_step_confirmed boolean,
  name text,
  language text,
  email text
)
LANGUAGE sql STABLE STRICT SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT l.organisation_id, l.id, l.expires_at, l.used_at, l.ended_at,
         a.id, a.state, a.role, a.second_step_confirmed_at IS NOT NULL, a.name, a.language, a.email
    FROM public.invitations l
    JOIN public.accounts a ON a.organisation_id = l.organisation_id AND a.id = l.account_id
   WHERE l.token_hash = $1
   LIMIT 1
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.invitation_by_token_hash(bytea) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.invitation_by_token_hash(bytea) TO "herstelcoach_app";
--> statement-breakpoint
CREATE FUNCTION public.password_reset_by_token_hash(bytea)
RETURNS TABLE (
  organisation_id uuid,
  link_id uuid,
  created_at timestamptz,
  expires_at timestamptz,
  used_at timestamptz,
  ended_at timestamptz,
  account_id uuid,
  state text,
  role text,
  second_step_confirmed boolean,
  name text,
  language text,
  email text
)
LANGUAGE sql STABLE STRICT SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT l.organisation_id, l.id, l.created_at, l.expires_at, l.used_at, l.ended_at,
         a.id, a.state, a.role, a.second_step_confirmed_at IS NOT NULL, a.name, a.language, a.email
    FROM public.password_resets l
    JOIN public.accounts a ON a.organisation_id = l.organisation_id AND a.id = l.account_id
   WHERE l.token_hash = $1
   LIMIT 1
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.password_reset_by_token_hash(bytea) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.password_reset_by_token_hash(bytea) TO "herstelcoach_app";
--> statement-breakpoint
CREATE FUNCTION public.second_step_link_by_token_hash(bytea)
RETURNS TABLE (
  organisation_id uuid,
  link_id uuid,
  created_at timestamptz,
  expires_at timestamptz,
  used_at timestamptz,
  ended_at timestamptz,
  account_id uuid,
  state text,
  role text,
  second_step_confirmed boolean,
  name text,
  language text,
  email text
)
LANGUAGE sql STABLE STRICT SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT l.organisation_id, l.id, l.created_at, l.expires_at, l.used_at, l.ended_at,
         a.id, a.state, a.role, a.second_step_confirmed_at IS NOT NULL, a.name, a.language, a.email
    FROM public.second_step_links l
    JOIN public.accounts a ON a.organisation_id = l.organisation_id AND a.id = l.account_id
   WHERE l.token_hash = $1
   LIMIT 1
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.second_step_link_by_token_hash(bytea) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.second_step_link_by_token_hash(bytea) TO "herstelcoach_app";
