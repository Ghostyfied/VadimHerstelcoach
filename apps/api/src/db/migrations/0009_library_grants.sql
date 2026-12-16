-- The application role's rights on the library tables. An exercise is archived, never deleted,
-- and who made it and when is never changed; a favourite mark is made and taken away whole.
GRANT SELECT, INSERT ON "exercises" TO "herstelcoach_app";
--> statement-breakpoint
GRANT UPDATE ("name", "measure", "instructions", "archived_at", "video_site", "video_ref", "video_key", "video_id", "video_state", "video_uploaded_at") ON "exercises" TO "herstelcoach_app";
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON "exercise_favourites" TO "herstelcoach_app";
