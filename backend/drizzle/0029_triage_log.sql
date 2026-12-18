CREATE TABLE "triage_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_id" uuid NOT NULL,
	"candidate_id" uuid NOT NULL,
	"from_state" text NOT NULL,
	"to_state" text NOT NULL,
	"from_topic_id" text,
	"to_topic_id" text,
	"rule" text NOT NULL,
	"reason" text NOT NULL,
	"confidence" real,
	"question_id" text,
	"dry" boolean DEFAULT false NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"undone_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "triage_log" ADD CONSTRAINT "triage_log_candidate_id_acq_questions_id_fk" FOREIGN KEY ("candidate_id") REFERENCES "public"."acq_questions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "triage_log_run" ON "triage_log" USING btree ("run_id");--> statement-breakpoint
CREATE INDEX "triage_log_cand" ON "triage_log" USING btree ("candidate_id");