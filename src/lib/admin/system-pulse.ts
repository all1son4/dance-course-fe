import { getDatabaseClient } from "@/db/client";
import { listSoonDeletedClients } from "@/db/client-retention";
import { type NightlyRun, readLatestNightlyRuns } from "@/db/nightly-runs";
import { readOperationalDatabaseStatus } from "@/db/operational-status";
import {
  getTelegramWebhookInfo,
  TELEGRAM_WEBHOOK_MAX_CONNECTIONS,
  TELEGRAM_WEBHOOK_UPDATES,
  type TelegramWebhookInfo,
} from "@/lib/telegram/bot-api";
import { HOUR_MS } from "@/lib/time";

import { CLIENT_ERASURES_PER_NIGHT } from "./client-base";
import { ADMIN_PASSWORD_MIN_LENGTH, isAdminPasswordShort } from "./session";

/**
 * The live signals of the shop, read-only: are payments arriving, is anything
 * stuck between Stripe and the buyer, is the Telegram bot receiving updates.
 * Each signal carries its own verdict so the admin never has to interpret raw
 * numbers to know whether to act.
 */

export type PulseTone = "success" | "warning" | "danger" | "neutral";

export type PulseSignal = {
  id: string;
  label: string;
  value: string;
  detail: string;
  tone: PulseTone;
};

export type SystemPulse = {
  generatedAt: string;
  signals: PulseSignal[];
};

const TELEGRAM_CHECK_TIMEOUT_MS = 3000;

const formatAgo = (from: Date | null, now: Date) => {
  if (!from) return "ещё не было";
  const minutes = Math.max(0, Math.round((now.getTime() - from.getTime()) / 60_000));
  if (minutes < 1) return "только что";
  if (minutes < 60) return `${minutes} мин назад`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} ч назад`;
  return `${Math.round(hours / 24)} дн назад`;
};

const formatAge = (from: Date | null, now: Date) => {
  if (!from) return "—";
  const minutes = Math.max(0, Math.round((now.getTime() - from.getTime()) / 60_000));
  if (minutes < 60) return `${minutes} мин`;
  return `${Math.round(minutes / 60)} ч`;
};

type DatabaseSignals = {
  lastSaleAt: Date | null;
  lastStripeEventAt: Date | null;
  stuckPayments: number;
  attempts24h: number;
  failed24h: number;
  sent24h: number;
};

const readDatabaseSignals = async (now: Date): Promise<DatabaseSignals> => {
  const nowIso = now.toISOString();
  const [row] = await getDatabaseClient()<DatabaseSignals[]>`
    SELECT
      (SELECT MAX(succeeded_at) FROM purchases WHERE outcome = 'succeeded') AS "lastSaleAt",
      (SELECT MAX(received_at) FROM stripe_events) AS "lastStripeEventAt",
      (SELECT count(*)::int FROM purchases
        WHERE outcome IN ('processing', 'requires_action')
          AND created_at < ${nowIso}::timestamptz - interval '1 hour'
          AND created_at > ${nowIso}::timestamptz - interval '7 days') AS "stuckPayments",
      (SELECT count(*)::int FROM purchases
        WHERE created_at > ${nowIso}::timestamptz - interval '24 hours'
          AND created_at <= ${nowIso}::timestamptz) AS "attempts24h",
      (SELECT count(*)::int FROM purchases
        WHERE outcome IN ('failed', 'canceled')
          AND created_at > ${nowIso}::timestamptz - interval '24 hours'
          AND created_at <= ${nowIso}::timestamptz) AS "failed24h",
      (SELECT count(*)::int FROM purchase_side_effects
        WHERE status = 'sent'
          AND sent_at > ${nowIso}::timestamptz - interval '24 hours'
          AND sent_at <= ${nowIso}::timestamptz) AS "sent24h"
  `;
  return row!;
};

/** The bot's webhook as Telegram reports it: delivered, complete and not failing. */
export const telegramWebhookSignal = (
  info: TelegramWebhookInfo,
  now: Date,
): PulseSignal => {
  const lastErrorAt = info.last_error_date ? new Date(info.last_error_date * 1000) : null;
  const recentError =
    lastErrorAt !== null && now.getTime() - lastErrorAt.getTime() < HOUR_MS;

  if (!info.url) {
    return {
      id: "telegram",
      label: "Telegram-бот",
      value: "Не подключён",
      detail:
        "Бот не получает сообщения из Telegram: входы в чаты не обрабатываются. Срочно напиши разработчику.",
      tone: "danger",
    };
  }
  const missingUpdates = TELEGRAM_WEBHOOK_UPDATES.filter(
    (update) => !info.allowed_updates?.includes(update),
  );
  if (missingUpdates.length > 0) {
    return {
      id: "telegram",
      label: "Telegram-бот",
      value: missingUpdates.includes("chat_member")
        ? "Не видит входы в чаты"
        : "Не получает сообщения",
      detail: missingUpdates.includes("chat_member")
        ? "Telegram не присылает боту входы и выходы в чатах: доступ не отзывается, чужие не удаляются. Напиши разработчику: вебхук нужно переустановить."
        : "Telegram не присылает боту сообщения: команды бота не работают. Напиши разработчику: вебхук нужно переустановить.",
      tone: "danger",
    };
  }
  if (recentError) {
    return {
      id: "telegram",
      label: "Telegram-бот",
      value: "Ошибки",
      // Telegram's own error text is English and technical: only when and what to do.
      detail: `Последняя ошибка: ${formatAgo(lastErrorAt, now)}. Входы в чаты могут не обрабатываться. Если повторяется, напиши разработчику.`,
      tone: "danger",
    };
  }
  if ((info.max_connections ?? 40) > TELEGRAM_WEBHOOK_MAX_CONNECTIONS) {
    return {
      id: "telegram",
      label: "Telegram-бот",
      value: "Не по порядку",
      detail:
        "Telegram присылает входы и выходы в чатах параллельно: поздний выход может перекрыть новый вход. Напиши разработчику: вебхук нужно переустановить.",
      tone: "warning",
    };
  }
  return {
    id: "telegram",
    label: "Telegram-бот",
    value: info.pending_update_count > 50 ? "Отстаёт" : "Работает",
    detail:
      info.pending_update_count > 0
        ? `Ждут обработки сообщений из Telegram: ${info.pending_update_count}.`
        : "Бот работает, сообщения из Telegram доходят.",
    tone: info.pending_update_count > 50 ? "warning" : "success",
  };
};

const telegramSignal = async (now: Date): Promise<PulseSignal> => {
  try {
    // The overview waits for this answer: a slow Telegram must not slow the admin.
    const info = await Promise.race([
      getTelegramWebhookInfo(),
      new Promise<never>((_, reject) =>
        setTimeout(
          () => reject(new Error("telegram_timeout")),
          TELEGRAM_CHECK_TIMEOUT_MS,
        ),
      ),
    ]);
    return telegramWebhookSignal(info, now);
  } catch {
    return {
      id: "telegram",
      label: "Telegram-бот",
      value: "Нет ответа",
      detail: "Telegram не ответил на проверку. Обнови через минуту.",
      tone: "warning",
    };
  }
};

const NIGHTLY_STEP_NAMES: Record<string, string> = {
  access_revocation: "удаление людей с закончившимся доступом",
  access_revocation_time_budget:
    "удаление людей из чатов (не хватило времени, остальных уберёт следующая ночь)",
  business_jobs: "очередь писем и Telegram",
  choreo_reminders: "напоминания хореографии",
  cohort_reminders: "напоминание в чате потока",
  hub_reminders: "напоминания Hub",
  hub_start_invites: "ссылки на старт Hub",
  monthly_report: "месячный отчёт",
  old_records: "удаление старых записей журнала",
  payment_jobs: "дообработка оплат Stripe",
  personal_data: "удаление личных данных по сроку хранения",
  polish_reminder: "напоминание о кассе",
  signup_answers: "удаление старых ответов форм",
  clients: "удаление клиентов без покупок по сроку",
  spent_links: "стирание использованных ссылок",
  stripe_reconciliation: "сверка оплат со Stripe",
};

/** Not a step that broke: the reconciliation found payments, said in its own sentence. */
const MISSING_STRIPE_PAYMENTS = "stripe_missing_payments";

/** A run that started this long ago and wrote no end did not finish. */
const NIGHTLY_RUN_STALL_MS = 15 * 60_000;
/** The cron runs every 24 h; two more hours absorb a late start. */
const NIGHTLY_RUN_MISSING_MS = 26 * HOUR_MS;

/** The nightly maintenance: did it run, and did everything in it work. */
export const nightlySignal = (
  { latest, latestOk }: { latest: NightlyRun | null; latestOk: NightlyRun | null },
  now: Date,
): PulseSignal => {
  const label = "Ночной прогон";

  if (!latest) {
    return {
      id: "nightly",
      label,
      value: "Ещё не было",
      detail: "Отметка появится после первого ночного прогона (04:00 по Варшаве).",
      tone: "neutral",
    };
  }

  if (!latest.finishedAt) {
    const stalled = now.getTime() - latest.startedAt.getTime() > NIGHTLY_RUN_STALL_MS;
    return {
      id: "nightly",
      label,
      value: stalled ? "Не дошёл до конца" : "Идёт сейчас",
      detail: stalled
        ? `Прогон начался ${formatAgo(latest.startedAt, now)} и не записал итог. Напиши разработчику.`
        : "Ночной прогон работает прямо сейчас.",
      tone: stalled ? "danger" : "neutral",
    };
  }

  if (!latest.ok) {
    const failed = latest.failedSteps
      .filter((code) => code !== MISSING_STRIPE_PAYMENTS)
      .map((code) => NIGHTLY_STEP_NAMES[code] ?? code);
    return {
      id: "nightly",
      label,
      value: "Были сбои",
      detail: [
        `Прогон ${formatAgo(latest.startedAt, now)}.`,
        latest.failedSteps.includes(MISSING_STRIPE_PAYMENTS)
          ? "В Stripe есть оплаты, о которых сайт не узнал: покупатели могли остаться без доступа. Номера оплат в журнале ниже. Когда вебхук починят, нажми «Resend» у события оплаты в Stripe."
          : "",
        failed.length > 0 ? `Не выполнилось: ${failed.join(", ")}.` : "",
        latest.revokeFailures > 0
          ? `Не получилось убрать из чатов людей с закончившимся доступом: ${latest.revokeFailures}.`
          : "",
        "Причины в журнале ниже.",
      ]
        .filter(Boolean)
        .join(" "),
      tone: "danger",
    };
  }

  if (
    !latestOk ||
    now.getTime() - latestOk.startedAt.getTime() > NIGHTLY_RUN_MISSING_MS
  ) {
    return {
      id: "nightly",
      label,
      value: "Не было больше суток",
      detail: `Последний прогон ${formatAgo(latest.startedAt, now)}. Напиши разработчику: крон в Vercel не запускается.`,
      tone: "danger",
    };
  }

  return {
    id: "nightly",
    label,
    value: `Прошёл ${formatAgo(latest.startedAt, now)}`,
    detail: "Ночью всё выполнилось.",
    tone: "success",
  };
};

/**
 * Clients whose day came before the last night and who are still here: held back by the
 * nightly limit (or a failed erasure). Shown only when somebody waits.
 */
export const clientCleanupSignal = (
  soon: { deletesOnIso: string | null }[] | null,
  lastNightStartedAt: Date | null,
): PulseSignal | null => {
  if (!soon || !lastNightStartedAt) return null;
  const waiting = soon.filter(
    (client) =>
      client.deletesOnIso &&
      Date.parse(client.deletesOnIso) <= lastNightStartedAt.getTime(),
  ).length;
  if (waiting === 0) return null;
  return {
    id: "client-cleanup",
    label: "Очистка клиентов",
    value: `Ждут удаления: ${waiting}`,
    detail: `Срок у них уже настал, но за ночь удаляется не больше ${CLIENT_ERASURES_PER_NIGHT} человек без покупок, самые ранние первыми. Остальные уйдут в следующие ночи. Их видно в «Клиенты», вкладка «Скоро удалятся»: любого можно оставить ещё на год. Если среди них есть покупатели, напиши разработчику.`,
    tone: "warning",
  };
};

/**
 * Queue figures come from the same reading as the «Системы» block below, so the two
 * never disagree: only jobs that are due count, not ones scheduled for later. A caller
 * that already reads them passes that reading in instead of reading the queues twice.
 */
export async function getSystemPulse(
  now = new Date(),
  statusRead?: ReturnType<typeof readOperationalDatabaseStatus>,
  soonRead?: ReturnType<typeof listSoonDeletedClients>,
): Promise<SystemPulse> {
  const [db, telegram, status, nightlyRuns, soon] = await Promise.all([
    readDatabaseSignals(now),
    telegramSignal(now),
    statusRead ?? readOperationalDatabaseStatus(),
    // The pulse stays up without the marks (a database before migration 0036).
    readLatestNightlyRuns().catch(() => null),
    // Or without the client list: that tile is only a hint.
    (soonRead ?? listSoonDeletedClients(now)).catch(() => null),
  ]);
  const failRate = db.attempts24h > 0 ? db.failed24h / db.attempts24h : 0;
  const stripeBacklog = status.inbox.ready + status.inbox.working;
  const stripeAgeMs = (status.inbox.oldestReadyAgeSeconds ?? 0) * 1000;
  const queueBacklog = status.outbox.ready;
  const queueAgeMs = (status.outbox.oldestReadyAgeSeconds ?? 0) * 1000;
  const formatSeconds = (ms: number) => formatAge(new Date(now.getTime() - ms), now);

  const signals: PulseSignal[] = [
    {
      id: "last-sale",
      label: "Последняя оплата",
      value: formatAgo(db.lastSaleAt && new Date(db.lastSaleAt), now),
      detail: `Последнее сообщение от Stripe: ${formatAgo(db.lastStripeEventAt && new Date(db.lastStripeEventAt), now)}.`,
      tone: "neutral",
    },
    {
      id: "stripe-backlog",
      label: "Оплаты в обработке",
      value: stripeBacklog === 0 ? "Всё обработано" : String(stripeBacklog),
      detail:
        stripeBacklog === 0
          ? "Все оплаты обработаны."
          : `Дольше всех ждёт ${formatSeconds(stripeAgeMs)}.`,
      tone:
        stripeBacklog === 0
          ? "success"
          : stripeAgeMs > 15 * 60_000
            ? "danger"
            : "warning",
    },
    {
      id: "stuck-payments",
      label: "Зависшие оплаты",
      value: String(db.stuckPayments),
      detail:
        db.stuckPayments === 0
          ? "Нет оплат, застрявших на подтверждении банка."
          : "Дольше часа ждут подтверждения банка. Обычно оплату просто бросили.",
      tone: db.stuckPayments === 0 ? "success" : "warning",
    },
    {
      id: "fail-rate",
      label: "Отказы за сутки",
      value: db.attempts24h === 0 ? "—" : `${db.failed24h} из ${db.attempts24h}`,
      detail:
        db.attempts24h === 0
          ? "Попыток оплаты за сутки не было."
          : failRate >= 0.5 && db.failed24h >= 3
            ? "Больше половины попыток не прошли. Проверь оплату на сайте."
            : "Отказы банков и брошенные оплаты в пределах обычного.",
      tone:
        db.attempts24h === 0
          ? "neutral"
          : failRate >= 0.5 && db.failed24h >= 3
            ? "danger"
            : "success",
    },
    {
      id: "queue",
      label: "Письма и Telegram",
      value:
        queueBacklog === 0 ? "Ничего не ждёт отправки" : `Ждут отправки: ${queueBacklog}`,
      detail:
        queueBacklog === 0
          ? `За сутки отправлено: ${db.sent24h}.`
          : `Дольше всех ждёт ${formatSeconds(queueAgeMs)}.`,
      tone:
        queueBacklog === 0
          ? "success"
          : queueAgeMs > 2 * HOUR_MS
            ? "danger"
            : queueAgeMs > 30 * 60_000
              ? "warning"
              : "success",
    },
    telegram,
    nightlyRuns
      ? nightlySignal(nightlyRuns, now)
      : {
          id: "nightly",
          label: "Ночной прогон",
          value: "Нет данных",
          detail: "Не удалось прочитать отметки ночного прогона.",
          tone: "warning",
        },
  ];

  const cleanup = clientCleanupSignal(soon, nightlyRuns?.latest?.startedAt ?? null);
  if (cleanup) signals.push(cleanup);

  if (isAdminPasswordShort()) {
    signals.push({
      id: "admin-password",
      label: "Пароль админки",
      value: "Короткий",
      detail: `Меньше ${ADMIN_PASSWORD_MIN_LENGTH} символов. Поменяй ADMIN_PASSWORD в Vercel на более длинный: по украденной cookie короткий пароль можно подобрать.`,
      tone: "warning",
    });
  }

  return { generatedAt: now.toISOString(), signals };
}
