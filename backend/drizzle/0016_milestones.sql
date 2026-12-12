CREATE TABLE "exam_milestones" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"exam_id" text NOT NULL,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"event_date" date NOT NULL,
	"published_on" date,
	"detected_at" timestamp with time zone DEFAULT now() NOT NULL,
	"status" text DEFAULT 'proposed' NOT NULL,
	"confidence" text DEFAULT 'low' NOT NULL,
	"source_url" text,
	"source_label" text NOT NULL,
	"change_id" uuid,
	"replaced_by" uuid,
	"note" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sources" ADD COLUMN "published_on" date;--> statement-breakpoint
ALTER TABLE "sources" ADD COLUMN "maintainer" text;--> statement-breakpoint
CREATE INDEX "exam_milestones_exam" ON "exam_milestones" USING btree ("exam_id","event_date");