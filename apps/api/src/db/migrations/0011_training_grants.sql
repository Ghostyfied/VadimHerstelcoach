-- The application role's rights on the schema and training tables. Nothing of a client's record is
-- ever deleted: a schema version is never changed, and of a training only what the client may
-- correct is updated — the note and its edit time, a line's effort and pain, and a set's values.
GRANT SELECT, INSERT ON "schema_versions" TO "herstelcoach_app";
--> statement-breakpoint
GRANT SELECT, INSERT ON "trainings" TO "herstelcoach_app";
--> statement-breakpoint
GRANT UPDATE ("note", "edited_at") ON "trainings" TO "herstelcoach_app";
--> statement-breakpoint
GRANT SELECT, INSERT ON "training_lines" TO "herstelcoach_app";
--> statement-breakpoint
GRANT UPDATE ("effort", "pain") ON "training_lines" TO "herstelcoach_app";
--> statement-breakpoint
GRANT SELECT, INSERT ON "training_sets" TO "herstelcoach_app";
--> statement-breakpoint
GRANT UPDATE ("amount", "weight_kg", "done", "as_prescribed") ON "training_sets" TO "herstelcoach_app";
--> statement-breakpoint
GRANT SELECT, INSERT ON "client_updates_seen" TO "herstelcoach_app";
--> statement-breakpoint
GRANT UPDATE ("seen_at") ON "client_updates_seen" TO "herstelcoach_app";
