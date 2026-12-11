CREATE TABLE "answer_attempts" (
	"attempt_id" uuid NOT NULL,
	"question_id" text NOT NULL,
	"user_id" uuid NOT NULL,
	"selected" text,
	"marked_for_review" boolean DEFAULT false NOT NULL,
	"time_spent_ms" integer DEFAULT 0 NOT NULL,
	"confidence" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "answer_attempts_attempt_id_question_id_pk" PRIMARY KEY("attempt_id","question_id")
);
--> statement-breakpoint
CREATE TABLE "attempt_questions" (
	"attempt_id" uuid NOT NULL,
	"question_id" text NOT NULL,
	"position" integer NOT NULL,
	"section_id" text NOT NULL,
	"answer_key" text NOT NULL,
	CONSTRAINT "attempt_questions_attempt_id_question_id_pk" PRIMARY KEY("attempt_id","question_id")
);
--> statement-breakpoint
CREATE TABLE "test_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"exam_id" text NOT NULL,
	"pattern_version_id" text,
	"topic_id" text,
	"title" text NOT NULL,
	"is_full_length" boolean DEFAULT false NOT NULL,
	"duration_minutes" integer,
	"config" jsonb NOT NULL,
	"status" text DEFAULT 'in_progress' NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deadline_at" timestamp with time zone,
	"submitted_at" timestamp with time zone,
	"result" jsonb
);
--> statement-breakpoint
CREATE TABLE "chapters" (
	"id" text PRIMARY KEY NOT NULL,
	"subject_id" text NOT NULL,
	"name" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "eligibility_facts" (
	"id" text PRIMARY KEY NOT NULL,
	"exam_id" text NOT NULL,
	"year" integer NOT NULL,
	"programme_ids" text[] NOT NULL,
	"category" text NOT NULL,
	"statement" text NOT NULL,
	"source_ids" text[] NOT NULL,
	"verification_status" text NOT NULL,
	"last_checked_at" date NOT NULL,
	"notes" text
);
--> statement-breakpoint
CREATE TABLE "exams" (
	"id" text PRIMARY KEY NOT NULL,
	"short_name" text NOT NULL,
	"name" text NOT NULL,
	"authority_name" text NOT NULL,
	"authority_url" text NOT NULL,
	"description" text NOT NULL,
	"programmes" jsonb NOT NULL,
	"source_ids" text[] NOT NULL,
	"verification_status" text NOT NULL,
	"last_checked_at" date NOT NULL,
	"notes" text
);
--> statement-breakpoint
CREATE TABLE "student_mistakes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"question_id" text NOT NULL,
	"topic_id" text NOT NULL,
	"first_attempt_id" uuid,
	"last_attempt_id" uuid,
	"last_selected" text,
	"correct_answer" text NOT NULL,
	"cause" text,
	"status" text DEFAULT 'open' NOT NULL,
	"times_wrong" integer DEFAULT 1 NOT NULL,
	"review_count" integer DEFAULT 0 NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "exam_pattern_versions" (
	"id" text PRIMARY KEY NOT NULL,
	"exam_id" text NOT NULL,
	"year" integer NOT NULL,
	"status" text NOT NULL,
	"applies_to" text[] NOT NULL,
	"mode" text,
	"language" text,
	"duration_minutes" integer,
	"sections" jsonb NOT NULL,
	"source_ids" text[] NOT NULL,
	"verification_status" text NOT NULL,
	"last_checked_at" date NOT NULL,
	"notes" text
);
--> statement-breakpoint
CREATE TABLE "question_provenance" (
	"question_id" text PRIMARY KEY NOT NULL,
	"source_ids" text[] NOT NULL,
	"licence" text,
	"author" text,
	"notes" text
);
--> statement-breakpoint
CREATE TABLE "questions" (
	"id" text PRIMARY KEY NOT NULL,
	"exam_id" text NOT NULL,
	"topic_id" text NOT NULL,
	"type" text NOT NULL,
	"stem" text NOT NULL,
	"options" jsonb NOT NULL,
	"answer_key" text NOT NULL,
	"explanation" text,
	"difficulty" text,
	"provenance_class" text NOT NULL,
	"verification_status" text NOT NULL,
	"year" integer,
	"session" text,
	"active" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sources" (
	"id" text PRIMARY KEY NOT NULL,
	"exam_id" text NOT NULL,
	"title" text NOT NULL,
	"url" text NOT NULL,
	"publisher" text NOT NULL,
	"kind" text NOT NULL,
	"accessed_at" date NOT NULL,
	"notes" text
);
--> statement-breakpoint
CREATE TABLE "subjects" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "syllabus_entries" (
	"syllabus_version_id" text NOT NULL,
	"topic_id" text NOT NULL,
	"subject_order" integer NOT NULL,
	"chapter_order" integer NOT NULL,
	"topic_order" integer NOT NULL,
	CONSTRAINT "syllabus_entries_syllabus_version_id_topic_id_pk" PRIMARY KEY("syllabus_version_id","topic_id")
);
--> statement-breakpoint
CREATE TABLE "syllabus_versions" (
	"id" text PRIMARY KEY NOT NULL,
	"exam_id" text NOT NULL,
	"year" integer NOT NULL,
	"applies_to" text[] NOT NULL,
	"source_ids" text[] NOT NULL,
	"verification_status" text NOT NULL,
	"last_checked_at" date NOT NULL,
	"notes" text
);
--> statement-breakpoint
CREATE TABLE "topic_progress" (
	"user_id" uuid NOT NULL,
	"topic_id" text NOT NULL,
	"status" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "topic_progress_user_id_topic_id_pk" PRIMARY KEY("user_id","topic_id")
);
--> statement-breakpoint
CREATE TABLE "topics" (
	"id" text PRIMARY KEY NOT NULL,
	"chapter_id" text NOT NULL,
	"name" text NOT NULL,
	"summary" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"display_name" text NOT NULL,
	"exam_id" text,
	"target_year" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "answer_attempts" ADD CONSTRAINT "answer_attempts_attempt_id_test_attempts_id_fk" FOREIGN KEY ("attempt_id") REFERENCES "public"."test_attempts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "answer_attempts" ADD CONSTRAINT "answer_attempts_question_id_questions_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."questions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "answer_attempts" ADD CONSTRAINT "answer_attempts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attempt_questions" ADD CONSTRAINT "attempt_questions_attempt_id_test_attempts_id_fk" FOREIGN KEY ("attempt_id") REFERENCES "public"."test_attempts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attempt_questions" ADD CONSTRAINT "attempt_questions_question_id_questions_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."questions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test_attempts" ADD CONSTRAINT "test_attempts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test_attempts" ADD CONSTRAINT "test_attempts_exam_id_exams_id_fk" FOREIGN KEY ("exam_id") REFERENCES "public"."exams"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test_attempts" ADD CONSTRAINT "test_attempts_pattern_version_id_exam_pattern_versions_id_fk" FOREIGN KEY ("pattern_version_id") REFERENCES "public"."exam_pattern_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test_attempts" ADD CONSTRAINT "test_attempts_topic_id_topics_id_fk" FOREIGN KEY ("topic_id") REFERENCES "public"."topics"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chapters" ADD CONSTRAINT "chapters_subject_id_subjects_id_fk" FOREIGN KEY ("subject_id") REFERENCES "public"."subjects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "eligibility_facts" ADD CONSTRAINT "eligibility_facts_exam_id_exams_id_fk" FOREIGN KEY ("exam_id") REFERENCES "public"."exams"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_mistakes" ADD CONSTRAINT "student_mistakes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_mistakes" ADD CONSTRAINT "student_mistakes_question_id_questions_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."questions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_mistakes" ADD CONSTRAINT "student_mistakes_topic_id_topics_id_fk" FOREIGN KEY ("topic_id") REFERENCES "public"."topics"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_mistakes" ADD CONSTRAINT "student_mistakes_first_attempt_id_test_attempts_id_fk" FOREIGN KEY ("first_attempt_id") REFERENCES "public"."test_attempts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_mistakes" ADD CONSTRAINT "student_mistakes_last_attempt_id_test_attempts_id_fk" FOREIGN KEY ("last_attempt_id") REFERENCES "public"."test_attempts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_pattern_versions" ADD CONSTRAINT "exam_pattern_versions_exam_id_exams_id_fk" FOREIGN KEY ("exam_id") REFERENCES "public"."exams"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_provenance" ADD CONSTRAINT "question_provenance_question_id_questions_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."questions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "questions" ADD CONSTRAINT "questions_exam_id_exams_id_fk" FOREIGN KEY ("exam_id") REFERENCES "public"."exams"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "questions" ADD CONSTRAINT "questions_topic_id_topics_id_fk" FOREIGN KEY ("topic_id") REFERENCES "public"."topics"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "syllabus_entries" ADD CONSTRAINT "syllabus_entries_syllabus_version_id_syllabus_versions_id_fk" FOREIGN KEY ("syllabus_version_id") REFERENCES "public"."syllabus_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "syllabus_entries" ADD CONSTRAINT "syllabus_entries_topic_id_topics_id_fk" FOREIGN KEY ("topic_id") REFERENCES "public"."topics"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "syllabus_versions" ADD CONSTRAINT "syllabus_versions_exam_id_exams_id_fk" FOREIGN KEY ("exam_id") REFERENCES "public"."exams"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "topic_progress" ADD CONSTRAINT "topic_progress_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "topic_progress" ADD CONSTRAINT "topic_progress_topic_id_topics_id_fk" FOREIGN KEY ("topic_id") REFERENCES "public"."topics"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "topics" ADD CONSTRAINT "topics_chapter_id_chapters_id_fk" FOREIGN KEY ("chapter_id") REFERENCES "public"."chapters"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_exam_id_exams_id_fk" FOREIGN KEY ("exam_id") REFERENCES "public"."exams"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "attempts_user" ON "test_attempts" USING btree ("user_id","started_at");--> statement-breakpoint
CREATE INDEX "eligibility_exam_year" ON "eligibility_facts" USING btree ("exam_id","year");--> statement-breakpoint
CREATE UNIQUE INDEX "mistakes_user_question" ON "student_mistakes" USING btree ("user_id","question_id");--> statement-breakpoint
CREATE INDEX "mistakes_user_status" ON "student_mistakes" USING btree ("user_id","status");--> statement-breakpoint
CREATE INDEX "questions_topic" ON "questions" USING btree ("topic_id");