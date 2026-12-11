-- migration-phase: expand
-- How an admin invitation is paid for: a gift, money still awaited, or paid past the
-- site (owner, 2026-11-29). A new nullable column: every row, old invitations
-- included, starts as «не указано». Nothing reads it yet: the site selects whole
-- `purchases` rows, so the column must be in a database before the code that names it.
ALTER TABLE "purchases" ADD COLUMN "invitation_payment" text;
--> statement-breakpoint
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_invitation_payment_check" CHECK ("purchases"."invitation_payment" IS NULL
        OR ("purchases"."invitation_payment" IN ('gift', 'awaiting', 'paid_offsite')
          AND "purchases"."source" = 'admin_offer_link'));
