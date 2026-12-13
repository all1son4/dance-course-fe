-- migration-phase: expand
-- A personal pay link for an invitation marked «Оплатит позже» (owner, 2026-12-13).
-- The payment is an ordinary Stripe purchase, so the sales, the monthly report, the
-- invoice and the terminal read it as they read any sale; it names the invitation it
-- pays for and never carries a cohort, so the invitation stays the one participation.
-- The invitation keeps the PaymentIntent of its open checkout, one at a time, so a
-- second tab reuses it and Stripe lets it succeed once; and its «Оплата» may now say
-- «Оплачено на сайте». New nullable columns and a wider check: nothing reads them
-- yet, and the site selects whole `purchases` rows, so they must be in a database
-- before the code that names them.
ALTER TABLE "purchases" ADD COLUMN "settles_invitation_id" uuid;
--> statement-breakpoint
ALTER TABLE "purchases" ADD COLUMN "invitation_payment_intent_id" text;
--> statement-breakpoint
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_settles_invitation_fk" FOREIGN KEY ("settles_invitation_id") REFERENCES "public"."purchases"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_settles_invitation_check" CHECK ("purchases"."settles_invitation_id" IS NULL
        OR ("purchases"."source" = 'stripe'
          AND "purchases"."online_group_cohort_id" IS NULL
          AND "purchases"."settles_invitation_id" <> "purchases"."id"));
--> statement-breakpoint
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_invitation_payment_intent_check" CHECK ("purchases"."invitation_payment_intent_id" IS NULL
        OR ("purchases"."source" = 'admin_offer_link'
          AND BTRIM("purchases"."invitation_payment_intent_id") <> ''));
--> statement-breakpoint
CREATE INDEX "purchases_settles_invitation_idx" ON "purchases" USING btree ("settles_invitation_id") WHERE "purchases"."settles_invitation_id" IS NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX "purchases_invitation_payment_intent_idx" ON "purchases" USING btree ("invitation_payment_intent_id") WHERE "purchases"."invitation_payment_intent_id" IS NOT NULL;
--> statement-breakpoint
ALTER TABLE "purchases" DROP CONSTRAINT "purchases_invitation_payment_check";
--> statement-breakpoint
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_invitation_payment_check" CHECK ("purchases"."invitation_payment" IS NULL
        OR ("purchases"."invitation_payment" IN ('gift', 'awaiting', 'paid_offsite', 'paid_site')
          AND "purchases"."source" = 'admin_offer_link'));
