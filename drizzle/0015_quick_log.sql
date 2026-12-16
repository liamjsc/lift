-- Quick log (2026-12-15): the user types what they ate, the runner on Liam's PC turns it into
-- meals through the fleet's work contract. Hand-written and idempotent; apply with psql, not
-- db:migrate (the journal is drifted, see CLAUDE.md).
CREATE TABLE IF NOT EXISTS "work_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"model" text NOT NULL,
	"prompt" text NOT NULL,
	"schema" jsonb,
	"payload" jsonb NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"lease_until" timestamp with time zone,
	"last_error" text,
	"result" jsonb,
	"usage" jsonb,
	"runner" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"done_at" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "work_items_status" ON "work_items" USING btree ("status","id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "quick_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL REFERENCES "public"."user"("id") ON DELETE cascade,
	"kind" text NOT NULL,
	"text" text NOT NULL,
	"date" date NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"error" text,
	"result" jsonb,
	"work_item_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"done_at" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "quick_log_user_date_idx" ON "quick_log" USING btree ("user_id","date");
--> statement-breakpoint
ALTER TABLE "meal" ADD COLUMN IF NOT EXISTS "quick_log_id" uuid;
--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "meal" ADD CONSTRAINT "meal_quick_log_id_quick_log_id_fk" FOREIGN KEY ("quick_log_id") REFERENCES "public"."quick_log"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
