ALTER TABLE "student_mistakes" ADD COLUMN "review_step" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "student_mistakes" ADD COLUMN "due_at" timestamp with time zone DEFAULT now() + interval '1 day' NOT NULL;--> statement-breakpoint
UPDATE "student_mistakes" SET "due_at" = "created_at" + interval '1 day';
