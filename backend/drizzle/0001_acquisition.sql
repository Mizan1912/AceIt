CREATE TABLE "acq_changes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"exam_id" text NOT NULL,
	"source_id" uuid NOT NULL,
	"detected_at" timestamp with time zone DEFAULT now() NOT NULL,
	"previous_hash" text,
	"new_hash" text NOT NULL,
	"previous_snapshot" text,
	"new_snapshot" text NOT NULL,
	"summary" text NOT NULL,
	"added_links" jsonb NOT NULL,
	"removed_links" jsonb NOT NULL,
	"status" text DEFAULT 'new' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "acq_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"exam_id" text NOT NULL,
	"run_id" uuid,
	"source_id" uuid,
	"stage" text NOT NULL,
	"target" text NOT NULL,
	"method" text,
	"http_status" integer,
	"ok" boolean NOT NULL,
	"message" text,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "acq_questions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"exam_id" text NOT NULL,
	"source_id" uuid NOT NULL,
	"page" integer,
	"question_number" text,
	"section_heading" text,
	"stem" text NOT NULL,
	"options" jsonb NOT NULL,
	"answer_key" text,
	"answer_evidence" text,
	"explanation" text,
	"subject_id" text,
	"topic_id" text,
	"topic_score" integer,
	"provenance_class" text NOT NULL,
	"year" integer,
	"session" text,
	"fingerprint" text NOT NULL,
	"duplicate_of" uuid,
	"corroborations" integer DEFAULT 1 NOT NULL,
	"variants" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"state" text DEFAULT 'pending_review' NOT NULL,
	"parse_warnings" text[] DEFAULT '{}' NOT NULL,
	"question_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reviewed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "acq_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"exam_id" text NOT NULL,
	"kind" text NOT NULL,
	"status" text DEFAULT 'running' NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"stats" jsonb,
	"message" text
);
--> statement-breakpoint
CREATE TABLE "acq_sources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"exam_id" text NOT NULL,
	"canonical_url" text NOT NULL,
	"discovered_from" text,
	"discovery_query" text,
	"domain" text NOT NULL,
	"publisher" text,
	"source_type" text NOT NULL,
	"access_type" text DEFAULT 'public' NOT NULL,
	"content_kind" text,
	"mime_type" text,
	"title" text,
	"year" integer,
	"session" text,
	"relevance" integer DEFAULT 0 NOT NULL,
	"depth" integer DEFAULT 0 NOT NULL,
	"state" text DEFAULT 'discovered' NOT NULL,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"fetched_at" timestamp with time zone,
	"last_checked_at" timestamp with time zone,
	"next_check_at" timestamp with time zone,
	"http_status" integer,
	"content_hash" text,
	"snapshot_path" text,
	"extraction_method" text,
	"page_count" integer,
	"text_chars" integer,
	"questions_found" integer,
	"rights_notes" text,
	"monitor" boolean DEFAULT false NOT NULL,
	"retry_count" integer DEFAULT 0 NOT NULL,
	"last_error" text
);
--> statement-breakpoint
ALTER TABLE "acq_changes" ADD CONSTRAINT "acq_changes_source_id_acq_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."acq_sources"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "acq_events" ADD CONSTRAINT "acq_events_source_id_acq_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."acq_sources"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "acq_questions" ADD CONSTRAINT "acq_questions_source_id_acq_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."acq_sources"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "acq_questions" ADD CONSTRAINT "acq_questions_topic_id_topics_id_fk" FOREIGN KEY ("topic_id") REFERENCES "public"."topics"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "acq_changes_exam" ON "acq_changes" USING btree ("exam_id","detected_at");--> statement-breakpoint
CREATE INDEX "acq_events_exam_at" ON "acq_events" USING btree ("exam_id","at");--> statement-breakpoint
CREATE INDEX "acq_questions_state" ON "acq_questions" USING btree ("exam_id","state");--> statement-breakpoint
CREATE INDEX "acq_questions_fp" ON "acq_questions" USING btree ("exam_id","fingerprint");--> statement-breakpoint
CREATE UNIQUE INDEX "acq_sources_exam_url" ON "acq_sources" USING btree ("exam_id","canonical_url");--> statement-breakpoint
CREATE INDEX "acq_sources_state" ON "acq_sources" USING btree ("exam_id","state");