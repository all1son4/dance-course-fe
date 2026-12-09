-- migration-phase: expand
-- М14: an issued invoice can no longer disappear with its purchase. The site never
-- deletes purchases; a manual delete of an invoiced one now fails instead of
-- leaving a hole in the month's numbering.
ALTER TABLE "invoices" DROP CONSTRAINT "invoices_purchase_id_purchases_id_fk";
--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_purchase_id_purchases_id_fk" FOREIGN KEY ("purchase_id") REFERENCES "public"."purchases"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
-- The last NOT VALID check (0009, restored as NOT VALID in 0032). Its only
-- violators are tokens marked used before claims recorded an owner (one in prod on
-- 2026-12-09, its link already erased): they are spent, so they become expired, and
-- the check is validated for every row.
UPDATE "telegram_access_tokens"
SET "status" = 'expired', "updated_at" = now()
WHERE "status" = 'used'
  AND NULLIF(BTRIM("telegram_user_id"), '') IS NULL;
--> statement-breakpoint
ALTER TABLE "telegram_access_tokens" VALIDATE CONSTRAINT "telegram_access_tokens_used_claim_check";
