CREATE TABLE "sheets" (
	"id" uuid PRIMARY KEY NOT NULL,
	"exam" text NOT NULL,
	"digest" text NOT NULL,
	"object_key" text NOT NULL,
	"size" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "upload_parts" (
	"upload" uuid NOT NULL,
	"part" integer NOT NULL,
	"digest" text NOT NULL,
	"size" integer NOT NULL,
	"object_key" text NOT NULL,
	CONSTRAINT "upload_parts_upload_part_pk" PRIMARY KEY("upload","part"),
	CONSTRAINT "positive_part" CHECK ("upload_parts"."part">0 AND "upload_parts"."size">0)
);
--> statement-breakpoint
CREATE TABLE "uploads" (
	"id" uuid PRIMARY KEY NOT NULL,
	"hub" text NOT NULL,
	"exam" text NOT NULL,
	"client_key" text NOT NULL,
	"expected_bytes" integer NOT NULL,
	"expected_parts" integer NOT NULL,
	"expected_sha" text NOT NULL,
	"sheet" uuid,
	CONSTRAINT "positive_upload_limits" CHECK ("uploads"."expected_bytes">0 AND "uploads"."expected_parts">0)
);
--> statement-breakpoint
ALTER TABLE "upload_parts" ADD CONSTRAINT "upload_parts_upload_uploads_id_fk" FOREIGN KEY ("upload") REFERENCES "public"."uploads"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "one_sheet_per_exam_and_digest" ON "sheets" USING btree ("exam","digest");--> statement-breakpoint
CREATE UNIQUE INDEX "one_session_per_hub_key" ON "uploads" USING btree ("hub","exam","client_key");