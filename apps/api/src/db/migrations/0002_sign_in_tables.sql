CREATE TABLE "accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organisation_id" uuid NOT NULL,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"role" text NOT NULL,
	"is_owner" boolean DEFAULT false NOT NULL,
	"role_label" text,
	"language" text NOT NULL,
	"state" text NOT NULL,
	"password_hash" text,
	"second_step_secret" "bytea",
	"second_step_key_id" text,
	"second_step_confirmed_at" timestamp with time zone,
	"second_step_last_counter" integer,
	CONSTRAINT "accounts_organisation_id_id_unique" UNIQUE("organisation_id","id"),
	CONSTRAINT "accounts_organisation_id_id_role_unique" UNIQUE("organisation_id","id","role"),
	CONSTRAINT "accounts_email_lower_case" CHECK ("accounts"."email" = lower("accounts"."email")),
	CONSTRAINT "accounts_name_length" CHECK (char_length("accounts"."name") <= 100),
	CONSTRAINT "accounts_name_not_blank" CHECK (btrim("accounts"."name") <> ''),
	CONSTRAINT "accounts_name_no_control" CHECK ("accounts"."name" !~ '[\x01-\x1f\x7f-\x9f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]'),
	CONSTRAINT "accounts_role_values" CHECK ("accounts"."role" in ('practitioner', 'client')),
	CONSTRAINT "accounts_owner_practitioner" CHECK (not "accounts"."is_owner" or "accounts"."role" = 'practitioner'),
	CONSTRAINT "accounts_role_label_values" CHECK ("accounts"."role_label" in ('physio', 'strength_trainer', 'technique_analyst')),
	CONSTRAINT "accounts_role_label_practitioners" CHECK (("accounts"."role" = 'practitioner') = ("accounts"."role_label" is not null)),
	CONSTRAINT "accounts_language_values" CHECK ("accounts"."language" in ('nl', 'en')),
	CONSTRAINT "accounts_state_values" CHECK ("accounts"."state" in ('invited', 'active', 'withdrawn', 'deactivated')),
	CONSTRAINT "accounts_second_step_key" CHECK (("accounts"."second_step_secret" is null) = ("accounts"."second_step_key_id" is null)),
	CONSTRAINT "accounts_second_step_confirmed" CHECK ("accounts"."second_step_confirmed_at" is null or "accounts"."second_step_secret" is not null),
	CONSTRAINT "accounts_second_step_counter" CHECK ("accounts"."second_step_last_counter" is null or ("accounts"."second_step_secret" is not null and "accounts"."second_step_last_counter" >= 0))
);
--> statement-breakpoint
ALTER TABLE "accounts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "invitations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organisation_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"token_hash" "bytea" NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	CONSTRAINT "invitations_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "invitations_token_hash_length" CHECK (octet_length("invitations"."token_hash") = 32)
);
--> statement-breakpoint
ALTER TABLE "invitations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "password_resets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organisation_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"token_hash" "bytea" NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	CONSTRAINT "password_resets_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "password_resets_token_hash_length" CHECK (octet_length("password_resets"."token_hash") = 32)
);
--> statement-breakpoint
ALTER TABLE "password_resets" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "recovery_codes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organisation_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"code_hash" "bytea" NOT NULL,
	"used_at" timestamp with time zone,
	CONSTRAINT "recovery_codes_code_hash_length" CHECK (octet_length("recovery_codes"."code_hash") = 32)
);
--> statement-breakpoint
ALTER TABLE "recovery_codes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "second_step_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organisation_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"token_hash" "bytea" NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	CONSTRAINT "second_step_links_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "second_step_links_token_hash_length" CHECK (octet_length("second_step_links"."token_hash") = 32)
);
--> statement-breakpoint
ALTER TABLE "second_step_links" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organisation_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"token_hash" "bytea" NOT NULL,
	"kind" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone,
	"second_step_at" timestamp with time zone,
	"failed_checks" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "sessions_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "sessions_token_hash_length" CHECK (octet_length("sessions"."token_hash") = 32),
	CONSTRAINT "sessions_kind_values" CHECK ("sessions"."kind" in ('full', 'second_step', 'setup')),
	CONSTRAINT "sessions_failed_checks_not_negative" CHECK ("sessions"."failed_checks" >= 0)
);
--> statement-breakpoint
ALTER TABLE "sessions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "sign_in_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"address_hash" "bytea" NOT NULL,
	"failed_at" timestamp with time zone NOT NULL,
	CONSTRAINT "sign_in_attempts_address_hash_length" CHECK (octet_length("sign_in_attempts"."address_hash") = 32)
);
--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_organisation_id_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_account_fk" FOREIGN KEY ("organisation_id","account_id") REFERENCES "public"."accounts"("organisation_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "password_resets" ADD CONSTRAINT "password_resets_account_fk" FOREIGN KEY ("organisation_id","account_id") REFERENCES "public"."accounts"("organisation_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recovery_codes" ADD CONSTRAINT "recovery_codes_account_fk" FOREIGN KEY ("organisation_id","account_id") REFERENCES "public"."accounts"("organisation_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "second_step_links" ADD CONSTRAINT "second_step_links_account_fk" FOREIGN KEY ("organisation_id","account_id") REFERENCES "public"."accounts"("organisation_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_account_fk" FOREIGN KEY ("organisation_id","account_id") REFERENCES "public"."accounts"("organisation_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "accounts_email_unique" ON "accounts" USING btree ("email");--> statement-breakpoint
CREATE UNIQUE INDEX "accounts_one_owner" ON "accounts" USING btree ("organisation_id") WHERE "accounts"."is_owner";--> statement-breakpoint
CREATE POLICY "accounts_isolation" ON "accounts" AS PERMISSIVE FOR ALL TO "herstelcoach_app" USING ("accounts"."organisation_id" = nullif(current_setting('app.organisation_id', true), '')::uuid) WITH CHECK ("accounts"."organisation_id" = nullif(current_setting('app.organisation_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "invitations_isolation" ON "invitations" AS PERMISSIVE FOR ALL TO "herstelcoach_app" USING ("invitations"."organisation_id" = nullif(current_setting('app.organisation_id', true), '')::uuid) WITH CHECK ("invitations"."organisation_id" = nullif(current_setting('app.organisation_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "password_resets_isolation" ON "password_resets" AS PERMISSIVE FOR ALL TO "herstelcoach_app" USING ("password_resets"."organisation_id" = nullif(current_setting('app.organisation_id', true), '')::uuid) WITH CHECK ("password_resets"."organisation_id" = nullif(current_setting('app.organisation_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "recovery_codes_isolation" ON "recovery_codes" AS PERMISSIVE FOR ALL TO "herstelcoach_app" USING ("recovery_codes"."organisation_id" = nullif(current_setting('app.organisation_id', true), '')::uuid) WITH CHECK ("recovery_codes"."organisation_id" = nullif(current_setting('app.organisation_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "second_step_links_isolation" ON "second_step_links" AS PERMISSIVE FOR ALL TO "herstelcoach_app" USING ("second_step_links"."organisation_id" = nullif(current_setting('app.organisation_id', true), '')::uuid) WITH CHECK ("second_step_links"."organisation_id" = nullif(current_setting('app.organisation_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "sessions_isolation" ON "sessions" AS PERMISSIVE FOR ALL TO "herstelcoach_app" USING ("sessions"."organisation_id" = nullif(current_setting('app.organisation_id', true), '')::uuid) WITH CHECK ("sessions"."organisation_id" = nullif(current_setting('app.organisation_id', true), '')::uuid);