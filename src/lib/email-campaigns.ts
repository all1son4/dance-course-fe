import { createHash } from "node:crypto";

import {
  DEFAULT_SITE_HOME_URL,
  SITE_HOME_URL,
  SUPPORT_TELEGRAM_URL,
} from "@/constants/links";
import {
  buildCheckoutHref,
  getDefaultProductOffer,
  SELLABLE_PRODUCTS,
} from "@/constants/sellable-products";
import {
  createEmailCampaignLeadInDatabase,
  type EmailCampaignLead,
  excludeEmailCampaignLeadInDatabase,
  getCampaignEmailDeliveryDeduplicationKey,
} from "@/db/business-operation-jobs";
import { listEmailCampaignLeadRecordsFromDatabase } from "@/db/email-campaign-lead-records";
import {
  enqueueCampaignEmailDelivery,
  processBusinessOperationOutboxJob,
} from "@/lib/business-operation-outbox";
import { escapeEmailHtml } from "@/lib/email/my-access";
import { buildUnsubscribeUrl } from "@/lib/email/unsubscribe-link";
import type { EmailCampaignLeadRecord } from "@/lib/email-campaign-record";
import { EMAIL_PATTERN } from "@/lib/email-suggestion";

export const FIRST_TOUCH_SALES_START_CAMPAIGN_KEY = "first_touch_sales_start";

export type CreateEmailCampaignLeadInput = {
  campaignKey: string;
  email: string;
  fullName: string;
  locale: string;
  socialContact: string;
};

export type CreateEmailCampaignLeadResult =
  | {
      duplicate: true;
      lead: EmailCampaignLeadRecord;
    }
  | {
      duplicate: false;
      lead: EmailCampaignLeadRecord;
    };

export type EmailCampaignStats = {
  excluded: number;
  failed: number;
  pending: number;
  sent: number;
  total: number;
};

export type EmailCampaignAudienceLead = {
  createdAt: string;
  email: string;
  fullName: string;
  leadId: string;
  locale: string;
  socialContact: string;
  status: "failed" | "pending";
};

export type EmailCampaignAdminSnapshot = {
  audience: EmailCampaignAudienceLead[];
  stats: EmailCampaignStats;
};

export type EmailCampaignExclusionScope = "campaign" | "global";

export type ExcludeEmailCampaignLeadResult =
  | {
      scope: EmailCampaignExclusionScope;
      snapshot: EmailCampaignAdminSnapshot;
      status: "excluded";
    }
  | {
      status: "delivery_in_progress";
    }
  | {
      status: "not_actionable";
    }
  | {
      status: "not_found";
    };

export type EmailCampaignDeliveryResult = EmailCampaignStats & {
  attempted: number;
};

const pendingEmailCampaignLeadCreates = new Map<
  string,
  Promise<CreateEmailCampaignLeadResult>
>();
let pendingFirstTouchSalesStartCampaignDelivery: Promise<EmailCampaignDeliveryResult> | null =
  null;

export const normalizeEmailCampaignEmail = (value: string) =>
  value.trim().toLowerCase().slice(0, 254);

export const isValidEmailCampaignEmail = (value: string) =>
  EMAIL_PATTERN.test(normalizeEmailCampaignEmail(value));

const getEmailCampaignLeadDedupeKey = ({
  campaignKey,
  email,
}: {
  campaignKey: string;
  email: string;
}) => `${campaignKey.trim()}:${normalizeEmailCampaignEmail(email)}`;

/** The deterministic row id of one address in one campaign. */
export const createLeadId = ({
  campaignKey,
  email,
}: {
  campaignKey: string;
  email: string;
}) =>
  `lead_${createHash("sha256")
    .update(getEmailCampaignLeadDedupeKey({ campaignKey, email }))
    .digest("hex")
    .slice(0, 24)}`;

const mapEmailCampaignLeadFromDatabase = (
  lead: EmailCampaignLead,
): EmailCampaignLeadRecord => ({
  campaign_key: lead.campaignKey,
  created_at: lead.createdAt.toISOString(),
  email: lead.email,
  email_send_attempts: String(lead.emailSendAttempts),
  email_send_status: lead.emailSendStatus,
  email_sent_at: lead.emailSentAt?.toISOString() ?? "",
  full_name: lead.fullName,
  last_email_error: lead.lastEmailError,
  lead_id: lead.leadId,
  locale: lead.locale,
  social_contact: lead.socialContact,
});

const getGloballyBlockedEmails = (rows: EmailCampaignLeadRecord[]) =>
  new Set(
    rows
      .filter((row) => row.email_send_status.trim() === "blocked")
      .map((row) => normalizeEmailCampaignEmail(row.email))
      .filter(Boolean),
  );

const buildEmailCampaignAdminSnapshot = ({
  campaignKey,
  rows,
}: {
  campaignKey: string;
  rows: EmailCampaignLeadRecord[];
}): EmailCampaignAdminSnapshot => {
  const normalizedCampaignKey = campaignKey.trim();
  const globallyBlockedEmails = getGloballyBlockedEmails(rows);
  const campaignRows = rows.filter(
    (row) => row.campaign_key.trim() === normalizedCampaignKey,
  );
  const stats = campaignRows.reduce<EmailCampaignStats>(
    (result, row) => {
      const status = row.email_send_status.trim();
      const isGloballyBlocked = globallyBlockedEmails.has(
        normalizeEmailCampaignEmail(row.email),
      );

      result.total += 1;

      if (status === "sent") {
        result.sent += 1;
      } else if (status === "excluded" || status === "blocked" || isGloballyBlocked) {
        result.excluded += 1;
      } else if (status === "failed") {
        result.failed += 1;
      } else {
        result.pending += 1;
      }

      return result;
    },
    {
      excluded: 0,
      failed: 0,
      pending: 0,
      sent: 0,
      total: 0,
    },
  );
  const audience = campaignRows
    .filter((row) => {
      const status = row.email_send_status.trim();

      return (
        (status === "pending" || status === "failed") &&
        !globallyBlockedEmails.has(normalizeEmailCampaignEmail(row.email))
      );
    })
    .map<EmailCampaignAudienceLead>((row) => ({
      createdAt: row.created_at,
      email: row.email,
      fullName: row.full_name,
      leadId: row.lead_id,
      locale: row.locale,
      socialContact: row.social_contact,
      status: row.email_send_status.trim() === "failed" ? "failed" : "pending",
    }))
    .sort((left, right) => left.createdAt.localeCompare(right.createdAt));

  return { audience, stats };
};

const normalizeSiteOrigin = (value: string) => {
  try {
    return new URL(value).origin;
  } catch {
    return DEFAULT_SITE_HOME_URL;
  }
};

// The locale segment sets the checkout language (the site keeps no prefix and turns
// /pl/payment into /payment with a PL cookie); without it an EN or PL lead could land
// on a checkout in another language.
const getFirstTouchCheckoutUrl = (locale: string) => {
  const normalizedLocale = locale.trim().toLowerCase().slice(0, 2);
  const localeSegment = ["en", "pl", "ru"].includes(normalizedLocale)
    ? `/${normalizedLocale}`
    : "";
  const product = SELLABLE_PRODUCTS["first-touch"];
  const offer = getDefaultProductOffer(product);
  const checkoutHref = buildCheckoutHref({
    offerId: offer.id,
    productId: product.id,
  });

  return `${normalizeSiteOrigin(SITE_HOME_URL)}${localeSegment}${checkoutHref}`;
};

const getFirstTouchEmailCopy = (locale: string) => {
  const normalizedLocale = locale.trim().toLowerCase();

  if (normalizedLocale.startsWith("en")) {
    return {
      button: "Go to payment",
      contactIntro:
        "If you have any questions, your plans change, or you are not sure which step to take next, message us and we will help.",
      contactTelegramButton: "Message support",
      description: [
        "First Touch is a beginner course for those who have never danced but want to learn body awareness, confidence and movement.",
        "Inside the course we work on basic technique, footwork, emotions, and by the end you will learn your first choreography.",
      ],
      intro:
        "First Touch is ready to start. You can now pay for your place and join the course.",
      steps: [
        "After payment, we will confirm your place in the group.",
        "Then you will receive an email with your personal invite link to the Telegram group for your First Touch cohort.",
        "Inside the group you will receive instructions, lessons, homework and feedback details.",
      ],
      stepsTitle: "What happens after payment",
      subject: "Pay for First Touch and join the course",
      unsubscribe: "Unsubscribe from these emails",
      title: "Pay for First Touch",
    };
  }

  if (normalizedLocale.startsWith("pl")) {
    return {
      button: "Przejdź do płatności",
      contactIntro:
        "Jeśli masz pytania, zmieniły Ci się plany albo nie wiesz, jaki jest kolejny krok, napisz do nas, a pomożemy.",
      contactTelegramButton: "Napisz do wsparcia",
      description: [
        "First Touch to kurs dla początkujących osób, które nigdy nie tańczyły, ale chcą nauczyć się czucia ciała, pewności siebie i ruchu.",
        "Na kursie pracujemy nad bazową techniką, stopami i emocjami, a na końcu poznasz swoją pierwszą choreografię.",
      ],
      intro:
        "First Touch jest gotowy do startu. Możesz już opłacić swoje miejsce i dołączyć do kursu.",
      steps: [
        "Po płatności potwierdzimy Twoje miejsce w grupie.",
        "Następnie dostaniesz e-mail z osobistym linkiem do grupy Telegram tej edycji First Touch.",
        "W grupie otrzymasz instrukcje, lekcje, zadania domowe i informacje o feedbacku.",
      ],
      stepsTitle: "Co wydarzy się po płatności",
      subject: "Opłać First Touch i dołącz do kursu",
      unsubscribe: "Wypisz się z takich wiadomości",
      title: "Opłać First Touch",
    };
  }

  return {
    button: "Перейти к оплате",
    contactIntro:
      "Если есть вопросы, изменились планы или есть сомнения насчёт следующего шага, напиши нам, и мы поможем.",
    contactTelegramButton: "Написать в поддержку",
    description: [
      "First Touch — курс для тех, кто никогда не танцевал, но хочет научиться чувствовать тело, уверенность и движение.",
      "На курсе мы работаем над базовой техникой, стопами и эмоциями, а в конце ты выучишь свою первую хореографию.",
    ],
    intro:
      "First Touch готов к старту. Сейчас можно оплатить своё место и стать частью курса.",
    steps: [
      "После оплаты мы закрепим за тобой место в группе.",
      "Затем придёт письмо с персональной ссылкой-приглашением в Telegram-группу этого потока First Touch.",
      "В группе будут инструкции, уроки, домашние задания и обратная связь по ним.",
    ],
    stepsTitle: "Что будет после оплаты",
    subject: "Оплати First Touch и присоединяйся к курсу",
    unsubscribe: "Отписаться от таких писем",
    title: "Оплати First Touch",
  };
};

export const buildFirstTouchSalesStartEmail = (lead: EmailCampaignLeadRecord) => {
  const copy = getFirstTouchEmailCopy(lead.locale);
  const checkoutUrl = getFirstTouchCheckoutUrl(lead.locale);
  const safeCheckoutUrl = escapeEmailHtml(checkoutUrl);
  const safeTitle = escapeEmailHtml(copy.title);
  const safeIntro = escapeEmailHtml(copy.intro);
  const safeButton = escapeEmailHtml(copy.button);
  const safeContactIntro = escapeEmailHtml(copy.contactIntro);
  const safeContactTelegramButton = escapeEmailHtml(copy.contactTelegramButton);
  const safeDescription = copy.description.map((item) => escapeEmailHtml(item));
  const safeStepsTitle = escapeEmailHtml(copy.stepsTitle);
  const safeSteps = copy.steps.map((item) => escapeEmailHtml(item));
  const safeTelegramUrl = escapeEmailHtml(SUPPORT_TELEGRAM_URL);
  // The same unsubscribe as the cohort broadcast: it blocks the address for every
  // campaign; purchase emails are not campaigns and keep coming.
  const unsubscribeUrl = buildUnsubscribeUrl(lead.lead_id, lead.locale);

  return {
    html: `
      <div style="margin:0;padding:32px 12px;background:#f3f2ef;font-family:Arial,'Helvetica Neue',Helvetica,sans-serif;color:#121212;">
        <div style="max-width:620px;margin:0 auto;background:#ffffff;border:1px solid rgba(18,18,18,0.08);border-radius:24px;padding:32px;">
          <p style="margin:0 0 10px 0;font-size:12px;line-height:18px;letter-spacing:0.1em;text-transform:uppercase;color:#7c0002;font-weight:700;">Frame Up Strip by Anna Strok</p>
          <h1 style="margin:0 0 12px 0;font-size:28px;line-height:34px;font-weight:700;color:#121212;">${safeTitle}</h1>
          <p style="margin:0 0 18px 0;font-size:15px;line-height:24px;color:#444444;">${safeIntro}</p>
          ${safeDescription
            .map(
              (item) =>
                `<p style="margin:0 0 12px 0;font-size:15px;line-height:24px;color:#444444;">${item}</p>`,
            )
            .join("")}
          <p style="margin:20px 0 8px 0;font-size:16px;line-height:24px;color:#121212;font-weight:700;">${safeStepsTitle}</p>
          <ul style="margin:0 0 24px 20px;padding:0;color:#444444;font-size:15px;line-height:24px;">
            ${safeSteps.map((item) => `<li style="margin:0 0 6px 0;">${item}</li>`).join("")}
          </ul>
          <a href="${safeCheckoutUrl}" style="display:inline-block;padding:13px 22px;border-radius:999px;background:#7c0002;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;line-height:20px;border:1px solid #7c0002;">${safeButton}</a>
          <p style="margin:28px 0 12px 0;font-size:15px;line-height:24px;color:#444444;">${safeContactIntro}</p>
          <div style="display:block;margin:0;">
            <a href="${safeTelegramUrl}" style="display:inline-block;margin:0 0 8px 0;padding:11px 18px;border-radius:999px;background:#ffffff;color:#7c0002;text-decoration:none;font-weight:700;font-size:14px;line-height:20px;border:1px solid #7c0002;">${safeContactTelegramButton}</a>
          </div>
          ${
            unsubscribeUrl
              ? `<p style="margin:20px 0 0;font-size:11px;line-height:1.5;"><a href="${escapeEmailHtml(unsubscribeUrl)}" style="color:#999;text-decoration:underline;">${escapeEmailHtml(copy.unsubscribe)}</a></p>`
              : ""
          }
        </div>
      </div>
    `,
    subject: copy.subject,
    text: [
      copy.title,
      "",
      copy.intro,
      "",
      ...copy.description,
      "",
      copy.stepsTitle,
      ...copy.steps.map((step) => `- ${step}`),
      "",
      checkoutUrl,
      "",
      copy.contactIntro,
      `${copy.contactTelegramButton}: ${SUPPORT_TELEGRAM_URL}`,
      ...(unsubscribeUrl ? ["", `${copy.unsubscribe}: ${unsubscribeUrl}`] : []),
    ].join("\n"),
    unsubscribeUrl,
  };
};

const createEmailCampaignLeadInternal = async ({
  campaignKey,
  email,
  fullName,
  locale,
  socialContact,
}: CreateEmailCampaignLeadInput): Promise<CreateEmailCampaignLeadResult> => {
  const normalizedEmail = normalizeEmailCampaignEmail(email);
  const result = await createEmailCampaignLeadInDatabase({
    campaignKey,
    email: normalizedEmail,
    createdAt: new Date(),
    fullName,
    leadId: createLeadId({ campaignKey, email: normalizedEmail }),
    locale,
    socialContact,
  });

  return {
    duplicate: !result.created,
    lead: mapEmailCampaignLeadFromDatabase(result.lead),
  };
};

export const createEmailCampaignLead = async (
  input: CreateEmailCampaignLeadInput,
): Promise<CreateEmailCampaignLeadResult> => {
  const dedupeKey = getEmailCampaignLeadDedupeKey({
    campaignKey: input.campaignKey,
    email: input.email,
  });
  const pendingCreate = pendingEmailCampaignLeadCreates.get(dedupeKey);

  if (pendingCreate) {
    const result = await pendingCreate;

    return {
      duplicate: true,
      lead: result.lead,
    };
  }

  const createPromise = createEmailCampaignLeadInternal(input).finally(() => {
    pendingEmailCampaignLeadCreates.delete(dedupeKey);
  });

  pendingEmailCampaignLeadCreates.set(dedupeKey, createPromise);

  return createPromise;
};

export const getEmailCampaignAdminSnapshot = async (
  campaignKey: string,
): Promise<EmailCampaignAdminSnapshot> => {
  const rows = await listEmailCampaignLeadRecordsFromDatabase();

  return buildEmailCampaignAdminSnapshot({ campaignKey, rows });
};

const getEmailCampaignStats = async (campaignKey: string) =>
  (await getEmailCampaignAdminSnapshot(campaignKey)).stats;

export const excludeEmailCampaignLead = async ({
  campaignKey,
  leadId,
  scope,
}: {
  campaignKey: string;
  leadId: string;
  scope: EmailCampaignExclusionScope;
}): Promise<ExcludeEmailCampaignLeadResult> => {
  if (pendingFirstTouchSalesStartCampaignDelivery) {
    return { status: "delivery_in_progress" };
  }

  const result = await excludeEmailCampaignLeadInDatabase({
    campaignKey,
    leadId,
    scope,
  });

  if (result.status !== "excluded") {
    return result;
  }

  return {
    scope,
    snapshot: await getEmailCampaignAdminSnapshot(campaignKey),
    status: "excluded",
  };
};

const deliverFirstTouchSalesStartCampaignInternal =
  async (): Promise<EmailCampaignDeliveryResult> => {
    const rows = await listEmailCampaignLeadRecordsFromDatabase();
    const globallyBlockedEmails = getGloballyBlockedEmails(rows);
    const deliverableRows = rows.filter(
      (row) =>
        row.campaign_key.trim() === FIRST_TOUCH_SALES_START_CAMPAIGN_KEY &&
        (row.email_send_status.trim() === "pending" ||
          row.email_send_status.trim() === "failed") &&
        !globallyBlockedEmails.has(normalizeEmailCampaignEmail(row.email)),
    );
    let attempted = 0;

    const deliveryKeys: string[] = [];

    for (const lead of deliverableRows) {
      const deduplicationKey = getCampaignEmailDeliveryDeduplicationKey({
        campaignKey: lead.campaign_key,
        leadId: lead.lead_id,
      });
      const emailPayload = buildFirstTouchSalesStartEmail(lead);

      await enqueueCampaignEmailDelivery({
        campaignKey: lead.campaign_key,
        deduplicationKey,
        email: {
          headers: emailPayload.unsubscribeUrl
            ? {
                "List-Unsubscribe": `<${emailPayload.unsubscribeUrl}>`,
                "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
              }
            : undefined,
          html: emailPayload.html,
          subject: emailPayload.subject,
          text: emailPayload.text,
          to: lead.email,
        },
        leadId: lead.lead_id,
      });
      deliveryKeys.push(deduplicationKey);
    }

    for (const deduplicationKey of deliveryKeys) {
      attempted += 1;
      await processBusinessOperationOutboxJob(deduplicationKey);
    }

    return {
      ...(await getEmailCampaignStats(FIRST_TOUCH_SALES_START_CAMPAIGN_KEY)),
      attempted,
    };
  };

export const deliverFirstTouchSalesStartCampaign =
  async (): Promise<EmailCampaignDeliveryResult> => {
    if (pendingFirstTouchSalesStartCampaignDelivery) {
      return pendingFirstTouchSalesStartCampaignDelivery;
    }

    pendingFirstTouchSalesStartCampaignDelivery =
      deliverFirstTouchSalesStartCampaignInternal().finally(() => {
        pendingFirstTouchSalesStartCampaignDelivery = null;
      });

    return pendingFirstTouchSalesStartCampaignDelivery;
  };
