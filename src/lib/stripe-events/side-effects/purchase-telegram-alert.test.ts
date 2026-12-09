import assert from "node:assert/strict";
import test from "node:test";

import { isTelegramRefusal, shouldAlertWaitForEmail } from "./purchase-telegram-alert";

const PAID_AT_UNIX = 1_800_000_000;
const paidAtMs = PAID_AT_UNIX * 1000;

test("the alert waits for an unfinished email only while the payment is fresh", () => {
  const wait = (emailUnfinished: boolean, secondsAfterPayment: number) =>
    shouldAlertWaitForEmail({
      emailUnfinished,
      now: paidAtMs + secondsAfterPayment * 1000,
      paidAtUnix: PAID_AT_UNIX,
    });

  assert.equal(wait(true, 10), true);
  assert.equal(wait(true, 40), false);
  assert.equal(wait(false, 10), false);
});

test("only Telegram's own refusal is safe to send again", () => {
  assert.equal(
    isTelegramRefusal(
      new Error("telegram_api_failed:sendMessage:Too Many Requests: retry after 5"),
    ),
    true,
  );
  assert.equal(
    isTelegramRefusal(new Error("telegram_api_failed:sendMessage:unknown_error")),
    false,
  );
  assert.equal(isTelegramRefusal(new TypeError("fetch failed")), false);
  assert.equal(
    isTelegramRefusal(Object.assign(new Error("aborted"), { name: "AbortError" })),
    false,
  );
});
