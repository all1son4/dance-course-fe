-- migration-phase: expand
-- The client base in the admin (owner decisions 2026-12-12). New columns on customers
-- (Telegram account, Anna's note, added by hand, a reversible merge, «оставить ещё на
-- год» with its reason) and four small tables: Anna's marks and their ticks, what stays
-- of a deleted sign-up answer, and pairs marked «это разные люди». Rows of a person
-- go with the person (ON DELETE CASCADE). The email index becomes unique: one record
-- per address (prod on 2026-12-12: 61 customers, every address once). Nothing reads
-- the new columns yet, and the site selects whole customers rows, so this goes first.
CREATE TABLE "customer_distinct_pairs" (
	"customer_id" uuid NOT NULL,
	"other_customer_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "customer_distinct_pairs_pk" PRIMARY KEY("customer_id","other_customer_id"),
	CONSTRAINT "customer_distinct_pairs_order_check" CHECK ("customer_distinct_pairs"."customer_id" < "customer_distinct_pairs"."other_customer_id")
);
--> statement-breakpoint
CREATE TABLE "customer_form_traces" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"customer_id" uuid NOT NULL,
	"form_id" uuid,
	"form_title" text NOT NULL,
	"round_label" text NOT NULL,
	"submitted_at" timestamp with time zone NOT NULL,
	"paid" boolean NOT NULL,
	"removed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "customer_mark_links" (
	"customer_id" uuid NOT NULL,
	"mark_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "customer_mark_links_pk" PRIMARY KEY("customer_id","mark_id")
);
--> statement-breakpoint
CREATE TABLE "customer_marks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"label" text NOT NULL,
	"position" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "customer_marks_label_check" CHECK (BTRIM("customer_marks"."label") <> '' AND LENGTH("customer_marks"."label") <= 40 AND "customer_marks"."position" >= 0)
);
--> statement-breakpoint
DROP INDEX "customers_normalized_email_idx";--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "telegram_user_id" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "note" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "added_by_hand" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "merged_into_id" uuid;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "merged_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "kept_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "kept_reason" text;--> statement-breakpoint
ALTER TABLE "customer_distinct_pairs" ADD CONSTRAINT "customer_distinct_pairs_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_distinct_pairs" ADD CONSTRAINT "customer_distinct_pairs_other_customer_id_customers_id_fk" FOREIGN KEY ("other_customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_form_traces" ADD CONSTRAINT "customer_form_traces_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_form_traces" ADD CONSTRAINT "customer_form_traces_form_id_signup_forms_id_fk" FOREIGN KEY ("form_id") REFERENCES "public"."signup_forms"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_mark_links" ADD CONSTRAINT "customer_mark_links_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_mark_links" ADD CONSTRAINT "customer_mark_links_mark_id_customer_marks_id_fk" FOREIGN KEY ("mark_id") REFERENCES "public"."customer_marks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "customer_distinct_pairs_other_idx" ON "customer_distinct_pairs" USING btree ("other_customer_id");--> statement-breakpoint
CREATE INDEX "customer_form_traces_customer_idx" ON "customer_form_traces" USING btree ("customer_id");--> statement-breakpoint
CREATE INDEX "customer_mark_links_mark_idx" ON "customer_mark_links" USING btree ("mark_id");--> statement-breakpoint
CREATE UNIQUE INDEX "customer_marks_label_idx" ON "customer_marks" USING btree (lower("label"));--> statement-breakpoint
CREATE UNIQUE INDEX "customer_marks_position_idx" ON "customer_marks" USING btree ("position");--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "customers_merged_into_fk" FOREIGN KEY ("merged_into_id") REFERENCES "public"."customers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "customers_telegram_user_id_idx" ON "customers" USING btree ("telegram_user_id");--> statement-breakpoint
CREATE INDEX "customers_merged_into_idx" ON "customers" USING btree ("merged_into_id");--> statement-breakpoint
CREATE UNIQUE INDEX "customers_normalized_email_idx" ON "customers" USING btree ("normalized_email");--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "customers_merge_check" CHECK (("customers"."merged_into_id" IS NULL) = ("customers"."merged_at" IS NULL)
        AND ("customers"."merged_into_id" IS NULL OR "customers"."merged_into_id" <> "customers"."id"));--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "customers_kept_check" CHECK (("customers"."kept_until" IS NULL) = ("customers"."kept_reason" IS NULL)
        AND ("customers"."kept_reason" IS NULL OR (BTRIM("customers"."kept_reason") <> '' AND LENGTH("customers"."kept_reason") <= 200)));--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "customers_note_check" CHECK ("customers"."note" IS NULL OR LENGTH("customers"."note") <= 4000);