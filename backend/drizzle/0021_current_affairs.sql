CREATE TABLE "current_affairs" (
	"id" text PRIMARY KEY NOT NULL,
	"day" text NOT NULL,
	"category" text NOT NULL,
	"story" text,
	"text" text NOT NULL,
	"tags" text[] NOT NULL,
	"source_url" text NOT NULL,
	"source_label" text NOT NULL,
	"licence" text,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "current_affairs_day" ON "current_affairs" USING btree ("day");