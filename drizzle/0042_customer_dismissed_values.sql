-- migration-phase: expand
-- Values Anna turns down in a client card («отклонить», owner 2026-12-14): a form's,
-- a payment's or a chat join's Telegram, Instagram, name or country that she does not
-- want offered again for that person. Rows go with the person (ON DELETE CASCADE),
-- so erasure takes them too. Nothing reads the table yet, so this goes first.
CREATE TABLE "customer_dismissed_values" (
	"customer_id" uuid NOT NULL,
	"field" text NOT NULL,
	"value" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "customer_dismissed_values_pk" PRIMARY KEY("customer_id","field","value"),
	CONSTRAINT "customer_dismissed_values_field_check" CHECK ("customer_dismissed_values"."field" IN ('country', 'fullName', 'instagram', 'telegram') AND BTRIM("customer_dismissed_values"."value") <> '' AND LENGTH("customer_dismissed_values"."value") <= 200)
);
--> statement-breakpoint
ALTER TABLE "customer_dismissed_values" ADD CONSTRAINT "customer_dismissed_values_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;