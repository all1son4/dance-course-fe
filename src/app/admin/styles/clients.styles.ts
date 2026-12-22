import { LoaderCircle } from "lucide-react";
import styled, { keyframes } from "styled-components";

import { visuallyHidden } from "@/styles/mixins/a11y";

import { IconButton, Stack } from "../ui/primitives";
import { DataTable } from "../ui/table";

/* «Клиенты»: the list, its filters and the person's card. */

const cameBack = keyframes`
  from {
    background-color: var(--a-accent-soft);
  }
`;
const spin = keyframes`
  to {
    transform: rotate(360deg);
  }
`;
const appear = keyframes`
  to {
    opacity: 1;
  }
`;
const vanish = keyframes`
  to {
    opacity: 0;
  }
`;

const lastSeenEdge = "inset 3px 0 0 var(--a-accent)";

/**
 * The lists' root. The person seen last keeps a thin wine edge until the next card;
 * back from their card, the row also glows once, so the eye finds it.
 */
export const ClientsRoot = styled(Stack)`
  tr[data-last-seen] > td:first-child,
  article[data-last-seen] {
    box-shadow: ${lastSeenEdge};
  }

  /* Narrow, a shared table's row is a card of its own: the edge goes on the card. */
  @container admin-content (max-width: 900px) {
    ${DataTable} tr[data-last-seen] {
      box-shadow: ${lastSeenEdge};
    }

    ${DataTable} tr[data-last-seen] > td:first-child {
      box-shadow: none;
    }
  }

  [data-came-back] {
    animation: ${cameBack} 1.8s ease-out;
  }

  @media (prefers-reduced-motion: reduce) {
    [data-came-back] {
      animation: none;
    }
  }
`;

/**
 * A card that takes a moment: nothing changes at first, and only a wait longer than
 * 0.3 s shows a small ring where the click was.
 */
export const PendingRing = styled(LoaderCircle)`
  flex-shrink: 0;
  width: 14px;
  height: 14px;
  color: var(--a-ink-3);
  opacity: 0;
  animation:
    ${appear} 0s linear 300ms forwards,
    ${spin} 900ms linear infinite;

  @media (prefers-reduced-motion: reduce) {
    animation: ${appear} 0s linear 300ms forwards;
  }
`;

/** The name and, while its card is on the way, the ring after it. */
export const NameLine = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
`;

/** An arrow whose card is on the way gives its place to the ring after the same wait. */
export const StepButton = styled(IconButton)`
  > svg {
    grid-area: 1 / 1;
  }

  &[data-pending] > svg:first-child {
    animation: ${vanish} 0s linear 300ms forwards;
  }
`;

/** «37 из 199» between the card's arrows, as wide as its longest value, so they never move. */
export const StepCount = styled.span<{ $digits: number }>`
  min-width: ${({ $digits }) => $digits * 2 + 3}ch;
  color: var(--a-ink-2);
  font-size: var(--a-text-sm);
  text-align: center;
`;

/** The arrows in the card's head; a phone has them at the bottom instead. */
export const StepsInline = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;

  @media (max-width: 640px) {
    display: none;
  }
`;

/** On a phone the arrows stay under the thumb at the bottom of the screen. */
export const StepsDock = styled.div`
  display: none;

  @media (max-width: 640px) {
    position: sticky;
    bottom: max(12px, env(safe-area-inset-bottom));
    z-index: 20;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 4px;
    border: 1px solid var(--a-border);
    border-radius: var(--a-radius-pill);
    background: var(--a-surface);
    box-shadow:
      0 6px 20px rgba(0, 0, 0, 0.08),
      0 1px 3px rgba(0, 0, 0, 0.06);
  }
`;

/**
 * The row over a card: back to the list, the arrows, and the person's name once it has
 * scrolled away. It stays on top while the card scrolls (under the top bar on a phone,
 * where the window scrolls).
 */
export const CardBar = styled.div`
  position: sticky;
  top: 0;
  z-index: 15;
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 14px;
  margin: -10px -14px 0;
  padding: 10px 14px;
  border-bottom: 1px solid transparent;
  background: var(--a-canvas);
  transition: border-color var(--a-motion) var(--a-ease);

  > strong {
    min-width: 0;
    overflow: hidden;
    color: var(--a-ink);
    font-size: var(--a-text-md);
    font-weight: 700;
    white-space: nowrap;
    text-overflow: ellipsis;
    opacity: 0;
    transition: opacity var(--a-motion) var(--a-ease);
  }

  &[data-named] {
    border-bottom-color: var(--a-border);
  }

  &[data-named] > strong {
    opacity: 1;
  }

  @media (max-width: 1023px) {
    top: var(--a-topbar-height);
  }

  @media (prefers-reduced-motion: reduce) {
    &,
    > strong {
      transition: none;
    }
  }
`;

/** Read out to a screen reader when the arrows bring another person. */
export const SpokenNote = styled.span`
  ${visuallyHidden}
`;

/** Search, then «Кто», product, country and mark; on a phone the four hide behind «Фильтры». */
export const ClientsToolbar = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 2fr) repeat(4, minmax(0, 1fr));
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

  @container admin-content (max-width: 1000px) {
    grid-template-columns: repeat(4, minmax(0, 1fr));

    > div[data-search] {
      grid-column: 1 / -1;
    }
  }

  @container admin-content (max-width: 700px) {
    grid-template-columns: repeat(2, minmax(0, 1fr));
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

/**
 * The name is the card's link: a plain click opens it here, Cmd or the middle button in
 * a new tab. The whole row opens it too, for a mouse.
 */
export const NameLink = styled.a`
  color: var(--a-ink);
  font-size: var(--a-text);
  font-weight: 600;
  text-decoration: none;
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
