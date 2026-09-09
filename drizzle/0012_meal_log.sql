-- Idempotent: prod may already have this table — it's bootstrapped at runtime by
-- src/lib/server/meals.ts (the machine that shipped this feature has no DATABASE_URL;
-- see that module's note). Safe to run either before or after the bootstrap.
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
DO $$ BEGIN
	ALTER TABLE "meal" ADD CONSTRAINT "meal_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "meal_user_date_idx" ON "meal" USING btree ("user_id","date");
