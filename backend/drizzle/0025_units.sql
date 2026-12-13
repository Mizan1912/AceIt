CREATE TABLE "unit_maps" (
	"exam_id" text PRIMARY KEY NOT NULL,
	"units" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "unit_maps" ADD CONSTRAINT "unit_maps_exam_id_exams_id_fk" FOREIGN KEY ("exam_id") REFERENCES "public"."exams"("id") ON DELETE no action ON UPDATE no action;