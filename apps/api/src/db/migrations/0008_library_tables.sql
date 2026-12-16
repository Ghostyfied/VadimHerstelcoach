CREATE TABLE "exercise_favourites" (
	"organisation_id" uuid NOT NULL,
	"exercise_id" uuid NOT NULL,
	"practitioner_account_id" uuid NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "exercise_favourites_pk" PRIMARY KEY("exercise_id","practitioner_account_id")
);
--> statement-breakpoint
ALTER TABLE "exercise_favourites" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "exercises" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organisation_id" uuid NOT NULL,
	"name" text NOT NULL,
	"measure" text NOT NULL,
	"instructions" text,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"archived_at" timestamp with time zone,
	"video_site" text,
	"video_ref" text,
	"video_key" text,
	"video_id" uuid,
	"video_state" text,
	"video_uploaded_at" timestamp with time zone,
	CONSTRAINT "exercises_video_id_unique" UNIQUE("video_id"),
	CONSTRAINT "exercises_organisation_id_id_unique" UNIQUE("organisation_id","id"),
	CONSTRAINT "exercises_name_length" CHECK (char_length("exercises"."name") between 1 and 100),
	CONSTRAINT "exercises_measure_values" CHECK ("exercises"."measure" in ('repetitions', 'weighted_repetitions', 'seconds')),
	CONSTRAINT "exercises_instructions_length" CHECK (char_length("exercises"."instructions") between 1 and 2000),
	CONSTRAINT "exercises_video_link_complete" CHECK (("exercises"."video_site" is null) = ("exercises"."video_ref" is null) and ("exercises"."video_key" is null or coalesce("exercises"."video_site" = 'vimeo', false))),
	CONSTRAINT "exercises_video_ref_pattern" CHECK ("exercises"."video_ref" is null or ("exercises"."video_site" = 'youtube' and "exercises"."video_ref" ~ '^[A-Za-z0-9_-]{11}$') or ("exercises"."video_site" = 'vimeo' and "exercises"."video_ref" ~ '^[0-9]{1,12}$')),
	CONSTRAINT "exercises_video_key_pattern" CHECK ("exercises"."video_key" ~ '^[a-z0-9]{1,32}$'),
	CONSTRAINT "exercises_video_state_values" CHECK ("exercises"."video_state" in ('being_prepared', 'ready', 'failed')),
	CONSTRAINT "exercises_video_upload_complete" CHECK (("exercises"."video_id" is null) = ("exercises"."video_state" is null) and ("exercises"."video_id" is null) = ("exercises"."video_uploaded_at" is null)),
	CONSTRAINT "exercises_one_video" CHECK ("exercises"."video_site" is null or "exercises"."video_id" is null)
);
--> statement-breakpoint
ALTER TABLE "exercises" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "exercise_favourites" ADD CONSTRAINT "exercise_favourites_exercise_fk" FOREIGN KEY ("organisation_id","exercise_id") REFERENCES "public"."exercises"("organisation_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exercise_favourites" ADD CONSTRAINT "exercise_favourites_practitioner_fk" FOREIGN KEY ("organisation_id","practitioner_account_id") REFERENCES "public"."accounts"("organisation_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exercises" ADD CONSTRAINT "exercises_created_by_fk" FOREIGN KEY ("organisation_id","created_by") REFERENCES "public"."accounts"("organisation_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "exercise_favourites_isolation" ON "exercise_favourites" AS PERMISSIVE FOR ALL TO "herstelcoach_app" USING ("exercise_favourites"."organisation_id" = nullif(current_setting('app.organisation_id', true), '')::uuid) WITH CHECK ("exercise_favourites"."organisation_id" = nullif(current_setting('app.organisation_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "exercises_isolation" ON "exercises" AS PERMISSIVE FOR ALL TO "herstelcoach_app" USING ("exercises"."organisation_id" = nullif(current_setting('app.organisation_id', true), '')::uuid) WITH CHECK ("exercises"."organisation_id" = nullif(current_setting('app.organisation_id', true), '')::uuid);