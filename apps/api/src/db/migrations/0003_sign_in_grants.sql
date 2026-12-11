-- The application role's rights on the sign-in tables. Every UPDATE names its columns.
GRANT SELECT, INSERT ON "accounts" TO "herstelcoach_app";
--> statement-breakpoint
GRANT UPDATE ("id", "email", "name", "role_label", "language", "state", "password_hash", "second_step_secret", "second_step_key_id", "second_step_confirmed_at", "second_step_last_counter") ON "accounts" TO "herstelcoach_app";
--> statement-breakpoint
GRANT SELECT, INSERT ON "invitations" TO "herstelcoach_app";
--> statement-breakpoint
GRANT UPDATE ("used_at", "ended_at") ON "invitations" TO "herstelcoach_app";
--> statement-breakpoint
GRANT SELECT, INSERT ON "password_resets" TO "herstelcoach_app";
--> statement-breakpoint
GRANT UPDATE ("used_at", "ended_at") ON "password_resets" TO "herstelcoach_app";
--> statement-breakpoint
GRANT SELECT, INSERT ON "second_step_links" TO "herstelcoach_app";
--> statement-breakpoint
GRANT UPDATE ("used_at", "ended_at") ON "second_step_links" TO "herstelcoach_app";
--> statement-breakpoint
GRANT SELECT, INSERT ON "sessions" TO "herstelcoach_app";
--> statement-breakpoint
GRANT UPDATE ("ended_at", "second_step_at", "failed_checks") ON "sessions" TO "herstelcoach_app";
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON "recovery_codes" TO "herstelcoach_app";
--> statement-breakpoint
GRANT UPDATE ("used_at") ON "recovery_codes" TO "herstelcoach_app";
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON "sign_in_attempts" TO "herstelcoach_app";
