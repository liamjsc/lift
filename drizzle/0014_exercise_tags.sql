-- Exercise tags for the workout builder's filters: secondary muscles (same vocabulary as
-- primary_muscle), push/pull/static, and compound/isolation. scripts/backfill-exercise-tags.mjs
-- fills them from free-exercise-db and the vault registry. Idempotent; apply with psql (CLAUDE.md).
ALTER TABLE "exercise" ADD COLUMN IF NOT EXISTS "secondary_muscles" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "exercise" ADD COLUMN IF NOT EXISTS "force" text;--> statement-breakpoint
ALTER TABLE "exercise" ADD COLUMN IF NOT EXISTS "mechanic" text;--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "exercise" ADD CONSTRAINT "exercise_force_check" CHECK ("force" IN ('push', 'pull', 'static'));
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "exercise" ADD CONSTRAINT "exercise_mechanic_check" CHECK ("mechanic" IN ('compound', 'isolation'));
EXCEPTION WHEN duplicate_object THEN null; END $$;
