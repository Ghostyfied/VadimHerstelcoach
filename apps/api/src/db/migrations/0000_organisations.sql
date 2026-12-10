CREATE TABLE "organisations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"time_zone" text DEFAULT 'Europe/Amsterdam' NOT NULL
);
--> statement-breakpoint
ALTER TABLE "organisations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "organisations_isolation" ON "organisations" AS PERMISSIVE FOR ALL TO "herstelcoach_app" USING ("organisations"."id" = nullif(current_setting('app.organisation_id', true), '')::uuid) WITH CHECK ("organisations"."id" = nullif(current_setting('app.organisation_id', true), '')::uuid);