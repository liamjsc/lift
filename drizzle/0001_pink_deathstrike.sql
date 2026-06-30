CREATE TYPE "public"."session_status" AS ENUM('planned', 'active', 'completed');--> statement-breakpoint
ALTER TABLE "workout_session" ADD COLUMN "status" "session_status" DEFAULT 'active' NOT NULL;--> statement-breakpoint
ALTER TABLE "workout_session" ADD COLUMN "source" text DEFAULT 'manual' NOT NULL;--> statement-breakpoint
CREATE INDEX "workout_session_user_status_idx" ON "workout_session" USING btree ("user_id","status");--> statement-breakpoint
-- Backfill: every pre-existing session is imported history → completed / import.
-- (At migration time there are no in-progress sessions; this is non-destructive.)
UPDATE "workout_session" SET "status" = 'completed', "source" = 'import';