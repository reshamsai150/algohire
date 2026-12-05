CREATE TABLE "marks" (
	"exam" text NOT NULL,
	"version" integer NOT NULL,
	"candidate" text NOT NULL,
	"data" jsonb NOT NULL,
	CONSTRAINT "marks_exam_version_candidate_pk" PRIMARY KEY("exam","version","candidate")
);
--> statement-breakpoint
CREATE TABLE "outbox" (
	"id" uuid PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"payload" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"published_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "revisions" (
	"exam" text NOT NULL,
	"version" integer NOT NULL,
	"digest" text NOT NULL,
	"input" jsonb NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"publish_at" timestamp with time zone,
	"done_at" timestamp with time zone,
	CONSTRAINT "revisions_exam_version_pk" PRIMARY KEY("exam","version")
);
