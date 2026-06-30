CREATE TYPE "public"."load_type" AS ENUM('barbell', 'dumbbell_per_hand', 'dumbbell_total', 'bodyweight', 'bodyweight_plus', 'plate_loaded', 'machine', 'cable', 'banded', 'other');--> statement-breakpoint
CREATE TYPE "public"."set_type" AS ENUM('warmup', 'working', 'drop', 'failure');--> statement-breakpoint
CREATE TABLE "exercise" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"load_type" "load_type" NOT NULL,
	"equipment" text,
	"category" text,
	"primary_muscle" text,
	"parent_exercise_id" uuid,
	"source" text,
	"is_custom" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "exercise_alias" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"exercise_id" uuid NOT NULL,
	"alias" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "session_exercise" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"exercise_id" uuid NOT NULL,
	"order_index" integer DEFAULT 0 NOT NULL,
	"superset_id" uuid,
	"notes" text
);
--> statement-breakpoint
CREATE TABLE "set_entry" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_exercise_id" uuid NOT NULL,
	"order_index" integer DEFAULT 0 NOT NULL,
	"weight" numeric(6, 2),
	"reps" integer,
	"rpe" numeric(3, 1),
	"set_type" "set_type" DEFAULT 'working' NOT NULL,
	"is_pr" boolean DEFAULT false NOT NULL,
	"completed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "user" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"username" text,
	"name" text,
	"email" text,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_username_unique" UNIQUE("username"),
	CONSTRAINT "user_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "workout_session" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"date" date NOT NULL,
	"title" text,
	"notes" text,
	"started_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "exercise_alias" ADD CONSTRAINT "exercise_alias_exercise_id_exercise_id_fk" FOREIGN KEY ("exercise_id") REFERENCES "public"."exercise"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_exercise" ADD CONSTRAINT "session_exercise_session_id_workout_session_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."workout_session"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_exercise" ADD CONSTRAINT "session_exercise_exercise_id_exercise_id_fk" FOREIGN KEY ("exercise_id") REFERENCES "public"."exercise"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "set_entry" ADD CONSTRAINT "set_entry_session_exercise_id_session_exercise_id_fk" FOREIGN KEY ("session_exercise_id") REFERENCES "public"."session_exercise"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workout_session" ADD CONSTRAINT "workout_session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "exercise_slug_uq" ON "exercise" USING btree ("slug");--> statement-breakpoint
CREATE UNIQUE INDEX "exercise_alias_lower_uq" ON "exercise_alias" USING btree (lower("alias"));--> statement-breakpoint
CREATE INDEX "session_exercise_session_idx" ON "session_exercise" USING btree ("session_id");--> statement-breakpoint
CREATE INDEX "set_entry_se_idx" ON "set_entry" USING btree ("session_exercise_id");--> statement-breakpoint
CREATE INDEX "workout_session_user_date_idx" ON "workout_session" USING btree ("user_id","date");--> statement-breakpoint
CREATE VIEW "public"."set_volume" AS (
	SELECT
		s.id AS set_entry_id,
		se.session_id,
		se.exercise_id,
		ex.load_type,
		s.weight,
		s.reps,
		CASE
			WHEN s.weight IS NULL OR s.reps IS NULL THEN NULL
			WHEN ex.load_type = 'dumbbell_per_hand' THEN s.weight * s.reps * 2
			WHEN ex.load_type = 'bodyweight' THEN 0
			ELSE s.weight * s.reps
		END AS volume
	FROM "set_entry" s
	JOIN "session_exercise" se ON se.id = s.session_exercise_id
	JOIN "exercise" ex ON ex.id = se.exercise_id
);