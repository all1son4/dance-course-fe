-- migration-phase: expand
-- The site's own sign-up forms: forms, rounds, questions, answers and marks. New tables only;
-- nothing existing changes. Composite (id, form_id) keys keep every answer, value and mark inside one form.
CREATE TABLE "signup_answer_marks" (
	"answer_id" uuid NOT NULL,
	"mark_id" uuid NOT NULL,
	"form_id" uuid NOT NULL,
	"marked_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "signup_answer_marks_pk" PRIMARY KEY("answer_id","mark_id")
);
--> statement-breakpoint
CREATE TABLE "signup_answer_values" (
	"answer_id" uuid NOT NULL,
	"question_id" uuid NOT NULL,
	"form_id" uuid NOT NULL,
	"text_value" text,
	"option_codes" text[],
	CONSTRAINT "signup_answer_values_pk" PRIMARY KEY("answer_id","question_id"),
	CONSTRAINT "signup_answer_values_value_check" CHECK (NUM_NONNULLS("signup_answer_values"."text_value", "signup_answer_values"."option_codes") = 1
        AND ("signup_answer_values"."text_value" IS NULL OR LENGTH("signup_answer_values"."text_value") <= 2000)
        AND ("signup_answer_values"."option_codes" IS NULL OR CARDINALITY("signup_answer_values"."option_codes") >= 1))
);
--> statement-breakpoint
CREATE TABLE "signup_answers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"form_id" uuid NOT NULL,
	"round_id" uuid NOT NULL,
	"source" text NOT NULL,
	"submission_key" uuid,
	"full_name" text NOT NULL,
	"email" text,
	"normalized_email" text,
	"instagram_username" text,
	"telegram_username" text,
	"country" text,
	"offer_id" uuid,
	"locale" text,
	"privacy_policy_version" text,
	"customer_id" uuid,
	"note" text DEFAULT '' NOT NULL,
	"paid_marked_at" timestamp with time zone,
	"submitted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "signup_answers_source_check" CHECK ("signup_answers"."source" IN ('site', 'admin')),
	CONSTRAINT "signup_answers_site_fields_check" CHECK ("signup_answers"."source" <> 'site' OR (
        "signup_answers"."submission_key" IS NOT NULL
        AND "signup_answers"."normalized_email" IS NOT NULL
        AND "signup_answers"."instagram_username" IS NOT NULL
        AND "signup_answers"."locale" IS NOT NULL
        AND "signup_answers"."privacy_policy_version" IS NOT NULL
      )),
	CONSTRAINT "signup_answers_contacts_check" CHECK (BTRIM("signup_answers"."full_name") <> '' AND LENGTH("signup_answers"."full_name") <= 120
        AND ("signup_answers"."email" IS NULL) = ("signup_answers"."normalized_email" IS NULL)
        AND ("signup_answers"."normalized_email" IS NULL OR "signup_answers"."normalized_email" = LOWER(BTRIM("signup_answers"."normalized_email")))
        AND ("signup_answers"."instagram_username" IS NULL OR "signup_answers"."instagram_username" ~ '^[a-z0-9._]{1,30}$')
        AND ("signup_answers"."telegram_username" IS NULL OR BTRIM("signup_answers"."telegram_username") <> '')
        AND ("signup_answers"."country" IS NULL OR "signup_answers"."country" ~ '^[A-Z]{2}$')
        AND ("signup_answers"."locale" IS NULL OR "signup_answers"."locale" IN ('ru', 'en', 'pl'))
        AND LENGTH("signup_answers"."note") <= 2000)
);
--> statement-breakpoint
CREATE TABLE "signup_form_marks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"form_id" uuid NOT NULL,
	"label" text NOT NULL,
	"position" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "signup_form_marks_label_check" CHECK (BTRIM("signup_form_marks"."label") <> '' AND LENGTH("signup_form_marks"."label") <= 40 AND "signup_form_marks"."position" >= 0)
);
--> statement-breakpoint
CREATE TABLE "signup_form_questions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"form_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"kind" text NOT NULL,
	"is_required" boolean DEFAULT false NOT NULL,
	"label_en" text NOT NULL,
	"label_ru" text,
	"label_pl" text,
	"options" jsonb,
	"retired_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "signup_form_questions_kind_check" CHECK ("signup_form_questions"."kind" IN ('short_text', 'long_text', 'single_choice', 'multi_choice')),
	CONSTRAINT "signup_form_questions_options_check" CHECK (CASE
        WHEN "signup_form_questions"."kind" IN ('single_choice', 'multi_choice')
          THEN "signup_form_questions"."options" IS NOT NULL
            AND JSONB_TYPEOF("signup_form_questions"."options") = 'array'
            AND JSONB_ARRAY_LENGTH("signup_form_questions"."options") BETWEEN 1 AND 30
        ELSE "signup_form_questions"."options" IS NULL
      END),
	CONSTRAINT "signup_form_questions_texts_check" CHECK ("signup_form_questions"."position" >= 0
        AND BTRIM("signup_form_questions"."label_en") <> ''
        AND ("signup_form_questions"."label_ru" IS NULL OR BTRIM("signup_form_questions"."label_ru") <> '')
        AND ("signup_form_questions"."label_pl" IS NULL OR BTRIM("signup_form_questions"."label_pl") <> ''))
);
--> statement-breakpoint
CREATE TABLE "signup_form_rounds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"form_id" uuid NOT NULL,
	"label" text NOT NULL,
	"is_open" boolean DEFAULT false NOT NULL,
	"opened_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"closes_at" timestamp with time zone,
	"seat_limit" integer,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "signup_form_rounds_label_check" CHECK (BTRIM("signup_form_rounds"."label") <> '' AND LENGTH("signup_form_rounds"."label") <= 40),
	CONSTRAINT "signup_form_rounds_seat_limit_check" CHECK ("signup_form_rounds"."seat_limit" IS NULL OR "signup_form_rounds"."seat_limit" > 0),
	CONSTRAINT "signup_form_rounds_state_check" CHECK ((NOT "signup_form_rounds"."is_open" OR ("signup_form_rounds"."opened_at" IS NOT NULL AND "signup_form_rounds"."archived_at" IS NULL)))
);
--> statement-breakpoint
CREATE TABLE "signup_forms" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"title_en" text NOT NULL,
	"title_ru" text,
	"title_pl" text,
	"description_en" text DEFAULT '' NOT NULL,
	"description_ru" text,
	"description_pl" text,
	"asks_telegram" boolean DEFAULT false NOT NULL,
	"asks_country" boolean DEFAULT false NOT NULL,
	"product_id" uuid,
	"place" text,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "signup_forms_slug_check" CHECK ("signup_forms"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND LENGTH("signup_forms"."slug") <= 60),
	CONSTRAINT "signup_forms_texts_check" CHECK (BTRIM("signup_forms"."title_en") <> ''
        AND ("signup_forms"."title_ru" IS NULL OR BTRIM("signup_forms"."title_ru") <> '')
        AND ("signup_forms"."title_pl" IS NULL OR BTRIM("signup_forms"."title_pl") <> '')
        AND ("signup_forms"."description_ru" IS NULL OR BTRIM("signup_forms"."description_ru") <> '')
        AND ("signup_forms"."description_pl" IS NULL OR BTRIM("signup_forms"."description_pl") <> '')
        AND ("signup_forms"."published_at" IS NULL OR BTRIM("signup_forms"."description_en") <> '')),
	CONSTRAINT "signup_forms_place_check" CHECK ("signup_forms"."place" IS NULL OR "signup_forms"."place" IN ('offline-beginners', 'impro-room')),
	CONSTRAINT "signup_forms_single_binding_check" CHECK ("signup_forms"."product_id" IS NULL OR "signup_forms"."place" IS NULL)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "signup_answers_id_form_idx" ON "signup_answers" USING btree ("id","form_id");--> statement-breakpoint
CREATE UNIQUE INDEX "signup_form_marks_id_form_idx" ON "signup_form_marks" USING btree ("id","form_id");--> statement-breakpoint
CREATE UNIQUE INDEX "signup_form_questions_id_form_idx" ON "signup_form_questions" USING btree ("id","form_id");--> statement-breakpoint
CREATE UNIQUE INDEX "signup_form_rounds_id_form_idx" ON "signup_form_rounds" USING btree ("id","form_id");--> statement-breakpoint
ALTER TABLE "signup_answer_marks" ADD CONSTRAINT "signup_answer_marks_answer_fk" FOREIGN KEY ("answer_id","form_id") REFERENCES "public"."signup_answers"("id","form_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signup_answer_marks" ADD CONSTRAINT "signup_answer_marks_mark_fk" FOREIGN KEY ("mark_id","form_id") REFERENCES "public"."signup_form_marks"("id","form_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signup_answer_values" ADD CONSTRAINT "signup_answer_values_answer_fk" FOREIGN KEY ("answer_id","form_id") REFERENCES "public"."signup_answers"("id","form_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signup_answer_values" ADD CONSTRAINT "signup_answer_values_question_fk" FOREIGN KEY ("question_id","form_id") REFERENCES "public"."signup_form_questions"("id","form_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signup_answers" ADD CONSTRAINT "signup_answers_offer_id_product_offers_id_fk" FOREIGN KEY ("offer_id") REFERENCES "public"."product_offers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signup_answers" ADD CONSTRAINT "signup_answers_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signup_answers" ADD CONSTRAINT "signup_answers_round_form_fk" FOREIGN KEY ("round_id","form_id") REFERENCES "public"."signup_form_rounds"("id","form_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signup_form_marks" ADD CONSTRAINT "signup_form_marks_form_id_signup_forms_id_fk" FOREIGN KEY ("form_id") REFERENCES "public"."signup_forms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signup_form_questions" ADD CONSTRAINT "signup_form_questions_form_id_signup_forms_id_fk" FOREIGN KEY ("form_id") REFERENCES "public"."signup_forms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signup_form_rounds" ADD CONSTRAINT "signup_form_rounds_form_id_signup_forms_id_fk" FOREIGN KEY ("form_id") REFERENCES "public"."signup_forms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signup_forms" ADD CONSTRAINT "signup_forms_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "signup_answer_marks_mark_idx" ON "signup_answer_marks" USING btree ("mark_id");--> statement-breakpoint
CREATE INDEX "signup_answer_values_question_idx" ON "signup_answer_values" USING btree ("question_id");--> statement-breakpoint
CREATE UNIQUE INDEX "signup_answers_submission_key_idx" ON "signup_answers" USING btree ("submission_key");--> statement-breakpoint
CREATE UNIQUE INDEX "signup_answers_round_email_idx" ON "signup_answers" USING btree ("round_id","normalized_email") WHERE "signup_answers"."normalized_email" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "signup_answers_round_instagram_idx" ON "signup_answers" USING btree ("round_id","instagram_username") WHERE "signup_answers"."instagram_username" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "signup_answers_round_submitted_idx" ON "signup_answers" USING btree ("round_id","submitted_at");--> statement-breakpoint
CREATE INDEX "signup_answers_normalized_email_idx" ON "signup_answers" USING btree ("normalized_email");--> statement-breakpoint
CREATE INDEX "signup_answers_customer_idx" ON "signup_answers" USING btree ("customer_id");--> statement-breakpoint
CREATE UNIQUE INDEX "signup_form_marks_form_label_idx" ON "signup_form_marks" USING btree ("form_id","label");--> statement-breakpoint
CREATE INDEX "signup_form_questions_form_position_idx" ON "signup_form_questions" USING btree ("form_id","position");--> statement-breakpoint
CREATE UNIQUE INDEX "signup_form_rounds_form_label_idx" ON "signup_form_rounds" USING btree ("form_id","label");--> statement-breakpoint
CREATE UNIQUE INDEX "signup_form_rounds_current_idx" ON "signup_form_rounds" USING btree ("form_id") WHERE "signup_form_rounds"."archived_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "signup_forms_slug_idx" ON "signup_forms" USING btree ("slug");--> statement-breakpoint
CREATE UNIQUE INDEX "signup_forms_product_idx" ON "signup_forms" USING btree ("product_id") WHERE "signup_forms"."product_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "signup_forms_place_idx" ON "signup_forms" USING btree ("place") WHERE "signup_forms"."place" IS NOT NULL;
