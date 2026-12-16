CREATE TABLE "audit_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organisation_id" uuid NOT NULL,
	"action" text NOT NULL,
	"actor_account_id" uuid NOT NULL,
	"client_account_id" uuid,
	"subject_account_id" uuid,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "audit_log" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "team_memberships" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organisation_id" uuid NOT NULL,
	"client_account_id" uuid NOT NULL,
	"client_role" text DEFAULT 'client' NOT NULL,
	"practitioner_account_id" uuid NOT NULL,
	"practitioner_role" text DEFAULT 'practitioner' NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone,
	"added_by" uuid NOT NULL,
	"ended_by" uuid,
	CONSTRAINT "team_memberships_client_role_value" CHECK ("team_memberships"."client_role" = 'client'),
	CONSTRAINT "team_memberships_practitioner_role_value" CHECK ("team_memberships"."practitioner_role" = 'practitioner'),
	CONSTRAINT "team_memberships_end_complete" CHECK (("team_memberships"."ended_at" is null) = ("team_memberships"."ended_by" is null)),
	CONSTRAINT "team_memberships_end_not_before_start" CHECK ("team_memberships"."ended_at" is null or "team_memberships"."ended_at" >= "team_memberships"."started_at")
);
--> statement-breakpoint
ALTER TABLE "team_memberships" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_actor_fk" FOREIGN KEY ("organisation_id","actor_account_id") REFERENCES "public"."accounts"("organisation_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_client_fk" FOREIGN KEY ("organisation_id","client_account_id") REFERENCES "public"."accounts"("organisation_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_subject_fk" FOREIGN KEY ("organisation_id","subject_account_id") REFERENCES "public"."accounts"("organisation_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_memberships" ADD CONSTRAINT "team_memberships_client_fk" FOREIGN KEY ("organisation_id","client_account_id","client_role") REFERENCES "public"."accounts"("organisation_id","id","role") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_memberships" ADD CONSTRAINT "team_memberships_practitioner_fk" FOREIGN KEY ("organisation_id","practitioner_account_id","practitioner_role") REFERENCES "public"."accounts"("organisation_id","id","role") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_memberships" ADD CONSTRAINT "team_memberships_added_by_fk" FOREIGN KEY ("organisation_id","added_by") REFERENCES "public"."accounts"("organisation_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_memberships" ADD CONSTRAINT "team_memberships_ended_by_fk" FOREIGN KEY ("organisation_id","ended_by") REFERENCES "public"."accounts"("organisation_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "team_memberships_one_open" ON "team_memberships" USING btree ("client_account_id","practitioner_account_id") WHERE "team_memberships"."ended_at" is null;--> statement-breakpoint
CREATE POLICY "audit_log_isolation" ON "audit_log" AS PERMISSIVE FOR ALL TO "herstelcoach_app" USING ("audit_log"."organisation_id" = nullif(current_setting('app.organisation_id', true), '')::uuid) WITH CHECK ("audit_log"."organisation_id" = nullif(current_setting('app.organisation_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "team_memberships_isolation" ON "team_memberships" AS PERMISSIVE FOR ALL TO "herstelcoach_app" USING ("team_memberships"."organisation_id" = nullif(current_setting('app.organisation_id', true), '')::uuid) WITH CHECK ("team_memberships"."organisation_id" = nullif(current_setting('app.organisation_id', true), '')::uuid);