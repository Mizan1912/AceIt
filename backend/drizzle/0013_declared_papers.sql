CREATE TABLE "question_verifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"question_id" text NOT NULL,
	"method" text NOT NULL,
	"note" text,
	"evidence_url" text,
	"from_class" text NOT NULL,
	"to_class" text NOT NULL,
	"from_status" text NOT NULL,
	"to_status" text NOT NULL,
	"by" text DEFAULT 'you' NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "acq_sources" ADD COLUMN "attestation" jsonb;--> statement-breakpoint
ALTER TABLE "exam_papers" ADD COLUMN "declared_by_user" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "exam_papers" ADD COLUMN "acq_source_id" uuid;--> statement-breakpoint
ALTER TABLE "exam_papers" ADD COLUMN "declared_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "questions" ADD COLUMN "verification_method" text;--> statement-breakpoint
ALTER TABLE "question_verifications" ADD CONSTRAINT "question_verifications_question_id_questions_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."questions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "qv_question" ON "question_verifications" USING btree ("question_id");