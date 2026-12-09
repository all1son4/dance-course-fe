import assert from "node:assert/strict";
import test from "node:test";

import type { EmailCampaignLeadRecord } from "./email-campaign-record";

process.env.ACCESS_LINK_SECRET = "email-campaigns-test-secret-0123456789abcdef";

const lead = (locale: string): EmailCampaignLeadRecord => ({
  campaign_key: "first_touch_sales_start",
  created_at: "2026-12-09T08:00:00.000Z",
  email: "waitlist@example.test",
  email_send_attempts: "0",
  email_send_status: "pending",
  email_sent_at: "",
  full_name: "Тест",
  last_email_error: "",
  lead_id: "lead_0123456789abcdef01234567",
  locale,
  social_contact: "@waitlist",
});

test("the First Touch email carries the broadcast's unsubscribe link in its language", async () => {
  const { buildFirstTouchSalesStartEmail } = await import("./email-campaigns");

  for (const [locale, label] of [
    ["ru", "Отписаться от таких писем"],
    ["pl", "Wypisz się z takich wiadomości"],
    ["en", "Unsubscribe from these emails"],
  ] as const) {
    const email = buildFirstTouchSalesStartEmail(lead(locale));
    const url = new URL(email.unsubscribeUrl!);

    assert.equal(url.pathname, "/api/email/unsubscribe");
    assert.equal(url.searchParams.get("lang"), locale);
    assert.ok(url.searchParams.get("t")?.startsWith("lead_0123456789abcdef01234567."));
    assert.match(email.html, new RegExp(label, "u"));
    assert.ok(email.text.includes(`${label}: ${email.unsubscribeUrl}`));
  }
});
