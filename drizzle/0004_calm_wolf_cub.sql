CREATE TABLE "goal" (
	"user_id" uuid NOT NULL,
	"muscle_group" text NOT NULL,
	"weekly_set_target" integer NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "goal_user_id_muscle_group_pk" PRIMARY KEY("user_id","muscle_group")
);
--> statement-breakpoint
ALTER TABLE "goal" ADD CONSTRAINT "goal_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;