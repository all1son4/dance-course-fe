/*
 * The bot's webhook, read and (with --apply) set.
 *
 *   npm run telegram:webhook                                   shows where Telegram
 *                                                              delivers and what
 *   npm run telegram:webhook -- --apply --url https://site     sets it for that site
 *
 * Reads TELEGRAM_BOT_TOKEN and TELEGRAM_WEBHOOK_SECRET from the environment (or the
 * .env files @next/env loads) and never prints either. Setting keeps the pending
 * updates. The list of updates and the single connection are what the admin pulse
 * checks.
 */
import { loadEnvConfig } from "@next/env";

import {
  TELEGRAM_WEBHOOK_MAX_CONNECTIONS,
  TELEGRAM_WEBHOOK_UPDATES,
  type TelegramWebhookInfo,
} from "../src/lib/telegram/bot-api";

loadEnvConfig(process.cwd(), process.env.NODE_ENV !== "production");

const token = process.env.TELEGRAM_BOT_TOKEN?.trim() ?? "";
const secret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim() ?? "";
const args = process.argv.slice(2);
const apply = args.includes("--apply");
const urlArg = args[args.indexOf("--url") + 1] ?? "";

const print = (line: string) => process.stdout.write(`${line}\n`);

const call = async <T>(method: string, payload: Record<string, unknown> = {}) => {
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    body: JSON.stringify(payload),
    headers: { "Content-Type": "application/json" },
    method: "POST",
  });
  const data = (await response.json()) as {
    description?: string;
    ok: boolean;
    result: T;
  };
  if (!data.ok) throw new Error(`${method}: ${data.description ?? response.status}`);
  return data.result;
};

const show = async () => {
  const bot = await call<{ username: string }>("getMe");
  const info = await call<TelegramWebhookInfo>("getWebhookInfo");
  const missing = TELEGRAM_WEBHOOK_UPDATES.filter(
    (update) => !info.allowed_updates?.includes(update),
  );

  print(`Bot: @${bot.username}`);
  print(`URL: ${info.url || "(none)"}`);
  print(`Updates: ${info.allowed_updates?.join(", ") ?? "(Telegram's default list)"}`);
  print(`Missing: ${missing.length > 0 ? missing.join(", ") : "nothing"}`);
  print(`Connections: ${info.max_connections ?? "40 (Telegram's default)"}`);
  print(`Pending: ${info.pending_update_count}`);
  if (info.last_error_date) {
    print(
      `Last error: ${new Date(info.last_error_date * 1000).toISOString()} ${info.last_error_message ?? ""}`,
    );
  }
};

const main = async () => {
  if (!token) throw new Error("TELEGRAM_BOT_TOKEN is not set");

  if (apply) {
    if (!secret) throw new Error("TELEGRAM_WEBHOOK_SECRET is not set");
    const siteUrl = new URL(urlArg);
    if (siteUrl.protocol !== "https:") throw new Error("--url must be an https site");

    await call("setWebhook", {
      allowed_updates: TELEGRAM_WEBHOOK_UPDATES,
      drop_pending_updates: false,
      max_connections: TELEGRAM_WEBHOOK_MAX_CONNECTIONS,
      secret_token: secret,
      url: new URL("/api/telegram/webhook", siteUrl).toString(),
    });
    print("Webhook set.");
  }

  await show();
};

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
