import {
  Archive,
  ArchiveRestore,
  Copy,
  Link2,
  Mail,
  ScanSearch,
  Undo2,
} from "lucide-react";

import type { InvitationPayment } from "@/lib/access-invitations/payment";

import type { AdminInvitationEntry } from "../api/access-invitations/route";
import {
  ACCESS_DATE_PREFIX,
  emailStep,
  type Locale,
  LOCALE_NAMES_PREPOSITIONAL,
  PAYMENT_LABELS,
  PAYMENT_OPTIONS,
  PRODUCT_LABELS,
} from "../lib/access-invitations";
import { formatDateTime } from "../lib/admin.utils";
import {
  AccessRow,
  Actions,
  BlockLabel,
  Chain,
  PaymentSelect,
} from "../styles/access-invitations.styles";
import { CopyField, useCopy } from "../ui/copy";
import { AdminButton, Badge, Disclosure, FieldNote, Meta, Stack } from "../ui/primitives";
import { ContactItem } from "./client-contact";
import { PersonLink } from "./person-link";

/* One entry of «Журнал приглашений»: to whom, the way to the chat, the accesses. */

/** The way to the chat: the email, the Telegram check of a renewal, the links email. */
const StatusChain = ({ entry }: { entry: AdminInvitationEntry }) => {
  const steps = [
    emailStep(entry.inviteEmail),
    ...(entry.kind === "renewal"
      ? [
          {
            label: entry.telegramConfirmed
              ? "Telegram подтверждён"
              : "Telegram ещё не подтверждён",
            failed: false,
          },
        ]
      : []),
    ...(entry.linksEmail
      ? [
          entry.linksEmail.status === "sent"
            ? { label: "Ссылки отправлены письмом", failed: false }
            : { ...emailStep(entry.linksEmail), label: "Письмо со ссылками не ушло" },
        ]
      : []),
  ];

  return (
    <Chain aria-label="Ход приглашения">
      {steps.map((step) => (
        <li key={step.label} data-failed={step.failed ? "" : undefined}>
          {step.label}
        </li>
      ))}
    </Chain>
  );
};

const AccessLine = ({ access }: { access: AdminInvitationEntry["accesses"][number] }) => {
  const copy = useCopy();

  return (
    <AccessRow>
      <strong>{access.chatTitle}</strong>
      <Badge $tone={access.tone}>{access.label}</Badge>
      <span data-end>
        {access.date && (
          <span>
            {ACCESS_DATE_PREFIX[access.date.kind]} {formatDateTime(access.date.at)}
          </span>
        )}
        {access.accessUrl && (
          <AdminButton
            size="sm"
            variant="ghost"
            icon={<Copy aria-hidden />}
            onClick={() => void copy(access.accessUrl, "Ссылка Telegram")}
          >
            Копировать ссылку
          </AdminButton>
        )}
      </span>
    </AccessRow>
  );
};

export const Entry = ({
  busy,
  entry,
  onArchive,
  onPaymentChange,
  onRecheck,
  onResend,
  onResendLinks,
  onRevoke,
}: {
  busy: boolean;
  entry: AdminInvitationEntry;
  onArchive: (archived: boolean) => void;
  onPaymentChange: (payment: InvitationPayment) => void;
  onRecheck: () => void;
  onResend: () => void;
  onResendLinks: () => void;
  onRevoke: () => void;
}) => {
  const isLegacy = entry.kind === null;
  const isPaying = entry.sitePayment?.state === "processing";
  const states = [
    // At the bank: the payment through the pay link holds the mark until it ends.
    ...(isPaying && !entry.revoked
      ? [{ label: "Оплачивает на сайте", tone: "info" as const }]
      : entry.payment === "awaiting" && !entry.revoked
        ? [{ label: PAYMENT_LABELS.awaiting, tone: "warning" as const }]
        : []),
    ...(entry.next ? [{ label: entry.next.label, tone: entry.next.tone }] : []),
    ...entry.inChats.map((chat) => ({
      label: `В чате «${chat}»`,
      tone: "success" as const,
    })),
  ];

  return (
    <Disclosure
      title={entry.fullName}
      hint={`${
        isLegacy
          ? `Ручной доступ к ${PRODUCT_LABELS[entry.product]}`
          : entry.kind === "join"
            ? `Вступление в ${PRODUCT_LABELS[entry.product]}`
            : `Продление ${PRODUCT_LABELS[entry.product]}`
      } от ${formatDateTime(entry.createdAt)}`}
      aside={
        states.length > 0
          ? states.map((state) => (
              <Badge $tone={state.tone} key={state.label}>
                {state.label}
              </Badge>
            ))
          : undefined
      }
    >
      <Stack $gap={8}>
        {/* The title is the row's own button, so the way to the card is in here. */}
        {(!isLegacy || entry.customerId) && (
          <>
            <BlockLabel>Кому</BlockLabel>
            <strong>
              <PersonLink customerId={entry.customerId}>{entry.fullName}</PersonLink>
            </strong>
            {entry.email && <ContactItem network="email" value={entry.email} />}
          </>
        )}
        {!isLegacy && (
          <>
            {/* One fact per line: no dot-joined strings. */}
            {entry.locale && (
              <Meta>
                Письмо на{" "}
                {LOCALE_NAMES_PREPOSITIONAL[entry.locale as Locale] ?? entry.locale}
              </Meta>
            )}
            {entry.cohortTitle && <Meta>Поток {entry.cohortTitle}</Meta>}
            {!entry.revoked && <StatusChain entry={entry} />}
            {entry.note && <Meta>Заметка: {entry.note}</Meta>}
          </>
        )}
        {isLegacy && entry.note && <Meta>Заметка: {entry.note}</Meta>}

        {entry.payment === "paid_site" && (
          <>
            <BlockLabel>Оплата</BlockLabel>
            {/* Paid through the pay link: final, the sale is in «Покупки». */}
            <Meta>
              Оплачено на сайте
              {entry.sitePayment?.state === "paid" &&
                ` ${formatDateTime(entry.sitePayment.atIso)}, ${entry.sitePayment.amountLabel}`}
            </Meta>
            {entry.sitePayment?.invoiceNumber && (
              <Meta>Инвойс {entry.sitePayment.invoiceNumber}</Meta>
            )}
          </>
        )}
        {!entry.revoked && entry.payment !== "paid_site" && (
          <>
            <BlockLabel>Оплата</BlockLabel>
            <PaymentSelect
              aria-label={`Оплата: ${entry.fullName}`}
              disabled={busy}
              value={entry.payment ?? ""}
              onChange={(event) =>
                onPaymentChange(event.target.value as InvitationPayment)
              }
            >
              {/* Only on accesses from before the mark: gone once something is chosen. */}
              {entry.payment === null && (
                <option value="" disabled>
                  Не указано
                </option>
              )}
              {PAYMENT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </PaymentSelect>
            {isPaying && entry.sitePayment ? (
              <FieldNote>
                Оплата на сайте началась {formatDateTime(entry.sitePayment.atIso)} и ждёт
                подтверждения банка.
              </FieldNote>
            ) : (
              entry.payUrl && (
                <>
                  <CopyField label="Ссылка на оплату" value={entry.payUrl} />
                  <FieldNote>
                    Ссылка на оплату через сайт
                    {entry.payPrice ? `: ${entry.payPrice} (${entry.offerLabel})` : ""}.
                    Работает, пока стоит «Оплатит позже».
                  </FieldNote>
                </>
              )
            )}
          </>
        )}

        {entry.accesses.length > 0 && <BlockLabel>Доступы</BlockLabel>}
        {entry.accesses.map((access) => (
          <AccessLine access={access} key={access.accessKey} />
        ))}

        {entry.pageUrl && entry.canResendInvite && (
          <CopyField label="Ссылка на страницу проверки" value={entry.pageUrl} />
        )}

        {!isLegacy && (
          <Actions>
            <div>
              {!entry.revoked && entry.canResendLinks && (
                <AdminButton
                  size="sm"
                  icon={<Link2 aria-hidden />}
                  disabled={busy}
                  onClick={onResendLinks}
                >
                  Отправить ссылки ещё раз
                </AdminButton>
              )}
              {!entry.revoked && entry.canResendInvite && (
                <AdminButton
                  size="sm"
                  icon={<Mail aria-hidden />}
                  disabled={busy}
                  onClick={onResend}
                >
                  Отправить письмо ещё раз
                </AdminButton>
              )}
              {!entry.revoked && entry.canRecheck && (
                <AdminButton
                  size="sm"
                  icon={<ScanSearch aria-hidden />}
                  disabled={busy}
                  onClick={onRecheck}
                >
                  Проверить в Telegram
                </AdminButton>
              )}
            </div>
            <div>
              {entry.revocable && (
                <AdminButton
                  size="sm"
                  variant="ghost"
                  icon={<Undo2 aria-hidden />}
                  disabled={busy}
                  onClick={onRevoke}
                >
                  Отозвать
                </AdminButton>
              )}
              {entry.archived !== "auto" && (
                <AdminButton
                  size="sm"
                  variant="ghost"
                  icon={
                    entry.archived ? (
                      <ArchiveRestore aria-hidden />
                    ) : (
                      <Archive aria-hidden />
                    )
                  }
                  disabled={busy}
                  onClick={() => onArchive(!entry.archived)}
                >
                  {entry.archived ? "Вернуть в журнал" : "Убрать из журнала"}
                </AdminButton>
              )}
            </div>
          </Actions>
        )}
      </Stack>
    </Disclosure>
  );
};
