ALTER TABLE "focus_sessions" ADD COLUMN "note" text;--> statement-breakpoint
ALTER TABLE "focus_sessions" ADD COLUMN "completed" boolean DEFAULT true NOT NULL;