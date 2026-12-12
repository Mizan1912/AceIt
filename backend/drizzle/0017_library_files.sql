ALTER TABLE "study_docs" ADD COLUMN "filename" text;--> statement-breakpoint
ALTER TABLE "study_docs" ADD COLUMN "mime_type" text;--> statement-breakpoint
ALTER TABLE "study_docs" ADD COLUMN "size_bytes" integer;--> statement-breakpoint
ALTER TABLE "study_docs" ADD COLUMN "sha256" text;--> statement-breakpoint
ALTER TABLE "study_docs" ADD COLUMN "storage_path" text;--> statement-breakpoint
ALTER TABLE "study_docs" ADD COLUMN "tags" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "study_docs" ADD COLUMN "topic_ids" text[] DEFAULT '{}' NOT NULL;