import styled from "styled-components";

import { FactGrid } from "../ui/forms";

/* «Клиенты»: the list, its filters and the person's card (mockups approved 2026-12-12). */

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

  p {
    margin: 0;
    color: var(--a-ink-2);
    font-size: var(--a-text-sm);
  }

  select {
    width: auto;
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

  > button {
    display: grid;
    gap: 6px;
    min-width: 0;
    padding: 12px 14px;
    border: 1px solid var(--a-border);
    border-radius: var(--a-radius);
    background: var(--a-surface);
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  > button:hover {
    background: var(--a-surface-sunken);
  }

  > button:focus-visible {
    outline: none;
    box-shadow: var(--a-focus);
  }

  strong {
    font-weight: 600;
    overflow-wrap: anywhere;
  }
`;

export const CardLines = styled.span`
  display: grid;
  gap: 1px;
  color: var(--a-ink-2);
  font-size: var(--a-text-sm);
  overflow-wrap: anywhere;

  [data-summary] {
    color: var(--a-ink);
  }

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

export const PlainHandle = styled.span`
  white-space: nowrap;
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

export const PlainList = styled.ul`
  display: grid;
  gap: 4px;
  margin: 0;
  padding-left: 18px;
  font-size: var(--a-text-sm);
`;
