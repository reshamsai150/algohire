CREATE TABLE "gateway_callbacks" (
	"id" uuid PRIMARY KEY NOT NULL,
	"intent" uuid NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fees" (
	"exam" text NOT NULL,
	"application" text NOT NULL,
	"intent" uuid PRIMARY KEY NOT NULL,
	"amount" integer NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"charge" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"confirmed_at" timestamp with time zone,
	CONSTRAINT "fees_charge_unique" UNIQUE("charge"),
	CONSTRAINT "fee_amount_positive" CHECK ("fees"."amount">0),
	CONSTRAINT "fee_state_valid" CHECK (("fees"."status"='pending' AND "fees"."charge" IS NULL AND "fees"."confirmed_at" IS NULL) OR ("fees"."status"='confirmed' AND "fees"."charge" IS NOT NULL AND "fees"."confirmed_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "outbox" (
	"id" uuid PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"intent" uuid NOT NULL,
	"payload" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"published_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "gateway_callbacks" ADD CONSTRAINT "gateway_callbacks_intent_fees_intent_fk" FOREIGN KEY ("intent") REFERENCES "public"."fees"("intent") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbox" ADD CONSTRAINT "outbox_intent_fees_intent_fk" FOREIGN KEY ("intent") REFERENCES "public"."fees"("intent") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "one_fee_per_application" ON "fees" USING btree ("exam","application");--> statement-breakpoint
CREATE UNIQUE INDEX "one_event_per_transition" ON "outbox" USING btree ("kind","intent");