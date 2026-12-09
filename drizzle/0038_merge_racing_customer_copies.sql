-- migration-phase: expand
-- Two Stripe events of one new buyer could each insert a customer: the lookup by
-- email ran before either insert committed. One such pair is in prod (2026-12-09):
-- both rows created in the same second, neither with a Stripe customer id, one
-- purchase between them. The copy is folded into the row that keeps the purchases:
-- its references move, empty fields of the kept row are filled from it, then it goes.
--
-- Only racing copies are merged: the same email, no Stripe customer id on any row,
-- created within a minute of each other. Two people who share an inbox stay apart.
CREATE TEMP TABLE "customer_copies" ON COMMIT DROP AS
WITH "groups" AS (
  SELECT "normalized_email"
  FROM "customers"
  WHERE "normalized_email" IS NOT NULL
  GROUP BY "normalized_email"
  HAVING count(*) > 1
    AND count("stripe_customer_id") = 0
    AND max("created_at") - min("created_at") <= interval '1 minute'
),
"ranked" AS (
  SELECT
    c."id",
    first_value(c."id") OVER (
      PARTITION BY c."normalized_email"
      ORDER BY
        (SELECT count(*) FROM "purchases" p WHERE p."customer_id" = c."id") DESC,
        c."created_at",
        c."id"
    ) AS "keep_id"
  FROM "customers" c
  JOIN "groups" g USING ("normalized_email")
)
SELECT "id" AS "copy_id", "keep_id" FROM "ranked" WHERE "id" <> "keep_id";
--> statement-breakpoint
UPDATE "customers" k
SET
  "email" = COALESCE(NULLIF(BTRIM(k."email"), ''), c."email"),
  "full_name" = COALESCE(NULLIF(BTRIM(k."full_name"), ''), c."full_name"),
  "telegram_username" = COALESCE(NULLIF(BTRIM(k."telegram_username"), ''), c."telegram_username"),
  "instagram_username" = COALESCE(NULLIF(BTRIM(k."instagram_username"), ''), c."instagram_username"),
  "country" = COALESCE(NULLIF(BTRIM(k."country"), ''), c."country"),
  "address_line" = COALESCE(NULLIF(BTRIM(k."address_line"), ''), c."address_line"),
  "city" = COALESCE(NULLIF(BTRIM(k."city"), ''), c."city"),
  "postal_code" = COALESCE(NULLIF(BTRIM(k."postal_code"), ''), c."postal_code"),
  "updated_at" = now()
FROM "customer_copies" m
JOIN "customers" c ON c."id" = m."copy_id"
WHERE k."id" = m."keep_id";
--> statement-breakpoint
UPDATE "purchases" t SET "customer_id" = m."keep_id"
FROM "customer_copies" m WHERE t."customer_id" = m."copy_id";
--> statement-breakpoint
UPDATE "access_entitlements" t SET "customer_id" = m."keep_id"
FROM "customer_copies" m WHERE t."customer_id" = m."copy_id";
--> statement-breakpoint
UPDATE "signup_answers" t SET "customer_id" = m."keep_id"
FROM "customer_copies" m WHERE t."customer_id" = m."copy_id";
--> statement-breakpoint
DELETE FROM "customers" c USING "customer_copies" m WHERE c."id" = m."copy_id";
