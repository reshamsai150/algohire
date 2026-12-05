ALTER TABLE "cards" ADD COLUMN "verify_code" uuid DEFAULT gen_random_uuid() NOT NULL;--> statement-breakpoint
ALTER TABLE "cards" ADD CONSTRAINT "cards_verify_code_unique" UNIQUE("verify_code");