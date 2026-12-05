CREATE TABLE "allocations" (
	"exam" text NOT NULL,
	"input_hash" text NOT NULL,
	"decision_count" integer NOT NULL,
	CONSTRAINT "allocations_exam_pk" PRIMARY KEY("exam")
);
--> statement-breakpoint
CREATE TABLE "cards" (
	"exam" text NOT NULL,
	"candidate" text NOT NULL,
	"revision" integer NOT NULL,
	"slot" text NOT NULL,
	"shift" integer NOT NULL,
	"kind" text NOT NULL,
	"seat" integer NOT NULL,
	"decision" jsonb NOT NULL,
	"object_key" text,
	"ready_at" timestamp with time zone,
	CONSTRAINT "cards_exam_candidate_revision_pk" PRIMARY KEY("exam","candidate","revision")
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
CREATE TABLE "paid_admissions" (
	"exam" text NOT NULL,
	"candidate" text NOT NULL,
	"fee_event" uuid NOT NULL,
	CONSTRAINT "paid_admissions_exam_candidate_pk" PRIMARY KEY("exam","candidate")
);
--> statement-breakpoint
CREATE UNIQUE INDEX "unique_exam_seat" ON "cards" USING btree ("exam","slot","shift","kind","seat","revision");