-- Idempotent: prod may already have this table — it's bootstrapped at runtime by
-- src/lib/server/progress.ts (the machine that shipped this feature has no DATABASE_URL;
-- see that module's note). Safe to run either before or after the bootstrap.
CREATE TABLE IF NOT EXISTS "starred_exercise" (
	"user_id" uuid NOT NULL,
	"exercise_id" uuid NOT NULL,
	"order_index" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "starred_exercise_user_id_exercise_id_pk" PRIMARY KEY("user_id","exercise_id")
);
--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "starred_exercise" ADD CONSTRAINT "starred_exercise_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "starred_exercise" ADD CONSTRAINT "starred_exercise_exercise_id_exercise_id_fk" FOREIGN KEY ("exercise_id") REFERENCES "public"."exercise"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
