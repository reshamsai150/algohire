ALTER TABLE "applications" ADD COLUMN "identity" text NOT NULL;--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN "dob" text NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "one_application_per_identity" ON "applications" USING btree ("exam","identity");