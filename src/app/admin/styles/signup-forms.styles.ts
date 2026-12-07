import styled from "styled-components";

import { hitArea } from "@/styles/mixins/hitArea";

import { focusVisible, IconButton } from "../ui/primitives";

/*
 * «Формы записи» (mockups AdminList / AdminEditor / AdminAnswers / AdminMobile,
 * owner-approved 2026-11-29). Buttons tell their job apart by tone: one wine
 * primary per screen, «Ответы» soft wine with its count, open green, close amber,
 * a new round blue, a filter a dashed toggle. The answers table paints a whole
 * row softly by its mark (owner, 2026-11-30), like conditional formatting.
 */

/* ---------- Buttons ---------- */

/* ToneButton lives in ui/primitives: every section uses it for state actions. */
export { ToneButton } from "../ui/primitives";

export const CountPill = styled.span`
  display: inline-grid;
  place-items: center;
  min-width: 22px;
  height: 22px;
  margin-right: -6px;
  padding: 0 7px;
  border-radius: var(--a-radius-pill);
  background: var(--a-accent);
  color: var(--a-on-accent);
  font-size: var(--a-text-xs);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
`;

/** A filter that is on or off: dashed when off, filled ink when on. */
export const DashedToggle = styled.button`
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-height: 40px;
  padding: 0 16px;
  border: 1px dashed var(--a-border-strong);
  border-radius: var(--a-radius-pill);
  background: transparent;
  color: var(--a-ink-2);
  font: inherit;
  font-size: var(--a-text);
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
  transition:
    background-color var(--a-motion-fast) var(--a-ease),
    color var(--a-motion-fast) var(--a-ease);
  ${focusVisible}

  svg {
    width: 16px;
    height: 16px;
  }

  &[aria-pressed="true"] {
    border-style: solid;
    border-color: var(--a-ink);
    background: var(--a-ink);
    color: var(--a-on-accent);
  }

  @media (max-width: 640px) {
    min-height: 44px;
  }
`;

/** «Скопировать ссылку» right after the address it copies. */
export const CopyIconButton = styled(IconButton)`
  width: 28px;
  height: 28px;
  margin: -4px 0 -4px 2px;
  vertical-align: middle;

  svg {
    width: 15px;
    height: 15px;
  }

  @media (max-width: 640px) {
    width: 36px;
    height: 36px;
    margin: -8px 0 -8px 0;
  }
`;

export const BackLink = styled.button`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  justify-self: start;
  padding: 4px 8px 4px 2px;
  border: 0;
  border-radius: var(--a-radius-sm);
  background: none;
  color: var(--a-ink-2);
  font: inherit;
  font-size: var(--a-text-sm);
  font-weight: 600;
  cursor: pointer;
  ${focusVisible}

  &:hover {
    color: var(--a-ink);
  }

  svg {
    width: 16px;
    height: 16px;
  }
`;

export const DangerText = styled.button`
  justify-self: start;
  padding: 6px 0;
  border: 0;
  background: none;
  color: var(--a-danger);
  font: inherit;
  font-size: var(--a-text-sm);
  font-weight: 600;
  cursor: pointer;
  ${focusVisible}

  &:hover {
    text-decoration: underline;
    text-underline-offset: 3px;
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
`;

/* ---------- The list ---------- */

export const FormCards = styled.div`
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;

  @container admin-content (max-width: 760px) {
    grid-template-columns: minmax(0, 1fr);
  }
`;

export const FormCard = styled.article`
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
  padding: 20px 22px;
  border: 1px solid var(--a-border);
  border-radius: var(--a-radius-lg);
  background: var(--a-surface);
  box-shadow: var(--a-shadow);

  @media (max-width: 640px) {
    padding: 16px;
    border-radius: var(--a-radius);
  }
`;

/* The state badge sits beside the title while there is room and drops under it
   when the card is narrow, so the title and address are never squeezed. */
export const CardHead = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px 12px;
  min-width: 0;

  > div {
    display: grid;
    flex: 1 1 220px;
    gap: 2px;
    min-width: 0;
  }

  h2 {
    margin: 0;
    font-size: var(--a-text-lg);
    font-weight: 700;
    line-height: 1.3;
    letter-spacing: -0.01em;
    overflow-wrap: anywhere;
  }

  > span {
    flex-shrink: 0;
  }
`;

/* The address in the admin's own type: it is read, not typed into a terminal. */
export const SlugText = styled.span`
  color: var(--a-ink-3);
  font-size: var(--a-text-sm);
  overflow-wrap: anywhere;
`;

/* A round tab's answer count: a quiet number, not a red «needs you» badge. */
export const TabCount = styled.span`
  color: var(--a-ink-3);
  font-variant-numeric: tabular-nums;
`;

export const CardTiles = styled.dl`
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
  margin: 0;

  > div {
    display: grid;
    align-content: start;
    gap: 2px;
    min-width: 0;
    padding: 10px 12px;
    border-radius: 12px;
    background: var(--a-surface-sunken);
  }

  dt {
    color: var(--a-ink-3);
    font-size: var(--a-text-xs);
  }

  /* A round name breaks between words only («Ноябрь / 2026»), never inside one. */
  dd {
    margin: 0;
    font-size: 20px;
    font-weight: 700;
    line-height: 1.2;
    font-variant-numeric: tabular-nums;
    overflow-wrap: break-word;

    @container admin-content (max-width: 480px) {
      font-size: 17px;
    }
  }

  dd small {
    color: var(--a-ink-3);
    font-size: var(--a-text-sm);
    font-weight: 400;
  }
`;

export const BindingLine = styled.p`
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin: 0;
  color: var(--a-ink-2);
  font-size: var(--a-text-sm);

  svg {
    width: 16px;
    height: 16px;
    flex-shrink: 0;
    margin-top: 2px;
  }
`;

export const Actions = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: auto;
`;

/* ---------- The editor ---------- */

export const EditorHeader = styled.header`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px 16px;

  > div:first-child {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 12px;
    min-width: 0;
  }

  h1 {
    margin: 0;
    font-size: var(--a-text-2xl);
    font-weight: 700;
    line-height: 1.15;
    letter-spacing: -0.02em;
    overflow-wrap: anywhere;

    @media (max-width: 640px) {
      font-size: var(--a-text-xl);
    }
  }
`;

/** Settings on the left, the round's state on the right; on narrow screens the state comes first. */
export const EditorGrid = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(300px, 390px);
  /* The settings span both rows; «Новый набор» sits right under «Запись». */
  grid-template-rows: auto 1fr;
  grid-template-areas:
    "main aside"
    "main later";
  align-items: start;
  gap: 20px;

  > [data-area="main"] {
    grid-area: main;
  }

  > [data-area="aside"] {
    grid-area: aside;
  }

  > [data-area="later"] {
    grid-area: later;
  }

  @container admin-content (max-width: 980px) {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: none;
    grid-template-areas:
      "aside"
      "main"
      "later";
  }
`;

/* Only on one column, where the header's «Сохранить» scrolls out of reach. */
export const StickySave = styled.div`
  display: none;

  @container admin-content (max-width: 980px) {
    position: sticky;
    bottom: calc(12px + env(safe-area-inset-bottom));
    z-index: 5;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 10px 10px 16px;
    border: 1px solid var(--a-border);
    border-radius: 16px;
    background: var(--a-surface);
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.12);
    font-size: var(--a-text-sm);
    color: var(--a-ink-2);
  }
`;

export const SlugField = styled.div`
  display: flex;
  align-items: stretch;
  min-width: 0;

  > span {
    display: flex;
    align-items: center;
    flex-shrink: 0;
    padding: 0 10px 0 12px;
    border: 1px solid var(--a-border-strong);
    border-right: 0;
    border-radius: var(--a-radius-sm) 0 0 var(--a-radius-sm);
    background: var(--a-surface-sunken);
    color: var(--a-ink-3);
    font-size: var(--a-text-sm);
    white-space: nowrap;
  }

  > input {
    border-top-left-radius: 0;
    border-bottom-left-radius: 0;
    min-width: 0;
  }

  @container admin-content (max-width: 420px) {
    > span {
      display: none;
    }

    > input {
      border-radius: var(--a-radius-sm);
    }
  }
`;

export const InlineRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 10px;

  > input {
    width: auto;
    flex: 0 1 220px;
  }

  > input[type="number"] {
    flex-basis: 110px;
  }

  > small {
    color: var(--a-ink-2);
    font-size: var(--a-text-sm);
  }
`;

export const Chips = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
`;

export const FieldChip = styled.span<{ $ink?: string; $fill?: string }>`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 32px;
  padding: 0 12px;
  border-radius: var(--a-radius-pill);
  background: ${({ $fill }) => $fill ?? "var(--a-surface-sunken)"};
  color: ${({ $ink }) => $ink ?? "var(--a-ink-2)"};
  font-size: var(--a-text-sm);
  font-weight: 600;

  svg {
    width: 14px;
    height: 14px;
  }

  button {
    position: relative;
    display: inline-grid;
    place-items: center;
    width: 24px;
    height: 24px;
    /* Painted 24px; taps land on a 44px halo. */
    ${hitArea()}
    margin-right: -7px;
    padding: 0;
    border: 0;
    border-radius: var(--a-radius-pill);
    background: transparent;
    color: inherit;
    cursor: pointer;
    ${focusVisible}

    &:hover {
      background: rgba(0, 0, 0, 0.06);
    }
  }
`;

export const SwitchRow = styled.label`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 0;
  border-top: 1px solid var(--a-border);
  font-weight: 600;

  small {
    display: block;
    color: var(--a-ink-3);
    font-size: var(--a-text-xs);
    font-weight: 400;
  }
`;

export const QuestionList = styled.ol`
  display: grid;
  gap: 0;
  margin: 0;
  padding: 0;
  list-style: none;

  > li {
    display: grid;
    grid-template-columns: 150px minmax(0, 1fr) auto;
    align-items: center;
    gap: 4px 12px;
    padding: 10px 0;
    border-top: 1px solid var(--a-border);
  }

  [data-kind] {
    color: var(--a-ink-3);
    font-size: var(--a-text-xs);
    font-weight: 600;
  }

  strong {
    display: block;
    font-weight: 600;
    overflow-wrap: anywhere;

    /* «обязательный» sits after the question as its own mark, not a «·» tail. */
    > * {
      margin-left: 8px;
      vertical-align: 1px;
    }
  }

  small {
    display: block;
    color: var(--a-ink-3);
    font-size: var(--a-text-xs);
    overflow-wrap: anywhere;
  }

  @container admin-content (max-width: 560px) {
    > li {
      grid-template-columns: minmax(0, 1fr) auto;
    }

    [data-kind] {
      grid-column: 1 / -1;
    }
  }
`;

export const OptionRows = styled.div`
  display: grid;
  gap: 8px;

  > div {
    display: flex;
    align-items: center;
    gap: 6px;
  }
`;

/* ---------- The answers ---------- */

export const AnswersToolbar = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;

  > [data-search] {
    position: relative;
    flex: 1 1 260px;
    min-width: 0;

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
`;

/** A tick of one mark: a 20px box with the mark's own ink when on. */
export const MarkBox = styled.label<{ $ink: string }>`
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-height: 28px;
  /* Painted 28px tall; taps land on a 44px halo. */
  ${hitArea()}
  cursor: pointer;
  font-size: var(--a-text-sm);
  font-weight: 600;
  color: var(--a-ink-2);

  /* The real checkbox lies over the whole tick, unseen, so a press lands on it. */
  input {
    position: absolute;
    z-index: 1;
    inset: 0;
    width: 100%;
    height: 100%;
    margin: 0;
    opacity: 0;
    cursor: inherit;
  }

  [data-box] {
    display: grid;
    place-items: center;
    flex-shrink: 0;
    width: 20px;
    height: 20px;
    border: 1.5px solid var(--a-border-control);
    border-radius: 6px;
    background: var(--a-surface);
    color: var(--a-on-accent);
    transition:
      background-color var(--a-motion-fast) var(--a-ease),
      border-color var(--a-motion-fast) var(--a-ease);
  }

  [data-box] svg {
    width: 13px;
    height: 13px;
    opacity: 0;
  }

  input:checked + [data-box] {
    border-color: ${({ $ink }) => $ink};
    background: ${({ $ink }) => $ink};
  }

  input:checked + [data-box] svg {
    opacity: 1;
  }

  input:checked ~ [data-label] {
    color: ${({ $ink }) => $ink};
  }

  input:focus-visible + [data-box] {
    box-shadow: var(--a-focus);
  }

  input:disabled {
    cursor: default;
  }

  [data-label] {
    white-space: nowrap;
  }

  [data-label] small {
    display: block;
    color: var(--a-ink-3);
    font-size: var(--a-text-xs);
    font-weight: 500;
  }
`;

export const TableFrame = styled.div`
  min-width: 0;
  overflow-x: auto;
  border: 1px solid var(--a-border);
  border-radius: var(--a-radius-lg);
  background: var(--a-surface);
  box-shadow: var(--a-shadow);

  @container admin-content (max-width: 900px) {
    display: none;
  }
`;

export const AnswersTable = styled.table`
  width: 100%;
  border-collapse: separate;
  border-spacing: 0;
  font-size: var(--a-text-sm);

  th {
    padding: 10px 12px;
    border-bottom: 1px solid var(--a-border);
    background: var(--a-surface-sunken);
    color: var(--a-ink-3);
    font-size: var(--a-text-xs);
    font-weight: 600;
    text-align: left;
    white-space: nowrap;
  }

  td {
    padding: 12px;
    border-bottom: 1px solid var(--a-border);
    vertical-align: top;
    transition: background-color var(--a-motion-fast) var(--a-ease);
  }

  tbody tr:last-child td {
    border-bottom: 0;
  }

  /* The row's tone (paid green, or its first mark) fills every cell. */
  tbody tr {
    --row-fill: transparent;
  }

  tbody td {
    background: var(--row-fill);
  }

  tbody tr:hover td {
    background-image: linear-gradient(rgba(0, 0, 0, 0.025), rgba(0, 0, 0, 0.025));
  }

  [data-center] {
    text-align: center;
  }

  [data-text] {
    min-width: 140px;
    max-width: 240px;
    color: var(--a-ink);
    overflow-wrap: anywhere;
  }

  [data-when] {
    color: var(--a-ink-3);
    white-space: nowrap;
  }

  /* Wide enough for «вручную» with its date, so a tick never moves the columns. */
  [data-paid] {
    min-width: 116px;
  }
`;

/* Name, Instagram, email and what else is known, one line each: the email lives
   here rather than in a column of its own, so a usual form fits without scrolling. */
export const PersonCell = styled.div`
  display: grid;
  gap: 1px;
  min-width: 210px;

  /* Words break only when one is wider than the column on its own. */
  [data-email] {
    color: var(--a-ink-2);
    font-size: var(--a-text-sm);
    overflow-wrap: break-word;
  }

  strong {
    font-size: var(--a-text);
    font-weight: 600;
    overflow-wrap: break-word;
  }

  a {
    overflow-wrap: break-word;
  }

  small {
    color: var(--a-ink-3);
    font-size: var(--a-text-xs);
    overflow-wrap: anywhere;
  }
`;

export const LangTag = styled.span`
  display: inline-block;
  margin-left: 6px;
  padding: 0 6px;
  border-radius: 6px;
  background: var(--a-surface-sunken);
  color: var(--a-ink-3);
  font-size: var(--a-text-xs);
  font-weight: 600;
  vertical-align: 1px;
`;

export const NoteInput = styled.input`
  width: 100%;
  min-width: 180px;
  height: 32px;
  padding: 0 10px;
  /* A thin edge at rest: on a phone there is no hover to reveal the field. */
  border: 1px solid var(--a-border-strong);
  border-radius: 8px;
  background: transparent;
  color: var(--a-ink);
  font: inherit;
  font-size: var(--a-text-sm);
  transition:
    border-color var(--a-motion-fast) var(--a-ease),
    background-color var(--a-motion-fast) var(--a-ease);

  &::placeholder {
    color: var(--a-ink-3);
  }

  &:hover {
    border-color: var(--a-border-control);
    background: rgba(255, 255, 255, 0.7);
  }

  &:focus-visible {
    outline: none;
    border-color: var(--a-accent);
    background: var(--a-surface);
    box-shadow: var(--a-focus);
  }

  @media (max-width: 640px) {
    height: 40px;
    font-size: 16px;
  }
`;

/** Narrow screens: one card per person instead of a sideways table. */
export const AnswerCards = styled.div`
  display: none;
  gap: 10px;

  @container admin-content (max-width: 900px) {
    display: grid;
  }

  > article {
    --row-fill: transparent;
    display: grid;
    gap: 10px;
    min-width: 0;
    padding: 14px 16px;
    border: 1px solid var(--a-border);
    border-radius: var(--a-radius);
    /* The soft tone lies on white, as in the table, not on the grey canvas. */
    background: linear-gradient(var(--row-fill), var(--row-fill)), var(--a-surface);
  }

  [data-head] {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 10px;
  }

  dl {
    display: grid;
    grid-template-columns: minmax(90px, auto) minmax(0, 1fr);
    gap: 4px 12px;
    margin: 0;
    font-size: var(--a-text-sm);
  }

  dt {
    color: var(--a-ink-3);
  }

  dd {
    margin: 0;
    overflow-wrap: anywhere;
  }

  [data-ticks] {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 16px;
  }
`;

export const RoundLine = styled.p`
  margin: 0;
  color: var(--a-ink-2);
  font-size: var(--a-text-md);

  strong {
    color: var(--a-ink);
  }
`;
