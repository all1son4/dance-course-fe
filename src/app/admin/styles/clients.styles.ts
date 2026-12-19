import styled, { keyframes } from "styled-components";

import { FactGrid } from "../ui/forms";
import { Stack } from "../ui/primitives";

/* «Клиенты»: the list, its filters and the person's card. */

const cameBack = keyframes`
  from {
    background-color: var(--a-accent-soft);
  }
`;

/** The lists' root: back from a card, that person's row glows once, so the eye finds it. */
export const ClientsRoot = styled(Stack)`
  [data-came-back] {
    animation: ${cameBack} 1.8s ease-out;
  }

  @media (prefers-reduced-motion: reduce) {
    [data-came-back] {
      animation: none;
    }
  }
`;

/** «37 из 199» between the card's arrows, as wide as its longest value, so they never move. */
export const StepCount = styled.span<{ $digits: number }>`
  min-width: ${({ $digits }) => $digits * 2 + 3}ch;
  color: var(--a-ink-2);
  font-size: var(--a-text-sm);
  text-align: center;
`;

/** Search, then «Кто», product and country; on a phone the three hide behind «Фильтры». */
export const ClientsToolbar = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 2fr) repeat(3, minmax(0, 1fr));
  gap: 8px;

  > div[data-search] {
    position: relative;

    svg {
      position: absolute;
      top: 50%;
      left: 12px;
      width: 16px;
      height: 16px;
      color: var(--a-ink-3);
      transform: translateY(-50%);
      pointer-events: none;
    }

    input {
      padding-left: 36px;
    }
  }

  > button[data-filters] {
    display: none;
  }

  @container admin-content (max-width: 900px) {
    grid-template-columns: repeat(3, minmax(0, 1fr));

    > div[data-search] {
      grid-column: 1 / -1;
    }
  }

  @container admin-content (max-width: 520px) {
    grid-template-columns: minmax(0, 1fr) auto;

    > div[data-search] {
      grid-column: 1;
    }

    > button[data-filters] {
      display: inline-flex;
    }

    > select {
      grid-column: 1 / -1;
    }

    &:not([data-open]) > select {
      display: none;
    }
  }
`;

export const ListHead = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 16px;

  /* A block, not a <p>: the order's menu opens inside it. */
  [data-line] {
    color: var(--a-ink-2);
    font-size: var(--a-text-sm);
  }
`;

/* The list stays a table down to 700px (the shared DataTable turns into cards at 900px). */
export const ClientsTable = styled.table`
  width: 100%;
  border-collapse: separate;
  border-spacing: 0;
  border: 1px solid var(--a-border);
  border-radius: var(--a-radius);
  overflow: hidden;

  @container admin-content (max-width: 700px) {
    display: none;
  }

  th {
    padding: 10px 12px;
    border-bottom: 1px solid var(--a-border);
    background: var(--a-surface-sunken);
    color: var(--a-ink-2);
    font-size: var(--a-text-xs);
    font-weight: 600;
    text-align: left;
    white-space: nowrap;
  }

  td {
    padding: 11px 12px;
    border-bottom: 1px solid var(--a-border);
    color: var(--a-ink-2);
    font-size: var(--a-text-sm);
    vertical-align: top;
    overflow-wrap: anywhere;
  }

  tbody tr {
    cursor: pointer;
  }

  tbody tr:last-child td {
    border-bottom: 0;
  }

  tbody tr:hover td {
    background: var(--a-surface-sunken);
  }
`;

/** The name opens the card; the whole row does too, for a mouse. */
export const NameButton = styled.button`
  padding: 0;
  border: 0;
  background: none;
  color: var(--a-ink);
  font: inherit;
  font-size: var(--a-text);
  font-weight: 600;
  text-align: left;
  cursor: pointer;

  &:focus-visible {
    outline: none;
    border-radius: 4px;
    box-shadow: var(--a-focus);
  }
`;

export const ClientCards = styled.div`
  display: none;
  gap: 8px;

  @container admin-content (max-width: 700px) {
    display: grid;
  }

  > article {
    display: grid;
    gap: 6px;
    min-width: 0;
    padding: 12px 14px;
    border: 1px solid var(--a-border);
    border-radius: var(--a-radius);
    background: var(--a-surface);
    cursor: pointer;
  }

  > article:hover {
    background: var(--a-surface-sunken);
  }

  strong {
    font-weight: 600;
    overflow-wrap: anywhere;
  }

  /* The name, and the country quietly on the right. */
  [data-head] {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
  }

  [data-head] small {
    flex-shrink: 0;
    color: var(--a-ink-3);
    font-size: var(--a-text-xs);
  }
`;

/** What and when in small grey, then the thing itself. */
export const HighlightLines = styled.span`
  display: grid;
  gap: 1px;
  min-width: 0;

  small {
    color: var(--a-ink-3);
    font-size: var(--a-text-xs);
  }

  span {
    color: var(--a-ink);
    font-size: var(--a-text-sm);
    overflow-wrap: anywhere;
  }
`;

export const CardLines = styled.span`
  display: grid;
  gap: 1px;
  color: var(--a-ink-2);
  font-size: var(--a-text-sm);
  overflow-wrap: anywhere;

  small {
    color: var(--a-ink-3);
    font-size: var(--a-text-xs);
  }
`;

export const Handles = styled.span<{ $inline?: boolean }>`
  display: ${({ $inline }) => ($inline ? "flex" : "grid")};
  flex-wrap: wrap;
  gap: 2px 14px;
`;

/**
 * An email or handle that copies on a click: plain text, the hand and a quiet
 * underline on hover, and its own small «Скопировать» tip that shows at once
 * (the browser's title tip waits about a second and cannot be hurried).
 */
export const CopyTarget = styled.span`
  position: relative;
  width: fit-content;
  max-width: 100%;
  border-radius: 4px;
  cursor: pointer;
  overflow-wrap: anywhere;
  text-decoration: underline;
  text-decoration-color: transparent;
  text-underline-offset: 3px;
  transition: text-decoration-color var(--a-motion-fast) var(--a-ease);

  &::after {
    content: "Скопировать";
    position: absolute;
    z-index: 5;
    bottom: calc(100% + 6px);
    left: 0;
    padding: 4px 8px;
    border-radius: 6px;
    background: var(--a-ink);
    color: var(--a-on-accent);
    font-size: var(--a-text-xs);
    font-weight: 600;
    line-height: 1.3;
    white-space: nowrap;
    opacity: 0;
    transform: translateY(2px);
    pointer-events: none;
    transition:
      opacity var(--a-motion-fast) var(--a-ease),
      transform var(--a-motion-fast) var(--a-ease);
  }

  &:hover {
    text-decoration-color: var(--a-border-strong);
  }

  &:hover::after,
  &:focus-visible::after {
    opacity: 1;
    transform: none;
    transition-delay: 120ms;
  }

  &:focus-visible {
    outline: none;
    box-shadow: var(--a-focus);
  }

  /* No hover on a touch screen: a tap copies, the toast says so. */
  @media (hover: none) {
    &::after {
      display: none;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    &::after {
      transition: none;
    }
  }
`;

/** Wider tiles than usual, and the email takes two: a long address stays on one line. */
export const PersonFacts = styled(FactGrid)`
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 140px), 1fr));

  > div:first-child {
    grid-column: span 2;
  }

  dd small {
    display: block;
    color: var(--a-ink-2);
    font-size: var(--a-text-sm);
    font-weight: 400;
  }
`;

/** A form's answer, or the line left of it: one per answer, newest first. */
export const FormHistory = styled.ol`
  display: grid;
  gap: 10px;
  margin: 0;
  padding: 0;
  list-style: none;

  li {
    display: grid;
    gap: 1px;
    padding-left: 14px;
    border-left: 2px solid var(--a-border-strong);
    font-size: var(--a-text-sm);
  }

  li[data-removed] {
    border-left-style: dashed;
  }

  strong {
    font-weight: 600;
  }

  small {
    color: var(--a-ink-3);
    font-size: var(--a-text-xs);
  }
`;

/**
 * The card's other values for one field: the card's own value on top, each other value
 * with where and when it came from, and two icons at the end of its row. The icons keep
 * their column, so long values wrap, never shift.
 */
export const ChoiceGroups = styled.div`
  display: grid;
  gap: 12px;
  margin-top: 8px;
  font-size: var(--a-text-sm);
`;

export const ChoiceHead = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 2px 8px;
  overflow-wrap: anywhere;

  > b {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-weight: 600;
  }
`;

export const ChoiceRow = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
  padding-left: 12px;
  border-left: 2px solid var(--a-border);
  overflow-wrap: anywhere;

  small {
    display: block;
    color: var(--a-ink-3);
    font-size: var(--a-text-xs);
  }
`;

export const ChoiceActions = styled.span`
  display: inline-flex;
  gap: 2px;
`;

export const PlainList = styled.ul`
  display: grid;
  gap: 4px;
  margin: 0;
  padding-left: 18px;
  font-size: var(--a-text-sm);
`;

/** The order inside the sentence over the list: a word that opens a small menu. */
export const SortRoot = styled.span`
  position: relative;
  display: inline-block;
`;

export const SortTrigger = styled.button`
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--a-ink);
  font: inherit;
  font-weight: 600;
  text-decoration: underline;
  text-decoration-color: var(--a-border-strong);
  text-underline-offset: 3px;
  cursor: pointer;

  svg {
    width: 15px;
    height: 15px;
    transition: transform var(--a-motion-fast) var(--a-ease);
  }

  &[aria-expanded="true"] svg {
    transform: rotate(180deg);
  }

  &:hover {
    text-decoration-color: var(--a-ink);
  }

  &:focus-visible {
    outline: none;
    border-radius: 4px;
    box-shadow: var(--a-focus);
  }
`;

export const SortList = styled.div`
  position: absolute;
  z-index: 20;
  top: calc(100% + 6px);
  left: 0;
  display: grid;
  min-width: 200px;
  padding: 6px;
  border: 1px solid var(--a-border);
  border-radius: var(--a-radius);
  background: var(--a-surface);
  box-shadow: var(--a-shadow-lg);

  button {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 36px;
    padding: 0 10px;
    border: 0;
    border-radius: var(--a-radius-sm);
    background: none;
    color: var(--a-ink);
    font: inherit;
    font-size: var(--a-text-sm);
    text-align: left;
    white-space: nowrap;
    cursor: pointer;
  }

  button:hover,
  button:focus-visible {
    outline: none;
    background: var(--a-surface-hover);
  }

  svg {
    width: 15px;
    height: 15px;
    visibility: hidden;
  }

  [aria-checked="true"] {
    font-weight: 600;
  }

  [aria-checked="true"] svg {
    visibility: visible;
  }

  @media (max-width: 640px) {
    button {
      min-height: 44px;
    }
  }
`;
