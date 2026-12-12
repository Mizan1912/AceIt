ALTER TABLE "acq_questions" ADD COLUMN "answer_origin" text;--> statement-breakpoint
ALTER TABLE "acq_questions" ADD COLUMN "answer_set_at" timestamp with time zone;--> statement-breakpoint
UPDATE "acq_questions" SET "answer_origin" = 'printed' WHERE "answer_key" IS NOT NULL AND "answer_evidence" = 'answer key in the same document';--> statement-breakpoint
UPDATE "acq_questions" SET "answer_origin" = 'manual' WHERE "answer_key" IS NOT NULL AND "answer_origin" IS NULL AND "reviewed_at" IS NOT NULL;
