-- migration-phase: expand
-- The admin's records of reaching a person (channel, day, short text) for the client
-- card's history. Rows go with the person (ON DELETE CASCADE), so erasure and the
-- nightly cleanup take them too. Nothing reads the table yet, so this goes first.
CREATE TABLE "customer_history_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"customer_id" uuid NOT NULL,
	"channel" text NOT NULL,
	"happened_on" date NOT NULL,
	"text" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "customer_history_entries_check" CHECK ("customer_history_entries"."channel" IN ('email', 'in_person', 'instagram', 'other', 'telegram') AND BTRIM("customer_history_entries"."text") <> '' AND LENGTH("customer_history_entries"."text") <= 500)
);
--> statement-breakpoint
ALTER TABLE "customer_history_entries" ADD CONSTRAINT "customer_history_entries_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "customer_history_entries_customer_idx" ON "customer_history_entries" USING btree ("customer_id","happened_on","created_at");