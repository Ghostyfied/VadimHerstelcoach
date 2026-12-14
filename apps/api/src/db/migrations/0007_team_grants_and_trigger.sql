-- The application role's rights on the team tables. A membership is ended by its two end
-- columns alone; an audit-log entry is never changed.
GRANT SELECT, INSERT ON "team_memberships" TO "herstelcoach_app";
--> statement-breakpoint
GRANT UPDATE ("ended_at", "ended_by") ON "team_memberships" TO "herstelcoach_app";
--> statement-breakpoint
GRANT SELECT, INSERT ON "audit_log" TO "herstelcoach_app";
--> statement-breakpoint
-- An end is written once: every update of a membership that has ended is refused, whatever it
-- changes. Not SECURITY DEFINER; it reads only the row being updated. A trigger's function runs
-- for whoever fires the trigger without their right to execute it, so nobody is granted that.
CREATE FUNCTION public.team_membership_end_is_final()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.ended_at IS NOT NULL THEN
    RAISE EXCEPTION 'an ended team membership cannot be changed'
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.team_membership_end_is_final() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER team_memberships_end_is_final
BEFORE UPDATE ON public.team_memberships
FOR EACH ROW EXECUTE FUNCTION public.team_membership_end_is_final();
