import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";

import type { InvitationPayment } from "@/lib/access-invitations/payment";
import { EMAIL_PATTERN } from "@/lib/email-suggestion";

import type { AdminInvitationEntry } from "../api/access-invitations/route";
import {
  type Duplicate,
  emptyForm,
  ISSUE_ERRORS,
  type Locale,
  LOCALE_NAMES,
  PAYMENT_LABELS,
  type Scope,
  type Target,
} from "../lib/access-invitations";
import { ADMIN_API_ENDPOINTS } from "../lib/admin.constants";
import type { StatusMessage } from "../lib/admin.types";
import { requestAdminJson } from "../lib/admin-request";
import { ConfirmDialog } from "../ui/feedback";
import { StatusLine } from "../ui/forms";
import { Callout, Panel, Stack } from "../ui/primitives";
import { Entry } from "./access-invitation-entry";
import { InvitationForm } from "./access-invitation-form";
import { InvitationJournal } from "./access-invitation-journal";

/*
 * «Пригласить»: the manual access of the Online Group (Standard/Plus) and of the Hub
 * on its own, as an invitation with the person's name, email and language. Joining
 * sends the chat links at once; a renewal sends the page that confirms Telegram.
 */

const listFormat = new Intl.ListFormat("ru");

/**
 * The form and the journal of one place: the Online Group tab (Standard/Plus into
 * the current cohort) or the Hub tab (the Hub on its own).
 */
export const AccessInvitations = ({
  onUnauthorized,
  scope,
}: {
  onUnauthorized: () => void;
  scope: Scope;
}) => {
  const [form, setForm] = useState(() => emptyForm(scope));
  const [target, setTarget] = useState<Target | null>(null);
  const [entries, setEntries] = useState<AdminInvitationEntry[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  // The last load failed: «Приглашений пока нет» would be untrue.
  const [failed, setFailed] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [status, setStatus] = useState<StatusMessage>(null);
  const [emailHint, setEmailHint] = useState<{ email: string; text: string } | null>(
    null,
  );
  const [duplicates, setDuplicates] = useState<Duplicate[] | null>(null);
  const [busyId, setBusyId] = useState("");
  const [revoking, setRevoking] = useState<AdminInvitationEntry | null>(null);
  const [revokeError, setRevokeError] = useState("");
  const localeTouched = useRef(false);

  const endpoint = `${ADMIN_API_ENDPOINTS.accessInvitations}?scope=${scope}`;

  // Every action reloads the journal: only the latest answer may land.
  const sequence = useRef(0);

  const load = useCallback(async () => {
    const current = ++sequence.current;
    setIsLoading(true);
    const result = await requestAdminJson<{
      target?: Target;
      entries?: AdminInvitationEntry[];
    }>(endpoint);
    if (current !== sequence.current) return;
    setIsLoading(false);
    if (result.unauthorized) return onUnauthorized();
    if (!result.ok) {
      setFailed(true);
      setStatus({
        tone: "error",
        text: "Не получилось загрузить приглашения. Обнови страницу.",
      });
      return;
    }
    setFailed(false);
    setTarget(result.data.target ?? null);
    setEntries(result.data.entries ?? []);
  }, [endpoint, onUnauthorized]);

  useEffect(() => {
    void load();
  }, [load]);

  const update = <Key extends keyof ReturnType<typeof emptyForm>>(
    key: Key,
    value: ReturnType<typeof emptyForm>[Key],
  ) => setForm((current) => ({ ...current, [key]: value }));

  /** On leaving the email: the language of its last purchase, if the base knows it. */
  const lookUpEmail = async () => {
    const email = form.email.trim().toLowerCase();
    if (!EMAIL_PATTERN.test(email) || emailHint?.email === email) return;

    const result = await requestAdminJson<{
      hint?: { known: boolean; locale: Locale | null };
      duplicates?: Duplicate[];
    }>(`${endpoint}&email=${encodeURIComponent(email)}`);
    if (!result.ok || !result.data.hint) return;

    const { known, locale } = result.data.hint;
    if (known && locale && !localeTouched.current) update("locale", locale);
    setEmailHint({
      email,
      text: known
        ? `Уже есть в базе.${locale ? ` Язык последней покупки: ${LOCALE_NAMES[locale]}.` : ""}`
        : "Новый человек: появится в базе с этой почтой.",
    });
  };

  const send = async (confirmDuplicates: boolean) => {
    setIsSending(true);
    const result = await requestAdminJson<{
      status?: "issued" | "duplicate";
      email?: "sent" | "queued";
      duplicates?: Duplicate[];
      field?: string;
      problem?: string;
    }>(ADMIN_API_ENDPOINTS.accessInvitations, {
      body: { action: "issue", confirmDuplicates, ...form },
      method: "POST",
    });
    setIsSending(false);

    if (result.unauthorized) return onUnauthorized();
    if (result.ok && result.data.status === "duplicate") {
      setDuplicates(result.data.duplicates ?? []);
      return;
    }
    setDuplicates(null);
    if (!result.ok || result.data.status !== "issued") {
      setStatus({
        tone: "error",
        text:
          result.data.problem ??
          ISSUE_ERRORS[result.errorCode] ??
          "Не получилось отправить приглашение. Попробуй ещё раз.",
      });
      return;
    }

    const name = form.firstName.trim();
    setStatus(
      result.data.email === "sent"
        ? { tone: "success", text: `Приглашение для ${name} отправлено.` }
        : {
            tone: "info",
            text: `Приглашение для ${name} создано, но письмо пока не ушло. Сайт повторит отправку сам, или нажми «Отправить письмо ещё раз».`,
          },
    );
    setForm(emptyForm(scope));
    setEmailHint(null);
    localeTouched.current = false;
    void load();
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void send(false);
  };

  const resend = async (entry: AdminInvitationEntry) => {
    setBusyId(entry.purchaseId);
    const result = await requestAdminJson<{ status?: string }>(
      ADMIN_API_ENDPOINTS.accessInvitations,
      {
        body: { action: "resend", purchaseId: entry.purchaseId },
        method: "POST",
      },
    );
    setBusyId("");
    if (result.unauthorized) return onUnauthorized();
    setStatus(
      result.ok && result.data.status === "sent"
        ? { tone: "success", text: `Письмо для ${entry.fullName} отправлено ещё раз.` }
        : result.ok && result.data.status === "queued"
          ? {
              tone: "info",
              text: `Письмо для ${entry.fullName} пока не ушло. Сайт повторит отправку сам.`,
            }
          : { tone: "error", text: "Не получилось отправить письмо. Попробуй ещё раз." },
    );
    void load();
  };

  const resendLinks = async (entry: AdminInvitationEntry) => {
    setBusyId(entry.purchaseId);
    const result = await requestAdminJson<{ status?: string }>(
      ADMIN_API_ENDPOINTS.accessInvitations,
      {
        body: { action: "resend_links", purchaseId: entry.purchaseId },
        method: "POST",
      },
    );
    setBusyId("");
    if (result.unauthorized) return onUnauthorized();
    const outcome = result.ok ? result.data.status : "failed";
    setStatus(
      outcome === "sent"
        ? { tone: "success", text: `Ссылки для ${entry.fullName} отправлены письмом.` }
        : outcome === "queued"
          ? {
              tone: "info",
              text: `Ссылки для ${entry.fullName} созданы. Письмо пока не ушло, сайт повторит отправку сам.`,
            }
          : outcome === "no_links"
            ? {
                tone: "error",
                text: `Telegram не выдал ссылку для ${entry.fullName}. Попробуй через минуту или проверь в Telegram.`,
              }
            : outcome === "needs_telegram"
              ? {
                  tone: "info",
                  text: `${entry.fullName} ещё не подтвердили Telegram. Сначала нужна страница проверки.`,
                }
              : {
                  tone: "error",
                  text: "Не получилось отправить ссылки. Попробуй ещё раз.",
                },
    );
    void load();
  };

  const archive = async (entry: AdminInvitationEntry, archived: boolean) => {
    setBusyId(entry.purchaseId);
    const result = await requestAdminJson<{ status?: string }>(
      ADMIN_API_ENDPOINTS.accessInvitations,
      {
        body: {
          action: archived ? "archive" : "unarchive",
          purchaseId: entry.purchaseId,
        },
        method: "POST",
      },
    );
    setBusyId("");
    if (result.unauthorized) return onUnauthorized();
    setStatus(
      result.ok && result.data.status === "done"
        ? {
            tone: "success",
            text: archived
              ? `Запись «${entry.fullName}» в архиве журнала. Доступы не изменились.`
              : `Запись «${entry.fullName}» снова в журнале.`,
          }
        : { tone: "error", text: "Не получилось. Попробуй ещё раз." },
    );
    void load();
  };

  // The list shows the choice at once; the reload after it is what counts.
  const changePayment = async (
    entry: AdminInvitationEntry,
    payment: InvitationPayment,
  ) => {
    setEntries((current) =>
      current.map((other) =>
        other.purchaseId === entry.purchaseId ? { ...other, payment } : other,
      ),
    );
    setBusyId(entry.purchaseId);
    const result = await requestAdminJson<{ status?: string }>(
      ADMIN_API_ENDPOINTS.accessInvitations,
      {
        body: { action: "set_payment", payment, purchaseId: entry.purchaseId },
        method: "POST",
      },
    );
    setBusyId("");
    if (result.unauthorized) return onUnauthorized();
    const outcome = result.ok ? result.data.status : "failed";
    setStatus(
      outcome === "done"
        ? {
            tone: "success",
            text: `${entry.fullName}: оплата отмечена как «${PAYMENT_LABELS[payment]}».${
              entry.payUrl && payment !== "awaiting"
                ? " Ссылка на оплату больше не работает."
                : ""
            }`,
          }
        : outcome === "payment_in_progress"
          ? {
              tone: "error",
              text: `${entry.fullName} сейчас оплачивает на сайте, отметку не поменять. Дождись, пока оплата пройдёт или отменится.`,
            }
          : outcome === "paid_site"
            ? {
                tone: "error",
                text: `${entry.fullName}: участие уже оплачено на сайте, отметка не меняется.`,
              }
            : {
                tone: "error",
                text: "Не получилось сохранить оплату. Попробуй ещё раз.",
              },
    );
    void load();
  };

  const recheck = async (entry: AdminInvitationEntry) => {
    setBusyId(entry.purchaseId);
    const result = await requestAdminJson<{
      status?: string;
      chats?: { accessKey: string; membership: "member" | "absent" | "unknown" }[];
    }>(ADMIN_API_ENDPOINTS.accessInvitations, {
      body: { action: "recheck", purchaseId: entry.purchaseId },
      method: "POST",
    });
    setBusyId("");
    if (result.unauthorized) return onUnauthorized();
    if (!result.ok || result.data.status !== "checked") {
      setStatus({
        tone: "error",
        text: "Не получилось проверить в Telegram. Попробуй ещё раз.",
      });
      return;
    }
    const titleOf = (accessKey: string) =>
      entry.accesses.find((access) => access.accessKey === accessKey)?.chatTitle ??
      accessKey;
    const parts = (result.data.chats ?? []).map((chat) =>
      chat.membership === "member"
        ? `в чате «${titleOf(chat.accessKey)}»`
        : chat.membership === "absent"
          ? `нет в чате «${titleOf(chat.accessKey)}»`
          : `по чату «${titleOf(chat.accessKey)}» Telegram не ответил`,
    );
    setStatus({
      tone: "info",
      text: `${entry.fullName}: ${parts.join(", ") || "чатов для проверки нет"}.`,
    });
    void load();
  };

  const revoke = async () => {
    if (!revoking) return;
    setBusyId(revoking.purchaseId);
    setRevokeError("");
    const result = await requestAdminJson<{ status?: string }>(
      ADMIN_API_ENDPOINTS.accessInvitations,
      {
        body: { action: "revoke", purchaseId: revoking.purchaseId },
        method: "POST",
      },
    );
    setBusyId("");
    if (result.unauthorized) return onUnauthorized();

    const outcome = result.ok ? result.data.status : "failed";
    if (outcome === "revoked" || outcome === "already_revoked") {
      setStatus({
        tone: "success",
        text: `Приглашение для ${revoking.fullName} отозвано.`,
      });
      setRevoking(null);
      void load();
      return;
    }
    // Inside the dialog the error stays in the dialog.
    setRevokeError(
      outcome === "already_used"
        ? "Приглашением уже воспользовались, отозвать его нельзя."
        : outcome === "paid"
          ? "Участие оплачено на сайте, отозвать приглашение нельзя."
          : outcome === "payment_in_progress"
            ? "Человек сейчас оплачивает на сайте. Отозвать можно, когда оплата пройдёт или отменится."
            : outcome === "telegram_failed"
              ? "Telegram не ответил, ничего не изменилось. Попробуй ещё раз."
              : "Не получилось отозвать. Попробуй ещё раз.",
    );
  };

  const renderEntry = (entry: AdminInvitationEntry) => (
    <Entry
      key={entry.purchaseId}
      busy={busyId === entry.purchaseId}
      entry={entry}
      onArchive={(archived) => void archive(entry, archived)}
      onPaymentChange={(payment) => void changePayment(entry, payment)}
      onRecheck={() => void recheck(entry)}
      onResend={() => void resend(entry)}
      onResendLinks={() => void resendLinks(entry)}
      onRevoke={() => {
        setRevokeError("");
        setRevoking(entry);
      }}
    />
  );

  const isReady = target?.ready === true;
  const canSend =
    isReady &&
    !isSending &&
    form.firstName.trim() !== "" &&
    EMAIL_PATTERN.test(form.email.trim()) &&
    form.payment !== "";
  const missing = [
    form.firstName.trim() === "" ? "имя" : "",
    EMAIL_PATTERN.test(form.email.trim()) ? "" : "почта",
    form.payment === "" ? "оплата" : "",
  ].filter(Boolean);
  const sendBlocker = !target
    ? "Отправка ждёт, пока загрузится список приглашений."
    : missing.length > 0
      ? `Чтобы отправить, заполни: ${listFormat.format(missing)}.`
      : "";
  const where =
    target?.ready && scope === "group"
      ? `в текущий поток «${target.cohortTitle}» (чат «${target.chatTitle}»)`
      : target?.ready
        ? `в Inspiration Hub (чат «${target.chatTitle}»)`
        : "";

  return (
    <Stack $gap={16}>
      <Panel
        title={scope === "hub" ? "Пригласить в Inspiration Hub" : "Пригласить в поток"}
        description={
          where
            ? `Доступ ${where} без оплаты на сайте. Человек получит письмо; в продажах и отчёте о выручке приглашения нет.`
            : "Доступ без оплаты на сайте по приглашению: человек получит письмо со ссылками."
        }
      >
        {target && !target.ready ? (
          <Callout tone="warning">{target.problem}</Callout>
        ) : (
          <InvitationForm
            canSend={canSend}
            sendBlocker={sendBlocker}
            emailHint={emailHint}
            form={form}
            isSending={isSending}
            onEmailBlur={() => void lookUpEmail()}
            onLocaleChange={(value) => {
              localeTouched.current = true;
              update("locale", value);
            }}
            onSubmit={submit}
            scope={scope}
            update={update}
          />
        )}
        <StatusLine status={status} />
      </Panel>

      <InvitationJournal
        entries={entries}
        failed={failed}
        isLoading={isLoading}
        load={load}
        renderEntry={renderEntry}
      />

      <ConfirmDialog
        open={duplicates !== null}
        title="У этой почты уже есть доступ"
        description={
          duplicates?.includes("cohort")
            ? `В потоке${target?.ready && target.cohortTitle ? ` «${target.cohortTitle}»` : ""} уже есть покупка или приглашение с почтой ${form.email.trim()}. Второе приглашение даст ещё одни ссылки.`
            : `У почты ${form.email.trim()} сейчас идёт Inspiration Hub. Новое приглашение добавит ещё 8 недель после текущих.`
        }
        confirmLabel="Всё равно пригласить"
        busy={isSending}
        onCancel={() => setDuplicates(null)}
        onConfirm={() => void send(true)}
      />

      <ConfirmDialog
        open={revoking !== null}
        title="Отозвать приглашение?"
        description={
          revoking
            ? `Ссылки и страница для ${revoking.fullName} перестанут работать, а приглашение не будет считаться участником. Вернуть его нельзя, можно только пригласить заново.`
            : ""
        }
        confirmLabel="Отозвать"
        tone="danger"
        busy={Boolean(revoking && busyId === revoking.purchaseId)}
        onCancel={() => setRevoking(null)}
        onConfirm={() => void revoke()}
      >
        {revokeError && <Callout tone="danger">{revokeError}</Callout>}
      </ConfirmDialog>
    </Stack>
  );
};
