CREATE TABLE "client_inactivity_days" (
	"organisation_id" uuid NOT NULL,
	"client_account_id" uuid NOT NULL,
	"client_role" text DEFAULT 'client' NOT NULL,
	"days" smallint,
	"set_by" uuid NOT NULL,
	"set_by_role" text DEFAULT 'practitioner' NOT NULL,
	"set_at" timestamp with time zone NOT NULL,
	CONSTRAINT "client_inactivity_days_pk" PRIMARY KEY("organisation_id","client_account_id"),
	CONSTRAINT "client_inactivity_days_client_role_value" CHECK ("client_inactivity_days"."client_role" = 'client'),
	CONSTRAINT "client_inactivity_days_set_by_role_value" CHECK ("client_inactivity_days"."set_by_role" = 'practitioner'),
	CONSTRAINT "client_inactivity_days_days_range" CHECK ("client_inactivity_days"."days" between 1 and 90)
);
--> statement-breakpoint
ALTER TABLE "client_inactivity_days" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "handled_marks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organisation_id" uuid NOT NULL,
	"client_account_id" uuid NOT NULL,
	"client_role" text DEFAULT 'client' NOT NULL,
	"up_to" timestamp with time zone NOT NULL,
	"marked_by" uuid NOT NULL,
	"marked_by_role" text DEFAULT 'practitioner' NOT NULL,
	"marked_at" timestamp with time zone NOT NULL,
	"undone_by" uuid,
	"undone_by_role" text DEFAULT 'practitioner' NOT NULL,
	"undone_at" timestamp with time zone,
	CONSTRAINT "handled_marks_client_role_value" CHECK ("handled_marks"."client_role" = 'client'),
	CONSTRAINT "handled_marks_marked_by_role_value" CHECK ("handled_marks"."marked_by_role" = 'practitioner'),
	CONSTRAINT "handled_marks_undone_by_role_value" CHECK ("handled_marks"."undone_by_role" = 'practitioner'),
	CONSTRAINT "handled_marks_undo_complete" CHECK (("handled_marks"."undone_at" is null) = ("handled_marks"."undone_by" is null))
);
--> statement-breakpoint
ALTER TABLE "handled_marks" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "trajectories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organisation_id" uuid NOT NULL,
	"client_account_id" uuid NOT NULL,
	"client_role" text DEFAULT 'client' NOT NULL,
	"slot" text NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date NOT NULL,
	"started_by" uuid NOT NULL,
	"started_by_role" text DEFAULT 'practitioner' NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"ended_by" uuid,
	"ended_by_role" text DEFAULT 'practitioner' NOT NULL,
	"ended_at" timestamp with time zone,
	CONSTRAINT "trajectories_client_id_unique" UNIQUE("organisation_id","client_account_id","id"),
	CONSTRAINT "trajectories_client_role_value" CHECK ("trajectories"."client_role" = 'client'),
	CONSTRAINT "trajectories_started_by_role_value" CHECK ("trajectories"."started_by_role" = 'practitioner'),
	CONSTRAINT "trajectories_ended_by_role_value" CHECK ("trajectories"."ended_by_role" = 'practitioner'),
	CONSTRAINT "trajectories_slot_values" CHECK ("trajectories"."slot" in ('current', 'next')),
	CONSTRAINT "trajectories_end_date_not_before_start" CHECK ("trajectories"."end_date" >= "trajectories"."start_date"),
	CONSTRAINT "trajectories_end_complete" CHECK (("trajectories"."ended_at" is null) = ("trajectories"."ended_by" is null))
);
--> statement-breakpoint
ALTER TABLE "trajectories" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "trajectory_changes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organisation_id" uuid NOT NULL,
	"client_account_id" uuid NOT NULL,
	"client_role" text DEFAULT 'client' NOT NULL,
	"trajectory_id" uuid NOT NULL,
	"from_start_date" date NOT NULL,
	"from_end_date" date NOT NULL,
	"to_start_date" date NOT NULL,
	"to_end_date" date NOT NULL,
	"changed_by" uuid NOT NULL,
	"changed_by_role" text DEFAULT 'practitioner' NOT NULL,
	"changed_at" timestamp with time zone NOT NULL,
	CONSTRAINT "trajectory_changes_client_role_value" CHECK ("trajectory_changes"."client_role" = 'client'),
	CONSTRAINT "trajectory_changes_changed_by_role_value" CHECK ("trajectory_changes"."changed_by_role" = 'practitioner')
);
--> statement-breakpoint
ALTER TABLE "trajectory_changes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "organisations" ADD COLUMN "inactivity_days" smallint DEFAULT 7 NOT NULL;--> statement-breakpoint
ALTER TABLE "client_inactivity_days" ADD CONSTRAINT "client_inactivity_days_client_fk" FOREIGN KEY ("organisation_id","client_account_id","client_role") REFERENCES "public"."accounts"("organisation_id","id","role") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_inactivity_days" ADD CONSTRAINT "client_inactivity_days_set_by_fk" FOREIGN KEY ("organisation_id","set_by","set_by_role") REFERENCES "public"."accounts"("organisation_id","id","role") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "handled_marks" ADD CONSTRAINT "handled_marks_client_fk" FOREIGN KEY ("organisation_id","client_account_id","client_role") REFERENCES "public"."accounts"("organisation_id","id","role") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "handled_marks" ADD CONSTRAINT "handled_marks_marked_by_fk" FOREIGN KEY ("organisation_id","marked_by","marked_by_role") REFERENCES "public"."accounts"("organisation_id","id","role") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "handled_marks" ADD CONSTRAINT "handled_marks_undone_by_fk" FOREIGN KEY ("organisation_id","undone_by","undone_by_role") REFERENCES "public"."accounts"("organisation_id","id","role") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trajectories" ADD CONSTRAINT "trajectories_client_fk" FOREIGN KEY ("organisation_id","client_account_id","client_role") REFERENCES "public"."accounts"("organisation_id","id","role") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trajectories" ADD CONSTRAINT "trajectories_started_by_fk" FOREIGN KEY ("organisation_id","started_by","started_by_role") REFERENCES "public"."accounts"("organisation_id","id","role") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trajectories" ADD CONSTRAINT "trajectories_ended_by_fk" FOREIGN KEY ("organisation_id","ended_by","ended_by_role") REFERENCES "public"."accounts"("organisation_id","id","role") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trajectory_changes" ADD CONSTRAINT "trajectory_changes_client_fk" FOREIGN KEY ("organisation_id","client_account_id","client_role") REFERENCES "public"."accounts"("organisation_id","id","role") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trajectory_changes" ADD CONSTRAINT "trajectory_changes_trajectory_fk" FOREIGN KEY ("organisation_id","client_account_id","trajectory_id") REFERENCES "public"."trajectories"("organisation_id","client_account_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trajectory_changes" ADD CONSTRAINT "trajectory_changes_changed_by_fk" FOREIGN KEY ("organisation_id","changed_by","changed_by_role") REFERENCES "public"."accounts"("organisation_id","id","role") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "trajectories_one_open_per_slot" ON "trajectories" USING btree ("organisation_id","client_account_id","slot") WHERE "trajectories"."ended_at" is null;--> statement-breakpoint
ALTER TABLE "organisations" ADD CONSTRAINT "organisations_inactivity_days_range" CHECK ("organisations"."inactivity_days" between 1 and 90);--> statement-breakpoint
CREATE POLICY "client_inactivity_days_isolation" ON "client_inactivity_days" AS PERMISSIVE FOR ALL TO "herstelcoach_app" USING ("client_inactivity_days"."organisation_id" = nullif(current_setting('app.organisation_id', true), '')::uuid) WITH CHECK ("client_inactivity_days"."organisation_id" = nullif(current_setting('app.organisation_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "handled_marks_isolation" ON "handled_marks" AS PERMISSIVE FOR ALL TO "herstelcoach_app" USING ("handled_marks"."organisation_id" = nullif(current_setting('app.organisation_id', true), '')::uuid) WITH CHECK ("handled_marks"."organisation_id" = nullif(current_setting('app.organisation_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "trajectories_isolation" ON "trajectories" AS PERMISSIVE FOR ALL TO "herstelcoach_app" USING ("trajectories"."organisation_id" = nullif(current_setting('app.organisation_id', true), '')::uuid) WITH CHECK ("trajectories"."organisation_id" = nullif(current_setting('app.organisation_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "trajectory_changes_isolation" ON "trajectory_changes" AS PERMISSIVE FOR ALL TO "herstelcoach_app" USING ("trajectory_changes"."organisation_id" = nullif(current_setting('app.organisation_id', true), '')::uuid) WITH CHECK ("trajectory_changes"."organisation_id" = nullif(current_setting('app.organisation_id', true), '')::uuid);