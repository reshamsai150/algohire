CREATE TABLE "gateway_ledger" (
	"intent" uuid PRIMARY KEY NOT NULL,
	"charge" uuid NOT NULL,
	"amount" integer NOT NULL,
	"currency" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gateway_ledger_charge_unique" UNIQUE("charge"),
	CONSTRAINT "ledger_amount_positive" CHECK ("gateway_ledger"."amount">0),
	CONSTRAINT "ledger_currency_inr" CHECK ("gateway_ledger"."currency"='INR')
);
