-- Adds rate_limit for Better Auth's database rate-limit storage. The rest catches drizzle-kit's
-- snapshot up with prod: meal and the freeform columns came from 0011/0012, which were applied by
-- hand and never journaled. Every statement is idempotent, and prod's meal already has a foreign
-- key (named meal_user_id_fkey by the runtime bootstrap), so none is added there.
CREATE TABLE IF NOT EXISTS "meal" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"date" date NOT NULL,
	"slot" text,
	"description" text NOT NULL,
	"calories" integer,
	"protein_g" numeric(6, 1),
	"carbs_g" numeric(6, 1),
	"fat_g" numeric(6, 1),
	"items" jsonb,
	"notes" text,
	"batch_id" uuid,
	"order_index" integer DEFAULT 0 NOT NULL,
	"source" text DEFAULT 'agent' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "rate_limit" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"key" text NOT NULL,
	"count" integer NOT NULL,
	"last_request" bigint NOT NULL,
	CONSTRAINT "rate_limit_key_unique" UNIQUE("key")
);
--> statement-breakpoint
ALTER TABLE "workout_session" ADD COLUMN IF NOT EXISTS "muscle_groups" jsonb;--> statement-breakpoint
ALTER TABLE "workout_session" ADD COLUMN IF NOT EXISTS "intensity" text;--> statement-breakpoint
DO $$ BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'meal'::regclass AND contype = 'f') THEN
		ALTER TABLE "meal" ADD CONSTRAINT "meal_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
	END IF;
END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "meal_user_date_idx" ON "meal" USING btree ("user_id","date");
