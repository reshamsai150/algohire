CREATE TABLE "applicants" (
	"exam" text NOT NULL,
	"candidate" text NOT NULL,
	"name" text NOT NULL,
	"districts" jsonb NOT NULL,
	"need" text NOT NULL,
	"applied_at" bigint NOT NULL,
	CONSTRAINT "applicants_exam_candidate_pk" PRIMARY KEY("exam","candidate")
);
