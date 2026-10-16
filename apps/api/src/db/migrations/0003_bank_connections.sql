CREATE TYPE "public"."bank_connection_status" AS ENUM('pending', 'active', 'expired', 'revoked', 'error');--> statement-breakpoint
CREATE TABLE "bank_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" uuid NOT NULL,
	"connection_id" uuid NOT NULL,
	"provider_account_uid" text NOT NULL,
	"identification_hash" text,
	"iban_masked" text,
	"name" text,
	"currency" char(3) NOT NULL,
	"account_id" uuid,
	"last_synced_at" timestamp with time zone,
	"last_transaction_date" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bank_connections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" uuid NOT NULL,
	"provider" text DEFAULT 'enablebanking' NOT NULL,
	"aspsp_name" text NOT NULL,
	"aspsp_country" char(2) NOT NULL,
	"status" "bank_connection_status" DEFAULT 'pending' NOT NULL,
	"session_ref_enc" text,
	"state_hash" text,
	"state_expires_at" timestamp with time zone,
	"psu_headers" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"replaces_connection_id" uuid,
	"consent_valid_until" timestamp with time zone,
	"last_sync_at" timestamp with time zone,
	"sync_started_at" timestamp with time zone,
	"next_sync_after" timestamp with time zone,
	"last_error" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "bank_accounts" ADD CONSTRAINT "bank_accounts_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_accounts" ADD CONSTRAINT "bank_accounts_connection_id_bank_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."bank_connections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_accounts" ADD CONSTRAINT "bank_accounts_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_connections" ADD CONSTRAINT "bank_connections_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_connections" ADD CONSTRAINT "bank_connections_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "bank_accounts_uid_unique" ON "bank_accounts" USING btree ("connection_id","provider_account_uid");--> statement-breakpoint
CREATE INDEX "bank_accounts_household_idx" ON "bank_accounts" USING btree ("household_id");--> statement-breakpoint
CREATE UNIQUE INDEX "bank_accounts_account_unique" ON "bank_accounts" USING btree ("account_id") WHERE "bank_accounts"."account_id" is not null;--> statement-breakpoint
CREATE INDEX "bank_connections_household_idx" ON "bank_connections" USING btree ("household_id");--> statement-breakpoint
CREATE UNIQUE INDEX "bank_connections_state_unique" ON "bank_connections" USING btree ("state_hash") WHERE "bank_connections"."state_hash" is not null;