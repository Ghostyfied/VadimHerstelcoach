CREATE TABLE "client_updates_seen" (
	"organisation_id" uuid NOT NULL,
	"client_account_id" uuid NOT NULL,
	"client_role" text DEFAULT 'client' NOT NULL,
	"seen_at" timestamp with time zone NOT NULL,
	CONSTRAINT "client_updates_seen_pk" PRIMARY KEY("organisation_id","client_account_id"),
	CONSTRAINT "client_updates_seen_client_role_value" CHECK ("client_updates_seen"."client_role" = 'client')
);
--> statement-breakpoint
ALTER TABLE "client_updates_seen" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "schema_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organisation_id" uuid NOT NULL,
	"client_account_id" uuid NOT NULL,
	"client_role" text DEFAULT 'client' NOT NULL,
	"number" integer NOT NULL,
	"document" jsonb NOT NULL,
	"saved_by" uuid NOT NULL,
	"saved_by_role" text DEFAULT 'practitioner' NOT NULL,
	"saved_at" timestamp with time zone NOT NULL,
	CONSTRAINT "schema_versions_client_number_unique" UNIQUE("organisation_id","client_account_id","number"),
	CONSTRAINT "schema_versions_organisation_id_id_unique" UNIQUE("organisation_id","id"),
	CONSTRAINT "schema_versions_client_id_unique" UNIQUE("organisation_id","client_account_id","id"),
	CONSTRAINT "schema_versions_client_role_value" CHECK ("schema_versions"."client_role" = 'client'),
	CONSTRAINT "schema_versions_saved_by_role_value" CHECK ("schema_versions"."saved_by_role" = 'practitioner'),
	CONSTRAINT "schema_versions_number_positive" CHECK ("schema_versions"."number" >= 1)
);
--> statement-breakpoint
ALTER TABLE "schema_versions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "training_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organisation_id" uuid NOT NULL,
	"client_account_id" uuid NOT NULL,
	"training_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"line_key" uuid NOT NULL,
	"exercise_id" uuid NOT NULL,
	"exercise_name" text NOT NULL,
	"measure" text NOT NULL,
	"prescribed_sets" integer NOT NULL,
	"prescribed_amount" integer NOT NULL,
	"prescribed_weight_kg" numeric(5, 1),
	"effort" smallint,
	"pain" text,
	CONSTRAINT "training_lines_training_position_unique" UNIQUE("training_id","position"),
	CONSTRAINT "training_lines_client_id_unique" UNIQUE("organisation_id","client_account_id","id"),
	CONSTRAINT "training_lines_measure_values" CHECK ("training_lines"."measure" in ('repetitions', 'weighted_repetitions', 'seconds')),
	CONSTRAINT "training_lines_prescribed_sets_range" CHECK ("training_lines"."prescribed_sets" between 1 and 10),
	CONSTRAINT "training_lines_prescribed_amount_range" CHECK ("training_lines"."prescribed_amount" between 1 and 3600),
	CONSTRAINT "training_lines_prescribed_weight_kg_range" CHECK ("training_lines"."prescribed_weight_kg" between 0 and 500),
	CONSTRAINT "training_lines_effort_range" CHECK ("training_lines"."effort" between 0 and 10),
	CONSTRAINT "training_lines_pain_values" CHECK ("training_lines"."pain" in ('less', 'same', 'more'))
);
--> statement-breakpoint
ALTER TABLE "training_lines" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "training_sets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organisation_id" uuid NOT NULL,
	"client_account_id" uuid NOT NULL,
	"training_line_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"amount" integer,
	"weight_kg" numeric(5, 1),
	"done" boolean NOT NULL,
	"as_prescribed" boolean NOT NULL,
	CONSTRAINT "training_sets_line_position_unique" UNIQUE("training_line_id","position"),
	CONSTRAINT "training_sets_position_range" CHECK ("training_sets"."position" between 1 and 10),
	CONSTRAINT "training_sets_amount_range" CHECK ("training_sets"."amount" between 1 and 3600),
	CONSTRAINT "training_sets_weight_kg_range" CHECK ("training_sets"."weight_kg" between 0 and 500),
	CONSTRAINT "training_sets_as_prescribed_done" CHECK (not "training_sets"."as_prescribed" or "training_sets"."done")
);
--> statement-breakpoint
ALTER TABLE "training_sets" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "trainings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organisation_id" uuid NOT NULL,
	"client_account_id" uuid NOT NULL,
	"client_role" text DEFAULT 'client' NOT NULL,
	"request_id" uuid NOT NULL,
	"schema_version_id" uuid NOT NULL,
	"workout_key" uuid NOT NULL,
	"workout_name" text NOT NULL,
	"logged_at" timestamp with time zone NOT NULL,
	"logged_on" date NOT NULL,
	"note" text,
	"edited_at" timestamp with time zone,
	CONSTRAINT "trainings_request_id_unique" UNIQUE("organisation_id","client_account_id","request_id"),
	CONSTRAINT "trainings_client_id_unique" UNIQUE("organisation_id","client_account_id","id"),
	CONSTRAINT "trainings_client_role_value" CHECK ("trainings"."client_role" = 'client'),
	CONSTRAINT "trainings_note_length" CHECK (char_length("trainings"."note") <= 2000)
);
--> statement-breakpoint
ALTER TABLE "trainings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "client_updates_seen" ADD CONSTRAINT "client_updates_seen_client_fk" FOREIGN KEY ("organisation_id","client_account_id","client_role") REFERENCES "public"."accounts"("organisation_id","id","role") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "schema_versions" ADD CONSTRAINT "schema_versions_client_fk" FOREIGN KEY ("organisation_id","client_account_id","client_role") REFERENCES "public"."accounts"("organisation_id","id","role") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "schema_versions" ADD CONSTRAINT "schema_versions_saved_by_fk" FOREIGN KEY ("organisation_id","saved_by","saved_by_role") REFERENCES "public"."accounts"("organisation_id","id","role") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_lines" ADD CONSTRAINT "training_lines_training_fk" FOREIGN KEY ("organisation_id","client_account_id","training_id") REFERENCES "public"."trainings"("organisation_id","client_account_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_lines" ADD CONSTRAINT "training_lines_exercise_fk" FOREIGN KEY ("organisation_id","exercise_id") REFERENCES "public"."exercises"("organisation_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_sets" ADD CONSTRAINT "training_sets_training_line_fk" FOREIGN KEY ("organisation_id","client_account_id","training_line_id") REFERENCES "public"."training_lines"("organisation_id","client_account_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trainings" ADD CONSTRAINT "trainings_client_fk" FOREIGN KEY ("organisation_id","client_account_id","client_role") REFERENCES "public"."accounts"("organisation_id","id","role") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trainings" ADD CONSTRAINT "trainings_schema_version_fk" FOREIGN KEY ("organisation_id","client_account_id","schema_version_id") REFERENCES "public"."schema_versions"("organisation_id","client_account_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "client_updates_seen_isolation" ON "client_updates_seen" AS PERMISSIVE FOR ALL TO "herstelcoach_app" USING ("client_updates_seen"."organisation_id" = nullif(current_setting('app.organisation_id', true), '')::uuid) WITH CHECK ("client_updates_seen"."organisation_id" = nullif(current_setting('app.organisation_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "schema_versions_isolation" ON "schema_versions" AS PERMISSIVE FOR ALL TO "herstelcoach_app" USING ("schema_versions"."organisation_id" = nullif(current_setting('app.organisation_id', true), '')::uuid) WITH CHECK ("schema_versions"."organisation_id" = nullif(current_setting('app.organisation_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "training_lines_isolation" ON "training_lines" AS PERMISSIVE FOR ALL TO "herstelcoach_app" USING ("training_lines"."organisation_id" = nullif(current_setting('app.organisation_id', true), '')::uuid) WITH CHECK ("training_lines"."organisation_id" = nullif(current_setting('app.organisation_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "training_sets_isolation" ON "training_sets" AS PERMISSIVE FOR ALL TO "herstelcoach_app" USING ("training_sets"."organisation_id" = nullif(current_setting('app.organisation_id', true), '')::uuid) WITH CHECK ("training_sets"."organisation_id" = nullif(current_setting('app.organisation_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "trainings_isolation" ON "trainings" AS PERMISSIVE FOR ALL TO "herstelcoach_app" USING ("trainings"."organisation_id" = nullif(current_setting('app.organisation_id', true), '')::uuid) WITH CHECK ("trainings"."organisation_id" = nullif(current_setting('app.organisation_id', true), '')::uuid);