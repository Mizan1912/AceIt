CREATE TABLE "analytics_coverage" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"exam_id" text NOT NULL,
	"calc_version" text NOT NULL,
	"filter_key" text NOT NULL,
	"filters" jsonb NOT NULL,
	"data" jsonb NOT NULL,
	"computed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "classification_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"question_id" text,
	"provider" text NOT NULL,
	"model" text NOT NULL,
	"prompt_version" text NOT NULL,
	"schema_version" text NOT NULL,
	"syllabus_version_id" text NOT NULL,
	"raw_output" text,
	"valid" boolean NOT NULL,
	"errors" text[] NOT NULL,
	"confidence" real,
	"band" text,
	"ms" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "exam_papers" (
	"id" text PRIMARY KEY NOT NULL,
	"exam_id" text NOT NULL,
	"year" integer NOT NULL,
	"session" text,
	"title" text NOT NULL,
	"total_questions" integer,
	"total_marks" real,
	"source_url" text,
	"verification_status" text NOT NULL,
	"notes" text
);
--> statement-breakpoint
CREATE TABLE "question_source_occurrences" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"question_id" text NOT NULL,
	"acq_source_id" uuid,
	"acq_question_id" uuid,
	"source_url" text,
	"domain" text,
	"page" integer,
	"question_number" text,
	"wording" text,
	"answer_key" text,
	"corroboration" text NOT NULL,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "question_topic_mappings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"question_id" text NOT NULL,
	"syllabus_version_id" text NOT NULL,
	"subject_id" text NOT NULL,
	"chapter_id" text NOT NULL,
	"primary_topic_id" text NOT NULL,
	"secondary_topic_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"difficulty" text,
	"confidence" real,
	"band" text,
	"rationale" text,
	"evidence" text[],
	"method" text NOT NULL,
	"status" text NOT NULL,
	"run_id" uuid,
	"reviewer" text,
	"reason" text,
	"replaces_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "taxonomy_review_queue" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"question_id" text NOT NULL,
	"mapping_id" uuid,
	"reason" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"decision" text,
	"reviewer" text,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "topic_analytics_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"exam_id" text NOT NULL,
	"calc_version" text NOT NULL,
	"filter_key" text NOT NULL,
	"filters" jsonb NOT NULL,
	"topic_id" text NOT NULL,
	"metrics" jsonb NOT NULL,
	"computed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "topic_priority_scores" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"exam_id" text NOT NULL,
	"topic_id" text NOT NULL,
	"algorithm_version" text NOT NULL,
	"factors" jsonb NOT NULL,
	"weights" jsonb NOT NULL,
	"missing" text[] NOT NULL,
	"exam_score" real,
	"personal_score" real,
	"partial" boolean NOT NULL,
	"reasons" text[] NOT NULL,
	"dismissed_at" timestamp with time zone,
	"generated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "questions" ADD COLUMN "paper_id" text;--> statement-breakpoint
ALTER TABLE "questions" ADD COLUMN "marks" real;--> statement-breakpoint
ALTER TABLE "questions" ADD COLUMN "content_hash" text;--> statement-breakpoint
ALTER TABLE "syllabus_versions" ADD COLUMN "effective_from" date;--> statement-breakpoint
ALTER TABLE "syllabus_versions" ADD COLUMN "effective_to" date;--> statement-breakpoint
ALTER TABLE "exam_papers" ADD CONSTRAINT "exam_papers_exam_id_exams_id_fk" FOREIGN KEY ("exam_id") REFERENCES "public"."exams"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_source_occurrences" ADD CONSTRAINT "question_source_occurrences_question_id_questions_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."questions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_topic_mappings" ADD CONSTRAINT "question_topic_mappings_question_id_questions_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."questions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_topic_mappings" ADD CONSTRAINT "question_topic_mappings_syllabus_version_id_syllabus_versions_id_fk" FOREIGN KEY ("syllabus_version_id") REFERENCES "public"."syllabus_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_topic_mappings" ADD CONSTRAINT "question_topic_mappings_primary_topic_id_topics_id_fk" FOREIGN KEY ("primary_topic_id") REFERENCES "public"."topics"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "taxonomy_review_queue" ADD CONSTRAINT "taxonomy_review_queue_question_id_questions_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."questions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "topic_priority_scores" ADD CONSTRAINT "topic_priority_scores_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ac_key" ON "analytics_coverage" USING btree ("exam_id","filter_key","computed_at");--> statement-breakpoint
CREATE INDEX "classification_runs_question" ON "classification_runs" USING btree ("question_id");--> statement-breakpoint
CREATE INDEX "qso_question" ON "question_source_occurrences" USING btree ("question_id");--> statement-breakpoint
CREATE UNIQUE INDEX "qso_acq" ON "question_source_occurrences" USING btree ("question_id","acq_question_id");--> statement-breakpoint
CREATE INDEX "qtm_question" ON "question_topic_mappings" USING btree ("question_id","status");--> statement-breakpoint
CREATE INDEX "qtm_topic" ON "question_topic_mappings" USING btree ("primary_topic_id","status");--> statement-breakpoint
CREATE INDEX "trq_status" ON "taxonomy_review_queue" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "tas_key" ON "topic_analytics_snapshots" USING btree ("exam_id","filter_key");--> statement-breakpoint
CREATE INDEX "tps_user" ON "topic_priority_scores" USING btree ("user_id","exam_id");