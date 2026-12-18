-- The application role's rights on the overview tables and the practice's inactivity days. Nothing
-- of these tables is ever deleted: a trajectory is ended and a "handled" mark undone by their own
-- columns, a change of a trajectory's dates is never changed, and a client's inactivity days are
-- cleared by setting none.
GRANT UPDATE ("inactivity_days") ON "organisations" TO "herstelcoach_app";
--> statement-breakpoint
GRANT SELECT, INSERT ON "trajectories" TO "herstelcoach_app";
--> statement-breakpoint
GRANT UPDATE ("slot", "start_date", "end_date", "ended_by", "ended_at") ON "trajectories" TO "herstelcoach_app";
--> statement-breakpoint
GRANT SELECT, INSERT ON "trajectory_changes" TO "herstelcoach_app";
--> statement-breakpoint
GRANT SELECT, INSERT ON "handled_marks" TO "herstelcoach_app";
--> statement-breakpoint
GRANT UPDATE ("undone_by", "undone_at") ON "handled_marks" TO "herstelcoach_app";
--> statement-breakpoint
GRANT SELECT, INSERT ON "client_inactivity_days" TO "herstelcoach_app";
--> statement-breakpoint
GRANT UPDATE ("days", "set_by", "set_at") ON "client_inactivity_days" TO "herstelcoach_app";
--> statement-breakpoint
-- An end is written once: every update of a trajectory that has ended is refused, whatever it
-- changes. Not SECURITY DEFINER; it reads only the row being updated. A trigger's function runs
-- for whoever fires the trigger without their right to execute it, so nobody is granted that.
CREATE FUNCTION public.trajectory_end_is_final()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.ended_at IS NOT NULL THEN
    RAISE EXCEPTION 'an ended trajectory cannot be changed'
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.trajectory_end_is_final() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER trajectories_end_is_final
BEFORE UPDATE ON public.trajectories
FOR EACH ROW EXECUTE FUNCTION public.trajectory_end_is_final();
--> statement-breakpoint
-- An undo is written once, in the same way: every update of a mark that has been undone is refused.
CREATE FUNCTION public.handled_mark_undo_is_final()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.undone_at IS NOT NULL THEN
    RAISE EXCEPTION 'an undone handled mark cannot be changed'
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.handled_mark_undo_is_final() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER handled_marks_undo_is_final
BEFORE UPDATE ON public.handled_marks
FOR EACH ROW EXECUTE FUNCTION public.handled_mark_undo_is_final();
