CREATE TABLE "applications" (
	"exam" text NOT NULL,
	"application" text NOT NULL,
	"name" text NOT NULL,
	"districts" jsonb NOT NULL,
	"need" text NOT NULL,
	"waiver" boolean DEFAULT false NOT NULL,
	"applied_at" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "applications_exam_application_pk" PRIMARY KEY("exam","application")
);
--> statement-breakpoint
ALTER TABLE "outbox" DROP CONSTRAINT "outbox_intent_fees_intent_fk";
