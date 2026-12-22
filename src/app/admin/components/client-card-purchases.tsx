"use client";

import { ChevronDown } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import styled from "styled-components";

import type { PersonCard } from "@/db/person-data";
import { plural } from "@/lib/plural";
import { gridRowReveal } from "@/styles/mixins/motion";

import { formatDate } from "../lib/admin.utils";
import { Panel } from "../ui/primitives";

/*
 * «Покупки» in a person's card, as quiet rows instead of a table: the day, what was
 * bought (it opens the purchase in «Покупки»), the amount and the invoice. The newest
 * three stay open, the rest fold; a payment that did not go through is a grey row.
 */

const OPEN_PURCHASES = 3;

type Purchase = PersonCard["purchases"][number];

const Rows = styled.ul`
  container: purchase-rows / inline-size;
  display: grid;
  margin: 0;
  padding: 0;
  list-style: none;

  li {
    display: grid;
    grid-template-columns: 124px minmax(0, 1fr) auto 150px;
    grid-template-areas: "date title amount invoice";
    align-items: baseline;
    gap: 2px 16px;
    padding: 10px 0;
    border-top: 1px solid var(--a-border);
    font-size: var(--a-text);
  }

  li:first-child {
    padding-top: 2px;
    border-top: 0;
  }

  time {
    grid-area: date;
    color: var(--a-ink-2);
    font-size: var(--a-text-sm);
  }

  [data-title] {
    grid-area: title;
    min-width: 0;
    color: var(--a-ink);
    font-weight: 600;
    overflow-wrap: anywhere;
  }

  [data-title] small {
    display: block;
    color: var(--a-ink-3);
    font-size: var(--a-text-xs);
    font-weight: 400;
  }

  [data-title] small[data-failed] {
    color: var(--a-danger);
  }

  [data-amount] {
    grid-area: amount;
    color: var(--a-ink);
    font-variant-numeric: tabular-nums;
    text-align: right;
    white-space: nowrap;
  }

  [data-invoice] {
    grid-area: invoice;
    display: inline-flex;
    align-items: center;
    justify-content: flex-end;
    gap: 4px;
    color: var(--a-ink-3);
    font-size: var(--a-text-xs);
    white-space: nowrap;
  }

  li[data-failed] [data-title],
  li[data-failed] [data-amount] {
    color: var(--a-ink-3);
    font-weight: 400;
  }

  @container purchase-rows (max-width: 520px) {
    li {
      grid-template-columns: minmax(0, 1fr) auto;
      grid-template-areas:
        "title amount"
        "date invoice";
    }
  }
`;

/* What was bought reads as text; the underline comes with the pointer. */
const TitleLink = styled.a`
  color: inherit;
  text-decoration: underline;
  text-decoration-color: transparent;
  text-underline-offset: 3px;
  transition: text-decoration-color var(--a-motion-fast) var(--a-ease);

  &:hover {
    text-decoration-color: var(--a-ink-3);
  }

  &:focus-visible {
    outline: none;
    border-radius: 4px;
    box-shadow: var(--a-focus);
  }

  @media (hover: none) {
    text-decoration-color: var(--a-border-strong);
  }
`;

const FoldButton = styled.button`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 32px;
  margin: 4px 0 0 -10px;
  padding: 0 10px;
  border: 0;
  border-radius: var(--a-radius-pill);
  background: none;
  color: var(--a-ink);
  font: inherit;
  font-size: var(--a-text-sm);
  font-weight: 600;
  cursor: pointer;

  &:hover {
    background: var(--a-surface-hover);
  }

  &:focus-visible {
    outline: none;
    box-shadow: var(--a-focus);
  }

  svg {
    width: 16px;
    height: 16px;
    color: var(--a-ink-2);
    transition: transform var(--a-motion-fast) var(--a-ease);
  }

  &[aria-expanded="true"] svg {
    transform: rotate(180deg);
  }

  @media (max-width: 640px) {
    min-height: 44px;
  }
`;

const Rest = styled.div<{ $open: boolean }>`
  ${({ $open }) => gridRowReveal($open)}

  ul {
    border-top: 1px solid var(--a-border);
  }
`;

/** The day without the «г.» tail. */
const day = (iso: string) => formatDate(iso).replace(/\s*г\.$/u, "");

const Row = ({
  invoice,
  onOpen,
  purchase,
}: {
  invoice?: (purchase: Purchase) => ReactNode;
  onOpen: (paymentIntentId: string) => void;
  purchase: Purchase;
}) => (
  <li data-failed={!purchase.paid || undefined}>
    <time dateTime={purchase.atIso}>{day(purchase.atIso)}</time>
    <span data-title>
      <TitleLink
        href={`?view=purchases&q=${encodeURIComponent(purchase.paymentIntentId)}`}
        title="Открыть в «Покупках»"
        onClick={(event) => {
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) {
            return;
          }
          event.preventDefault();
          onOpen(purchase.paymentIntentId);
        }}
      >
        {purchase.title}
      </TitleLink>
      {!purchase.paid && <small data-failed>Оплата не прошла</small>}
      {purchase.label && <small>{purchase.label}</small>}
    </span>
    <span data-amount>{purchase.amountLabel}</span>
    <span data-invoice>
      {purchase.invoiceNumber
        ? (invoice?.(purchase) ?? purchase.invoiceNumber)
        : "Без инвойса"}
    </span>
  </li>
);

export const PurchaseRows = ({
  invoice,
  onOpen,
  purchases,
}: {
  /** What stands for an invoice number: the number, or the number with its button. */
  invoice?: (purchase: Purchase) => ReactNode;
  onOpen: (paymentIntentId: string) => void;
  purchases: Purchase[];
}) => {
  const [open, setOpen] = useState(false);
  const restId = useId();
  if (!purchases.length) return null;
  const first = purchases.slice(0, OPEN_PURCHASES);
  const rest = purchases.slice(OPEN_PURCHASES);
  const row = (purchase: Purchase) => (
    <Row key={purchase.id} invoice={invoice} onOpen={onOpen} purchase={purchase} />
  );
  return (
    <Panel title="Покупки">
      <Rows aria-label="Покупки человека">{first.map(row)}</Rows>
      {rest.length > 0 && (
        <>
          <Rest $open={open} id={restId} inert={!open || undefined}>
            <div>
              <Rows aria-label="Более ранние покупки">{rest.map(row)}</Rows>
            </div>
          </Rest>
          <FoldButton
            type="button"
            aria-expanded={open}
            aria-controls={restId}
            onClick={() => setOpen(!open)}
          >
            {open
              ? "Свернуть"
              : `Ещё ${rest.length} ${plural(rest.length, "покупка", "покупки", "покупок")}`}
            <ChevronDown aria-hidden />
          </FoldButton>
        </>
      )}
    </Panel>
  );
};
