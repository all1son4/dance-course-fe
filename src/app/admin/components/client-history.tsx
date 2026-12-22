"use client";

import {
  CalendarX,
  ChevronDown,
  ClipboardList,
  Gift,
  LogIn,
  Mail,
  MailX,
  MessageCircle,
  Pencil,
  ShoppingBag,
  UserPlus,
  UsersRound,
} from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import styled, { keyframes } from "styled-components";

import {
  HISTORY_CHANNEL_NAMES,
  HISTORY_CHANNELS,
  HISTORY_OPEN_ITEMS,
  HISTORY_TEXT_MAX,
  type HistoryChannel,
  historyDayWords,
  type HistoryEntry,
  type HistoryEntryInput,
  type HistoryEvent,
  historyEventNote,
  historyEventText,
  type HistoryEventType,
  type HistoryItem,
  historySinceWords,
  PERSONAL_DATA_HINT,
} from "@/lib/admin/client-history";
import { plural } from "@/lib/plural";
import { visuallyHidden } from "@/styles/mixins/a11y";
import { gridRowReveal } from "@/styles/mixins/motion";

import type { RepeatEntry } from "../lib/client-list-memory";
import { ConfirmDialog } from "../ui/feedback";
import { Input, Textarea } from "../ui/forms";
import { AdminButton, MailIcon, NetworkIcon, Panel, Row } from "../ui/primitives";

/*
 * «История» in a client's card: a short form for the admin's own entry on top, then one
 * thread of what happened, newest first. Her entries hang on it as rings with the
 * channel's mark; the site's events as small grey beads. The newest few stay open.
 */

const VisuallyHidden = styled.span`
  ${visuallyHidden}
`;

const PlainGlyph = styled.span`
  display: inline-flex;
  margin-right: 0.28em;
  color: var(--a-ink-2);

  svg {
    width: 1.05em;
    height: 1.05em;
  }
`;

/** The channel's mark: the networks and mail in their colours, the rest in grey. */
export const ChannelGlyph = ({ channel }: { channel: HistoryChannel }) => (
  <span aria-hidden style={{ display: "inline-flex" }}>
    {channel === "instagram" || channel === "telegram" ? (
      <NetworkIcon network={channel} />
    ) : channel === "email" ? (
      <MailIcon />
    ) : (
      <PlainGlyph>
        {channel === "in_person" ? (
          <UsersRound strokeWidth={1.8} />
        ) : (
          <MessageCircle strokeWidth={1.8} />
        )}
      </PlainGlyph>
    )}
  </span>
);

const EVENT_ICONS: Record<HistoryEventType, ReactNode> = {
  accessEnd: <CalendarX />,
  added: <UserPlus />,
  chat: <LogIn />,
  form: <ClipboardList />,
  invitation: <Gift />,
  invitationPaid: <Gift />,
  letter: <Mail />,
  purchase: <ShoppingBag />,
  unsubscribe: <MailX />,
};

/* ---------- The form ---------- */

const ComposerBox = styled.div`
  display: grid;
  gap: 10px;
  padding: 12px;
  border-radius: var(--a-radius);
  background: var(--a-surface-sunken);
`;

/* The channels, then the day: when the row is full the day wraps under them. */
const ComposerTop = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
`;

/* One quiet track of marks, the admin's own segmented look; the chosen name beside it. */
const Track = styled.div`
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 3px;
  border-radius: var(--a-radius-pill);
  background: var(--a-surface-hover);
`;

const TrackOption = styled.label<{ $checked: boolean }>`
  position: relative;
  display: grid;
  place-items: center;
  width: 32px;
  height: 28px;
  border-radius: var(--a-radius-pill);
  background: ${({ $checked }) => ($checked ? "var(--a-surface)" : "transparent")};
  box-shadow: ${({ $checked }) => ($checked ? "var(--a-shadow)" : "none")};
  font-size: 14px;
  cursor: pointer;
  transition: background-color var(--a-motion-fast) var(--a-ease);

  /* The marks not chosen step back; a press goes through them to the radio. */
  > span[aria-hidden] {
    pointer-events: none;
    opacity: ${({ $checked }) => ($checked ? 1 : 0.55)};
    filter: ${({ $checked }) => ($checked ? "none" : "grayscale(0.6)")};
    transition: opacity var(--a-motion-fast) var(--a-ease);
  }

  &:hover > span[aria-hidden] {
    opacity: 1;
  }

  /* The marks sit centred: no gap after them here. */
  > span[aria-hidden] svg,
  > span[aria-hidden] > span {
    margin-right: 0;
  }

  input {
    position: absolute;
    inset: 0;
    margin: 0;
    opacity: 0;
    cursor: inherit;
  }

  &:has(input:focus-visible) {
    box-shadow: inset 0 0 0 2px var(--a-accent);
  }

  @media (max-width: 640px) {
    width: 38px;
    height: 34px;
  }
`;

const TrackName = styled.span`
  margin: 0 6px 0 4px;
  color: var(--a-ink-2);
  font-size: var(--a-text-sm);
  font-weight: 600;
`;

const DayField = styled(Input)`
  width: 146px;
  min-height: 32px;
  padding: 0 10px 0 12px;
  border-color: var(--a-border-strong);
  border-radius: var(--a-radius-pill);
  color: var(--a-ink-2);
  font-size: var(--a-text-sm);

  @media (max-width: 640px) {
    min-height: 38px;
    font-size: 16px;
  }
`;

/* One or two lines that grow with the text where the browser can. */
const EntryText = styled(Textarea)`
  min-height: 48px;
  max-height: 200px;
  padding: 12px;
  field-sizing: content;
`;

const ComposerFoot = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 14px;

  small {
    flex: 1 1 260px;
    color: var(--a-ink-3);
    font-size: var(--a-text-xs);
  }
`;

const RepeatLine = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px 14px;
  padding: 10px 12px;
  border: 1px solid var(--a-border);
  border-radius: var(--a-radius-sm);
  background: var(--a-surface);

  > div {
    display: grid;
    gap: 1px;
    min-width: 0;
  }

  small {
    color: var(--a-ink-3);
    font-size: var(--a-text-xs);
  }

  span[data-text] {
    color: var(--a-ink);
    font-size: var(--a-text-sm);
    overflow-wrap: anywhere;
  }
`;

const EntryFields = ({
  draft,
  idPrefix,
  onDraft,
  today,
}: {
  draft: HistoryEntryInput;
  idPrefix: string;
  onDraft: (draft: HistoryEntryInput) => void;
  today: string;
}) => (
  <>
    <ComposerTop>
      <span style={{ display: "inline-flex", alignItems: "center" }}>
        <Track role="radiogroup" aria-label="Канал">
          {HISTORY_CHANNELS.map((channel) => (
            <TrackOption
              key={channel}
              $checked={draft.channel === channel}
              title={HISTORY_CHANNEL_NAMES[channel]}
            >
              <input
                type="radio"
                name={`${idPrefix}-channel`}
                value={channel}
                aria-label={HISTORY_CHANNEL_NAMES[channel]}
                checked={draft.channel === channel}
                onChange={() => onDraft({ ...draft, channel })}
              />
              <ChannelGlyph channel={channel} />
            </TrackOption>
          ))}
        </Track>
        <TrackName aria-hidden>{HISTORY_CHANNEL_NAMES[draft.channel]}</TrackName>
      </span>
      <DayField
        type="date"
        aria-label="Когда"
        min="2020-01-01"
        max={today}
        value={draft.day}
        onChange={(event) => onDraft({ ...draft, day: event.target.value || today })}
      />
    </ComposerTop>
    <EntryText
      aria-label="Что было"
      rows={1}
      maxLength={HISTORY_TEXT_MAX}
      value={draft.text}
      placeholder="Что было: например, позвала на поток 4.0, ждёт ответа"
      onChange={(event) => onDraft({ ...draft, text: event.target.value })}
    />
  </>
);

/* ---------- The thread ---------- */

const DATE_COL = "92px";
const MARK_COL = "28px";
const GAP = "12px";

const Feed = styled.ol`
  position: relative;
  display: grid;
  margin: 0;
  padding: 0;
  list-style: none;

  /* The thread the story hangs on. */
  &::before {
    content: "";
    position: absolute;
    top: 0;
    bottom: 0;
    left: calc(${DATE_COL} + ${GAP} + (${MARK_COL} / 2) - 0.5px);
    width: 1px;
    background: var(--a-border-strong);
  }

  &[data-first]::before {
    top: 22px;
  }

  @container admin-content (max-width: 520px) {
    &::before {
      left: calc((${MARK_COL} / 2) - 0.5px);
    }
  }
`;

const fresh = keyframes`
  from { background: var(--a-accent-soft); }
  to { background: transparent; }
`;

const Item = styled.li`
  position: relative;
  display: grid;
  grid-template-columns: ${DATE_COL} ${MARK_COL} minmax(0, 1fr);
  grid-template-areas: "date mark body";
  column-gap: ${GAP};
  align-items: start;
  padding: 8px 0;

  &[data-kind="event"] {
    padding: 5px 0;
  }

  > time {
    grid-area: date;
    padding-top: 5px;
    color: var(--a-ink-2);
    font-size: var(--a-text-sm);
    line-height: 1.35;
    text-align: right;
  }

  &[data-kind="event"] > time {
    padding-top: 2px;
    color: var(--a-ink-3);
    font-size: var(--a-text-xs);
  }

  @container admin-content (max-width: 520px) {
    grid-template-columns: ${MARK_COL} minmax(0, 1fr);
    grid-template-areas:
      "mark date"
      "mark body";

    > time,
    &[data-kind="event"] > time {
      padding-top: 0;
      text-align: left;
    }
  }
`;

const Mark = styled.span`
  grid-area: mark;
  justify-self: center;
  position: relative;
  z-index: 1;
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border: 1px solid var(--a-border-strong);
  border-radius: 50%;
  background: var(--a-surface);
  font-size: 14px;

  svg,
  span[aria-hidden] > span {
    margin-right: 0;
    vertical-align: 0;
  }
`;

const Bead = styled.span`
  grid-area: mark;
  justify-self: center;
  position: relative;
  z-index: 1;
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  margin-top: 1px;
  border: 1px solid var(--a-border);
  border-radius: 50%;
  background: var(--a-surface-sunken);
  box-shadow: 0 0 0 3px var(--a-surface);
  color: var(--a-ink-3);

  svg {
    width: 11px;
    height: 11px;
  }
`;

const EntryBody = styled.div`
  grid-area: body;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: start;
  gap: 8px;
  min-width: 0;
  margin-left: -8px;
  padding: 3px 8px 4px;
  border-radius: var(--a-radius-sm);

  [data-fresh] > & {
    animation: ${fresh} 1.8s ease-out;
  }

  @media (prefers-reduced-motion: reduce) {
    [data-fresh] > & {
      animation: none;
    }
  }

  p {
    margin: 0;
    color: var(--a-ink);
    font-size: var(--a-text);
    line-height: 1.45;
    overflow-wrap: anywhere;
    white-space: pre-line;
  }
`;

/* Shown on hover or focus where there is a mouse; always on a touch screen. */
const EditButton = styled.button`
  position: relative;
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  margin: -3px -4px 0 0;
  padding: 0;
  border: 0;
  border-radius: var(--a-radius-pill);
  background: none;
  color: var(--a-ink-3);
  cursor: pointer;
  opacity: 0;
  transition: opacity var(--a-motion-fast) var(--a-ease);

  svg {
    width: 15px;
    height: 15px;
  }

  li:hover &,
  &:focus-visible {
    opacity: 1;
  }

  &:hover {
    background: var(--a-surface-hover);
    color: var(--a-ink);
  }

  &:focus-visible {
    outline: none;
    box-shadow: var(--a-focus);
  }

  @media (hover: none) {
    opacity: 1;
    width: 44px;
    height: 44px;
    margin: -10px -12px -10px 0;
  }
`;

const EventBody = styled.div`
  grid-area: body;
  min-width: 0;
  padding-top: 1px;
  color: var(--a-ink-2);
  font-size: var(--a-text-sm);
  line-height: 1.4;
  overflow-wrap: anywhere;

  small {
    display: block;
    color: var(--a-ink-3);
    font-size: var(--a-text-xs);
  }
`;

/* An event with its own place reads as text; the underline comes with the pointer. */
const EventLink = styled.button`
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  text-align: left;
  text-decoration: underline;
  text-decoration-color: transparent;
  text-underline-offset: 3px;
  cursor: pointer;
  transition: text-decoration-color var(--a-motion-fast) var(--a-ease);

  &:hover {
    color: var(--a-ink);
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

/* Changing an entry takes the whole width of the thread, its day included. */
const EditBox = styled(ComposerBox)`
  grid-column: 1 / -1;
  grid-row: 1;
  position: relative;
  z-index: 2;
  margin: 2px 0;
  box-shadow: 0 0 0 1px var(--a-border-strong);

  @container admin-content (max-width: 520px) {
    grid-row: 1 / span 2;
  }
`;

const DangerText = styled.button`
  padding: 0;
  border: 0;
  background: none;
  color: var(--a-danger);
  font: inherit;
  font-size: var(--a-text-sm);
  font-weight: 600;
  cursor: pointer;

  &:hover {
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  &:focus-visible {
    outline: none;
    border-radius: 4px;
    box-shadow: var(--a-focus);
  }
`;

const FoldRow = styled.div`
  display: grid;
  grid-template-columns: ${DATE_COL} ${MARK_COL} minmax(0, 1fr);
  column-gap: ${GAP};
  align-items: center;
  min-height: 40px;

  /* Folded: the thread goes on in dashes to the button. */
  > i {
    grid-column: 2;
    justify-self: center;
    align-self: stretch;
    width: 0;
    border-left: 1px dashed var(--a-border-strong);
  }

  &[data-open] > i {
    visibility: hidden;
  }

  > button {
    grid-column: 3;
    justify-self: start;
  }

  @container admin-content (max-width: 520px) {
    grid-template-columns: ${MARK_COL} minmax(0, 1fr);

    > i {
      grid-column: 1;
    }

    > button {
      grid-column: 2;
    }
  }
`;

const FoldButton = styled.button`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 32px;
  margin-left: -10px;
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
`;

export type AnswerRef = NonNullable<HistoryEvent["answerRef"]>;

type EventLinks = {
  onOpenAnswer?: (ref: AnswerRef) => void;
  onOpenPurchase?: (paymentIntentId: string) => void;
};

const EventView = ({
  event,
  links,
  today,
}: {
  event: HistoryEvent;
  links: EventLinks;
  today: string;
}) => {
  const text = historyEventText(event);
  const note = historyEventNote(event, today);
  const open =
    event.purchaseRef && links.onOpenPurchase
      ? () => links.onOpenPurchase!(event.purchaseRef!)
      : event.answerRef && links.onOpenAnswer
        ? () => links.onOpenAnswer!(event.answerRef!)
        : null;
  return (
    <Item data-kind="event">
      <time dateTime={event.day}>{historyDayWords(event.day, today)}</time>
      <Bead aria-hidden>{EVENT_ICONS[event.type]}</Bead>
      <EventBody>
        {open ? (
          <EventLink type="button" onClick={open}>
            {text}
          </EventLink>
        ) : (
          text
        )}
        {note && <small>{note}</small>}
      </EventBody>
    </Item>
  );
};

const EntryView = ({
  busy,
  entry,
  fresh: isFresh,
  onDelete,
  onSave,
  today,
}: {
  busy: boolean;
  entry: HistoryEntry;
  fresh: boolean;
  onDelete: () => void;
  onSave: (input: HistoryEntryInput) => Promise<boolean>;
  today: string;
}) => {
  const idPrefix = useId();
  const [draft, setDraft] = useState<HistoryEntryInput | null>(null);
  const time = <time dateTime={entry.day}>{historyDayWords(entry.day, today)}</time>;

  if (draft) {
    return (
      <Item data-kind="entry">
        <EditBox>
          <EntryFields
            draft={draft}
            idPrefix={idPrefix}
            onDraft={setDraft}
            today={today}
          />
          <Row $justify="space-between">
            <Row $gap={8}>
              <AdminButton
                size="sm"
                loading={busy}
                disabled={busy || !draft.text.trim()}
                onClick={() =>
                  void onSave(draft).then((saved) => saved && setDraft(null))
                }
              >
                Сохранить
              </AdminButton>
              <AdminButton size="sm" variant="ghost" onClick={() => setDraft(null)}>
                Отмена
              </AdminButton>
            </Row>
            <DangerText type="button" disabled={busy} onClick={onDelete}>
              Удалить запись
            </DangerText>
          </Row>
        </EditBox>
      </Item>
    );
  }

  return (
    <Item data-kind="entry" data-fresh={isFresh || undefined}>
      {time}
      <Mark title={HISTORY_CHANNEL_NAMES[entry.channel]}>
        <ChannelGlyph channel={entry.channel} />
        <VisuallyHidden>{HISTORY_CHANNEL_NAMES[entry.channel]}</VisuallyHidden>
      </Mark>
      <EntryBody>
        <p>{entry.text}</p>
        <EditButton
          type="button"
          aria-label="Изменить запись"
          title="Изменить"
          onClick={() =>
            setDraft({ channel: entry.channel, day: entry.day, text: entry.text })
          }
        >
          <Pencil aria-hidden />
        </EditButton>
      </EntryBody>
    </Item>
  );
};

export type HistoryPanelProps = EventLinks & {
  busy: boolean;
  draft: HistoryEntryInput;
  /** The entry just written: it glows once. */
  freshId: string | null;
  items: HistoryItem[];
  onDelete: (id: string) => Promise<boolean>;
  onDraft: (draft: HistoryEntryInput) => void;
  onEdit: (id: string, input: HistoryEntryInput) => Promise<boolean>;
  onRecord: () => void;
  onRepeat: () => void;
  /** The previous person's entry, offered here once. */
  repeat: RepeatEntry | null;
  today: string;
};

export const HistoryPanel = ({
  busy,
  draft,
  freshId,
  items,
  onDelete,
  onDraft,
  onEdit,
  onOpenAnswer,
  onOpenPurchase,
  onRecord,
  onRepeat,
  repeat,
  today,
}: HistoryPanelProps) => {
  const composerId = useId();
  const restId = useId();
  const [open, setOpen] = useState(false);
  const [deleting, setDeleting] = useState<HistoryEntry | null>(null);
  const first = items.slice(0, HISTORY_OPEN_ITEMS);
  const rest = items.slice(HISTORY_OPEN_ITEMS);
  const links = { onOpenAnswer, onOpenPurchase };

  const render = (item: HistoryItem) =>
    item.kind === "entry" ? (
      <EntryView
        key={item.id}
        busy={busy}
        entry={item}
        fresh={freshId === item.id}
        today={today}
        onDelete={() => setDeleting(item)}
        onSave={(input) => onEdit(item.id, input)}
      />
    ) : (
      <EventView key={item.id} event={item} links={links} today={today} />
    );

  return (
    <Panel title="История">
      <div style={{ display: "grid", gap: 18 }}>
        <ComposerBox>
          {repeat && (
            <RepeatLine>
              <div>
                <small>Прошлая запись, {repeat.fromName}</small>
                <span data-text>
                  <ChannelGlyph channel={repeat.channel} />
                  {repeat.text}
                </span>
              </div>
              <AdminButton
                size="sm"
                variant="secondary"
                disabled={busy}
                onClick={onRepeat}
              >
                Записать то же
              </AdminButton>
            </RepeatLine>
          )}
          <EntryFields
            draft={draft}
            idPrefix={composerId}
            onDraft={onDraft}
            today={today}
          />
          <ComposerFoot>
            <AdminButton
              size="sm"
              loading={busy}
              disabled={busy || !draft.text.trim()}
              onClick={onRecord}
            >
              Записать
            </AdminButton>
            <small>{PERSONAL_DATA_HINT}</small>
          </ComposerFoot>
        </ComposerBox>

        {items.length > 0 && (
          <div>
            <Feed data-first aria-label="История, сначала новые">
              {first.map(render)}
            </Feed>
            {rest.length > 0 && (
              <>
                <Rest $open={open} id={restId} inert={!open || undefined}>
                  <div>
                    <Feed aria-label="Более ранние события">{rest.map(render)}</Feed>
                  </div>
                </Rest>
                <FoldRow data-open={open || undefined}>
                  <i aria-hidden />
                  <FoldButton
                    type="button"
                    aria-expanded={open}
                    aria-controls={restId}
                    onClick={() => setOpen(!open)}
                  >
                    {open
                      ? "Свернуть"
                      : `Ещё ${rest.length} ${plural(rest.length, "событие", "события", "событий")}, ${historySinceWords(rest.at(-1)?.day ?? today)}`}
                    <ChevronDown aria-hidden />
                  </FoldButton>
                </FoldRow>
              </>
            )}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={deleting !== null}
        busy={busy}
        tone="danger"
        title="Удалить запись?"
        description={deleting ? `«${deleting.text}». Вернуть её будет нельзя.` : ""}
        confirmLabel="Удалить"
        onCancel={() => setDeleting(null)}
        onConfirm={() => {
          const entry = deleting;
          if (!entry) return;
          void onDelete(entry.id).then((done) => done && setDeleting(null));
        }}
      />
    </Panel>
  );
};

/* ---------- The list's line ---------- */

const ContactLineRoot = styled.span`
  display: inline-flex;
  align-items: center;
  margin-top: 3px;
  color: var(--a-ink-2);
  font-size: var(--a-text-xs);
`;

/** «Связь 20 декабря» under what the list says of a person, with the channel's mark. */
export const ContactLine = ({
  channel,
  day,
  today,
}: {
  channel: HistoryChannel;
  day: string;
  today: string;
}) => (
  <ContactLineRoot>
    <ChannelGlyph channel={channel} />
    <VisuallyHidden>{HISTORY_CHANNEL_NAMES[channel]}, </VisuallyHidden>
    Связь {historyDayWords(day, today)}
  </ContactLineRoot>
);
