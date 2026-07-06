-- Idempotent: prod may already have these columns — they're bootstrapped at runtime by
-- src/lib/server/activity.ts (the machine that shipped this feature has no DATABASE_URL;
-- see that module's note). Safe to run either before or after the bootstrap.
ALTER TABLE "workout_session" ADD COLUMN IF NOT EXISTS "activity_type" text;--> statement-breakpoint
ALTER TABLE "workout_session" ADD COLUMN IF NOT EXISTS "duration_min" integer;
