import assert from "node:assert/strict";
import test from "node:test";

import { SELLABLE_PRODUCTS_LIST } from "@/constants/sellable-products";
import {
  createEmptyPaymentRecord,
  type PaymentRecordSnapshot,
} from "@/lib/payment-record";
import {
  buildPurchaseAlertReplyMarkup,
  buildPurchaseAlertText,
} from "@/lib/stripe-events/purchase-alert";
import type { OnlineGroupAccessState } from "@/lib/telegram/online-group-access-records";

// Every access workflow the webhook can persist: the catalogue's own (read from it,
// so a new offer cannot slip past) plus the fallbacks the payment sync assigns by
// offer code. Adding one to the app without teaching the alert about it must fail here.
const RUNTIME_ACCESS_WORKFLOWS = [
  ...new Set([
    "manual-admin",
    "telegram-bot",
    "telegram-channel",
    "telegram-chat",
    "telegram-renewal",
    "with-mentor",
    ...SELLABLE_PRODUCTS_LIST.flatMap((product) =>
      product.offers.flatMap((offer) => offer.accessWorkflow ?? []),
    ),
  ]),
];

const PAYMENT_INTENT_ID = "pi_preview00000000000000";

const renderAlert = ({
  campaign,
  onlineGroupAccessStates,
  paidHubPeriodDays,
  ...overrides
}: Partial<PaymentRecordSnapshot> & {
  campaign?: string | null;
  onlineGroupAccessStates?: OnlineGroupAccessState[] | null;
  paidHubPeriodDays?: number | null;
}) =>
  buildPurchaseAlertText({
    campaign,
    paidHubPeriodDays,
    eventCreatedAtIso: "2026-09-07T17:49:05.000Z",
    eventId: "evt_preview0000000000000",
    eventType: "payment_intent.succeeded",
    onlineGroupAccessStates,
    paymentRecord: {
      ...createEmptyPaymentRecord(),
      access_workflow: "telegram-channel",
      amount: "6500",
      checkout_currency: "pln",
      checkout_locale: "pl",
      customer_email: "buyer@example.com",
      customer_full_name: "Anna Test",
      delivery_channel: "telegram",
      email_delivery_status: "sent",
      invoice_issued_at: "2026-09-07T17:49:18.000Z",
      invoice_number: "FV/2026/09/000",
      outcome: "succeeded",
      payment_intent_id: PAYMENT_INTENT_ID,
      product_title: "Тестовый продукт",
      telegram_access_status: "token_issued",
      ...overrides,
    },
    processedAtIso: "2026-09-07T17:49:20.039Z",
  });

/** Everything above the technical block, where identifiers belong. */
const getReadablePart = (alertText: string) =>
  alertText.slice(0, alertText.indexOf("🧾"));

/** The message as a reader sees it: no tags. */
const asPlainText = (alertText: string) => alertText.replaceAll(/<[^>]+>/gu, "");

test("never prints an access workflow identifier in the readable part", () => {
  for (const accessWorkflow of RUNTIME_ACCESS_WORKFLOWS) {
    assert.equal(
      getReadablePart(renderAlert({ access_workflow: accessWorkflow })).includes(
        accessWorkflow,
      ),
      false,
      `alert prints the raw workflow "${accessWorkflow}"`,
    );
  }
});

test("never prints a catalogue identifier in the readable part", () => {
  for (const product of SELLABLE_PRODUCTS_LIST) {
    for (const offer of product.offers) {
      const readablePart = getReadablePart(
        renderAlert({
          access_workflow: offer.accessWorkflow ?? "telegram-channel",
          offer_id: offer.id,
          offer_label: offer.label,
          product_id: product.id,
          product_title: product.title,
        }),
      );

      assert.equal(
        readablePart.includes(offer.id) || readablePart.includes(product.id),
        false,
        `alert prints a raw identifier for ${product.id} / ${offer.id}`,
      );
    }
  }
});

test("[BEH-TG-03] states the access term each offer actually grants", () => {
  const accessLine = (overrides: Partial<PaymentRecordSnapshot>) =>
    asPlainText(renderAlert(overrides)).match(/^🔑 (.+)$/mu)?.[1];

  assert.equal(
    accessLine({ access_workflow: "telegram-chat", offer_id: "off_4BcM9pR6tH1x" }),
    "Telegram-чат, 120 дней после входа",
  );
  assert.equal(
    accessLine({
      access_workflow: "telegram-channel-lifetime",
      offer_id: "off_choreo_birthday_drop_standard",
    }),
    "Telegram-канал навсегда",
  );
  assert.equal(
    accessLine({
      access_workflow: "telegram-online-group",
      offer_id: "off_R6vN2cH9sW4y",
    }),
    "Онлайн-группа",
  );
  // The Hub period starts at the payment or after the current one, not on joining.
  assert.equal(
    accessLine({
      access_workflow: "telegram-hub-renewal",
      offer_id: "off_inspiration_hub_renewal",
    }),
    "Продление Inspiration Hub, 56 дней",
  );
});

// The first standalone Hub sale (2026-11-26): full price inside Black Friday, the
// payment marked `campaign=black-friday-2026`, `hub_period_days=112`.
const blackFridayHub = {
  access_workflow: "telegram-inspiration-hub",
  amount: "20000",
  offer_id: "off_inspiration_hub_access",
  offer_label: "Полная цена",
  onlineGroupAccessStates: [
    { accessKey: "inspiration-hub" as const, status: "token_issued" as const },
  ],
  product_id: "prd_inspiration_hub",
  product_title: "Inspiration Hub",
};
const campaignLines = (alertText: string) =>
  asPlainText(alertText).match(/^🏷 .+$/gmu) ?? [];

test("a Black Friday Hub states its real length and the campaign", () => {
  const alertText = renderAlert({
    ...blackFridayHub,
    campaign: "black-friday-2026",
    paidHubPeriodDays: 112,
  });

  assert.match(asPlainText(alertText), /^🔑 Inspiration Hub, 112 дней$/mu);
  assert.deepEqual(campaignLines(alertText), [
    "🏷 Чёрная пятница: 112 дней вместо 56 за полную цену",
  ]);
});

test("a Black Friday tutorial states the campaign price", () => {
  const alertText = renderAlert({
    amount: "4500",
    campaign: "black-friday-2026",
    lesson_language: "ru",
    offer_id: "off_3HbC8xP2mV6q",
  });

  assert.deepEqual(campaignLines(alertText), [
    "🏷 Чёрная пятница: цена акции 45\u00a0PLN",
  ]);
});

test("the campaign line follows the payment's mark, not the date the alert is sent", () => {
  // A sale outside the window carries no mark: the regular 56 days, no campaign line,
  // whenever the alert goes out.
  const regular = renderAlert(blackFridayHub);
  assert.match(asPlainText(regular), /^🔑 Inspiration Hub, 56 дней$/mu);
  assert.deepEqual(campaignLines(regular), []);
  // An unknown campaign is not reported as Black Friday.
  assert.deepEqual(
    campaignLines(renderAlert({ ...blackFridayHub, campaign: "other" })),
    [],
  );
});

test("shows the materials language only when the buyer chose one", () => {
  assert.match(
    asPlainText(renderAlert({ access_workflow: "telegram-chat" })),
    /^🌐 Сайт на польском$/mu,
  );
  assert.match(
    asPlainText(
      renderAlert({ access_workflow: "telegram-channel", lesson_language: "ru" }),
    ),
    /^🌐 Сайт на польском · материалы на русском$/mu,
  );
});

test("[BEH-OG-01] reports every step as done only when nothing is left open", () => {
  const cleanAlert = renderAlert({});

  assert.match(cleanAlert, /^<b>✅ /u);
  assert.match(cleanAlert, /^<i>Всё выполнено<\/i>$/mu);
  assert.match(cleanAlert, /✅ Инвойс: FV\/2026\/09\/000 отправлен/u);
  assert.match(cleanAlert, /✅ Telegram-канал: ссылка подготовлена/u);
  assert.equal(cleanAlert.includes("Учёт продажи"), false);

  const failedAlert = renderAlert({ email_delivery_status: "failed" });

  assert.match(failedAlert, /^<b>❌ /u);
  assert.match(failedAlert, /^<i>Ошибка · Письмо: не отправлено/mu);
  assert.match(failedAlert, /❌ Письмо: не отправлено/u);
});

test("treats a leased in-flight status the same as the bare one", () => {
  for (const status of [
    "pending",
    "pending:lease-token",
    "sending",
    "sending:lease-token",
  ]) {
    assert.match(
      renderAlert({ email_delivery_status: status }),
      /⏳ Письмо: отправка ещё идёт/u,
      `status "${status}" should read as in flight`,
    );
  }
});

test("[BEH-OG-02] lists both accesses of an Online Group Plus purchase", () => {
  const alertText = renderAlert({
    access_workflow: "telegram-online-group",
    offer_id: "off_online_group_anna_strok_library_access",
    onlineGroupAccessStates: [
      { accessKey: "main-group", status: "token_issued" },
      { accessKey: "inspiration-hub", status: "token_issued" },
    ] as OnlineGroupAccessState[],
    product_title: "Online Group by Anna Strok",
  });

  assert.match(alertText, /✅ Онлайн-группа: ссылка подготовлена/u);
  assert.match(alertText, /✅ Inspiration Hub: ссылка подготовлена/u);
});

test("links the buttons at the payment in the matching Stripe mode", () => {
  assert.equal(
    buildPurchaseAlertReplyMarkup({
      isLiveMode: true,
      paymentIntentId: PAYMENT_INTENT_ID,
    })?.inline_keyboard[0]?.[0]?.url,
    `https://dashboard.stripe.com/payments/${PAYMENT_INTENT_ID}`,
  );
  assert.match(
    buildPurchaseAlertReplyMarkup({
      isLiveMode: false,
      paymentIntentId: PAYMENT_INTENT_ID,
    })?.inline_keyboard[0]?.[0]?.url ?? "",
    /\/test\/payments\//u,
  );
  assert.equal(
    buildPurchaseAlertReplyMarkup({ isLiveMode: true, paymentIntentId: "  " }),
    undefined,
  );
});

test("the handle line links the buyer's Instagram, and Telegram only when no Instagram is known", () => {
  const instagramLine = (alertText: string) =>
    alertText.split("\n").find((line) => line.startsWith("📷 ")) ?? null;
  const telegramLine = (alertText: string) =>
    alertText.split("\n").find((line) => line.startsWith("💬 ")) ?? null;

  const regular = renderAlert({ customer_instagram: "anna.test" });
  assert.equal(
    instagramLine(regular),
    '📷 <a href="https://www.instagram.com/anna.test/">@anna.test</a>',
  );
  assert.equal(telegramLine(regular), null);

  // A renewal asks for Telegram; an Instagram known from an earlier purchase still wins.
  const renewal = buildPurchaseAlertText({
    eventCreatedAtIso: "2026-09-07T17:49:05.000Z",
    eventId: "evt_renewal",
    eventType: "payment_intent.succeeded",
    knownInstagram: "anna.test",
    paymentRecord: {
      ...createEmptyPaymentRecord(),
      customer_nickname: "@anna_test",
      outcome: "succeeded",
    },
    processedAtIso: "2026-09-07T17:49:20.039Z",
  });
  assert.equal(
    instagramLine(renewal),
    '📷 <a href="https://www.instagram.com/anna.test/">@anna.test</a>',
  );
  assert.equal(telegramLine(renewal), null);

  const telegramOnly = renderAlert({ customer_nickname: "@anna_test" });
  assert.equal(
    telegramLine(telegramOnly),
    '💬 <a href="https://t.me/anna_test">@anna_test</a>',
  );
  assert.equal(instagramLine(telegramOnly), null);
});

// Sold by a Stripe link, past the site (owner, 2026-12-11): it reads like every other
// purchase, and agreeing the time is the next step, not a problem.
const privateLesson = {
  access_workflow: "private-lesson",
  amount: "3500",
  checkout_currency: "eur",
  checkout_locale: "en",
  delivery_channel: "manual",
  offer_id: "off_private_lesson_standard",
  product_id: "prd_private_lesson",
  telegram_access_status: "not_required",
};

test("a private lesson reads like any purchase, with the time left to agree", () => {
  assert.equal(
    getReadablePart(asPlainText(renderAlert(privateLesson))).trim(),
    [
      "✅ 35\u00a0€ · Индивидуальное занятие",
      "Всё выполнено · осталось выбрать время",
      "",
      "🗓 60 минут, время согласуется вручную",
      "",
      "👤 Anna Test",
      "✉️ buyer@example.com",
      "",
      "✅ Платёж: подтверждён Stripe",
      "✅ Инвойс: FV/2026/09/000 отправлен",
      "✅ Письмо: отправлено",
    ].join("\n"),
  );
  // A handle known from an earlier purchase or asked by the Stripe link is shown.
  assert.match(
    asPlainText(renderAlert({ ...privateLesson, customer_instagram: "anna.test" })),
    /buyer@example\.com\n📷 @anna\.test\n/u,
  );
});

test("a private lesson whose email failed still says so first", () => {
  const [headline, summary] = asPlainText(
    renderAlert({ ...privateLesson, email_delivery_status: "failed" }),
  ).split("\n");

  assert.equal(headline, "❌ 35\u00a0€ · Индивидуальное занятие");
  assert.match(summary ?? "", /^Ошибка · Письмо: не отправлено/u);
  assert.doesNotMatch(summary ?? "", /выбрать время/u);
});

test("a payment for an invitation says so, with its access already given and no closed-sales alarm", () => {
  const alert = buildPurchaseAlertText({
    eventCreatedAtIso: "2026-12-12T20:47:05.000Z",
    eventId: "evt_invitation000000000",
    eventType: "payment_intent.succeeded",
    hasClosedSales: false,
    invitationPayment: { cohortTitle: "3.0" },
    onlineGroupAccessStates: null,
    paymentRecord: {
      ...createEmptyPaymentRecord(),
      access_workflow: "telegram-online-group",
      amount: "22000",
      checkout_currency: "pln",
      checkout_locale: "ru",
      customer_email: "buyer@example.com",
      customer_full_name: "Anna Test",
      email_delivery_status: "sent",
      invoice_issued_at: "2026-12-12T20:47:18.000Z",
      invoice_number: "FV/2026/12/007",
      offer_id: "off_R6vN2cH9sW4y",
      outcome: "succeeded",
      payment_intent_id: PAYMENT_INTENT_ID,
      product_id: "prd_L9aK3mT7qP2x",
    },
    processedAtIso: "2026-12-12T20:47:20.039Z",
  });
  const readable = asPlainText(getReadablePart(alert));

  assert.match(readable, /Оплата приглашения в поток 3\.0, доступ уже был/u);
  assert.match(readable, /Доступ.*был по приглашению/u);
  assert.doesNotMatch(readable, /продажи были закрыты|после закрытия продаж/u);
  assert.doesNotMatch(readable, /запись доступа не создана/u);
});
