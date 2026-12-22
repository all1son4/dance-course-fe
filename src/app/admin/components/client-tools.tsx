import { Check, Plus } from "lucide-react";
import { type FormEvent, useId, useState } from "react";
import styled from "styled-components";

import { getLocalizedCountryOptions } from "@/constants/countries";
import type { ClientMark } from "@/db/client-tools";
import { PERSONAL_DATA_HINT } from "@/lib/admin/client-history";
import { CLIENT_MARK_LABEL_MAX, CLIENT_NOTE_MAX } from "@/lib/admin/client-input";

import { markTone } from "../lib/signup-forms";
import { DangerText, MarkBox } from "../styles/signup-forms.styles";
import { ConfirmDialog, SheetDialog } from "../ui/feedback";
import { Field, FormGrid, Input, Select, Textarea } from "../ui/forms";
import {
  AdminButton,
  Callout,
  FieldError,
  Meta,
  Muted,
  NetworkIcon,
  Row,
  Stack,
  TextButton,
} from "../ui/primitives";

/*
 * the admin's tools in «Клиенты»: the
 * contacts dialog for editing and adding, her marks and their settings, her note.
 * Results are toasts in the section; what a field needs stays at the field.
 */

const COUNTRIES = getLocalizedCountryOptions("ru");

/* ---------- Marks ---------- */

export const MarkChip = styled.span<{ $fill: string; $ink: string }>`
  display: inline-flex;
  align-items: center;
  min-height: 22px;
  padding: 0 8px;
  border-radius: var(--a-radius-pill);
  background: ${({ $fill }) => $fill};
  color: ${({ $ink }) => $ink};
  font-size: var(--a-text-xs);
  font-weight: 600;
  white-space: nowrap;
`;

const MoreMarks = styled.span`
  color: var(--a-ink-3);
  font-size: var(--a-text-xs);
  font-weight: 600;
`;

/** A person's marks in a list row: two at most, the rest as «+N». */
export const MarkChips = ({ ids, marks }: { ids: string[]; marks: ClientMark[] }) => {
  const own = marks.filter((mark) => ids.includes(mark.id));
  if (!own.length) return null;
  return (
    <Row $gap={6}>
      {own.slice(0, 2).map((mark) => {
        const tone = markTone(mark);
        return (
          <MarkChip key={mark.id} $fill={tone.fill} $ink={tone.ink}>
            {mark.label}
          </MarkChip>
        );
      })}
      {own.length > 2 && <MoreMarks>+{own.length - 2}</MoreMarks>}
    </Row>
  );
};

const Ticks = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 8px 18px;
`;

/** Every mark of the base as a tick in the person's card. */
export const MarkTicks = ({
  busy,
  ids,
  marks,
  onToggle,
}: {
  busy: boolean;
  ids: string[];
  marks: ClientMark[];
  onToggle: (markId: string, on: boolean) => void;
}) =>
  marks.length ? (
    <Ticks>
      {marks.map((mark) => (
        <MarkBox key={mark.id} $ink={markTone(mark).ink}>
          <input
            type="checkbox"
            checked={ids.includes(mark.id)}
            disabled={busy}
            onChange={(event) => onToggle(mark.id, event.target.checked)}
          />
          <span data-box aria-hidden>
            <Check strokeWidth={3} />
          </span>
          <span data-label>{mark.label}</span>
        </MarkBox>
      ))}
    </Ticks>
  ) : (
    <Meta>Меток пока нет. Заведи их в «Настроить».</Meta>
  );

const MarkRow = styled.form`
  display: grid;
  grid-template-columns: 14px minmax(0, 1fr) auto auto;
  align-items: center;
  gap: 10px;

  > i {
    width: 14px;
    height: 14px;
    border-radius: 4px;
  }

  @media (max-width: 640px) {
    grid-template-columns: 14px minmax(0, 1fr) auto;

    > button[type="submit"] {
      grid-column: 2;
      justify-self: start;
    }
  }
`;

/** One mark in the settings: rename in place, remove with its ticks. */
const MarkSetting = ({
  busy,
  mark,
  onDelete,
  onRename,
}: {
  busy: boolean;
  mark: ClientMark;
  onDelete: () => void;
  onRename: (label: string) => void;
}) => {
  const [label, setLabel] = useState(mark.label);
  const changed = label.trim() !== mark.label && label.trim().length > 0;
  return (
    <MarkRow
      onSubmit={(event) => {
        event.preventDefault();
        if (changed) onRename(label.trim());
      }}
    >
      <i style={{ background: markTone(mark).ink }} aria-hidden />
      <Input
        aria-label="Название метки"
        value={label}
        maxLength={CLIENT_MARK_LABEL_MAX}
        onChange={(event) => setLabel(event.target.value)}
      />
      {changed ? (
        <AdminButton size="sm" type="submit" disabled={busy}>
          Сохранить
        </AdminButton>
      ) : (
        <span />
      )}
      <DangerText type="button" disabled={busy} onClick={onDelete}>
        Удалить
      </DangerText>
    </MarkRow>
  );
};

export const MarksDialog = ({
  busy,
  marks,
  onAdd,
  onClose,
  onDelete,
  onRename,
  open,
}: {
  busy: boolean;
  marks: ClientMark[];
  onAdd: (label: string) => Promise<boolean>;
  onClose: () => void;
  onDelete: (mark: ClientMark) => void;
  onRename: (mark: ClientMark, label: string) => void;
  open: boolean;
}) => {
  const id = useId();
  const [label, setLabel] = useState("");
  const add = async (event: FormEvent) => {
    event.preventDefault();
    if (label.trim() && (await onAdd(label.trim()))) setLabel("");
  };
  return (
    <SheetDialog open={open} title="Метки клиентов" onClose={onClose} busy={busy}>
      <Stack $gap={12}>
        <Meta>Одни метки на всю базу. Цвет закреплён за меткой и не меняется.</Meta>
        {marks.map((mark) => (
          <MarkSetting
            key={`${mark.id}:${mark.label}`}
            busy={busy}
            mark={mark}
            onDelete={() => onDelete(mark)}
            onRename={(next) => onRename(mark, next)}
          />
        ))}
        <form onSubmit={(event) => void add(event)}>
          <Field htmlFor={id} label="Новая метка">
            <Row $gap={8} $wrap={false}>
              <Input
                id={id}
                value={label}
                maxLength={CLIENT_MARK_LABEL_MAX}
                placeholder="Например: ждёт офлайн"
                onChange={(event) => setLabel(event.target.value)}
              />
              <AdminButton
                type="submit"
                icon={<Plus aria-hidden />}
                disabled={busy || !label.trim()}
              >
                Добавить
              </AdminButton>
            </Row>
          </Field>
        </form>
      </Stack>
    </SheetDialog>
  );
};

/* ---------- Note ---------- */

/** The note's text being typed lives with the card, so leaving it can ask first. */
export const NoteEditor = ({
  busy,
  draft,
  note,
  onDraft,
  onSave,
}: {
  busy: boolean;
  draft: string | null;
  note: string | null;
  onDraft: (draft: string) => void;
  onSave: (note: string) => void;
}) => {
  const id = useId();
  const value = draft ?? note ?? "";
  return (
    <Stack $gap={10}>
      <Field htmlFor={id} label="Для себя" hint={PERSONAL_DATA_HINT}>
        <Textarea
          id={id}
          value={value}
          maxLength={CLIENT_NOTE_MAX}
          placeholder="Что важно помнить о человеке"
          onChange={(event) => onDraft(event.target.value)}
        />
      </Field>
      <Row>
        <AdminButton
          size="sm"
          disabled={busy || value.trim() === (note ?? "").trim()}
          onClick={() => onSave(value)}
        >
          Сохранить заметку
        </AdminButton>
      </Row>
    </Stack>
  );
};

/** What was typed and not saved yet: the note, a history entry, or both. */
export type UnsavedWhat = "both" | "entry" | "note";

const UNSAVED_WORDS: Record<
  UnsavedWhat,
  { confirm: string; description: string; title: string }
> = {
  both: {
    confirm: "Сохранить",
    description: "В заметке и в истории есть текст, который ещё не сохранён.",
    title: "Сохранить заметку и запись?",
  },
  entry: {
    confirm: "Записать",
    description: "В истории есть текст, который ещё не записан.",
    title: "Сохранить запись?",
  },
  note: {
    confirm: "Сохранить",
    description: "В заметке есть текст, который ещё не сохранён.",
    title: "Сохранить заметку?",
  },
};

/** Leaving a card, or the section, with a note or an entry typed but not saved. */
export const UnsavedNoteDialog = ({
  busy,
  onDiscard,
  onSave,
  onStay,
  open,
  what = "note",
}: {
  busy: boolean;
  onDiscard: () => void;
  onSave: () => void;
  onStay: () => void;
  open: boolean;
  what?: UnsavedWhat;
}) => (
  <ConfirmDialog
    open={open}
    busy={busy}
    title={UNSAVED_WORDS[what].title}
    description={UNSAVED_WORDS[what].description}
    cancelLabel="Остаться"
    secondary={{ label: "Не сохранять", onClick: onDiscard }}
    confirmLabel={UNSAVED_WORDS[what].confirm}
    onCancel={onStay}
    onConfirm={onSave}
  />
);

/* ---------- Contacts ---------- */

export type ContactsDraft = {
  country: string;
  email: string;
  fullName: string;
  instagram: string;
  telegram: string;
};

export type SimilarClientView = {
  email: string | null;
  key: string;
  level: "maybe" | "sure";
  name: string;
  reasons: string[];
};

const FIELD_ERRORS: Record<string, string> = {
  invalid: "Проверь, похоже на опечатку.",
  required: "Нужно заполнить.",
  too_long: "Слишком длинно.",
};

const handleLabel = (network: "instagram" | "telegram") => (
  <>
    <NetworkIcon network={network} />
    Ник
  </>
);

/**
 * Editing a client's contacts or adding a person: a name and at least one
 * contact. Errors stay in the window (admin rule); a taken address names who
 * holds it, a possible match asks once before adding.
 */
export const ContactsDialog = ({
  busy,
  error,
  fieldErrors,
  initial,
  mode,
  onClose,
  onOpenClient,
  onSave,
  open,
  similar,
}: {
  busy: boolean;
  /** A whole-form problem: a taken address, no contact at all. */
  error: { code: string; holder?: { key: string; name: string } } | null;
  fieldErrors: Record<string, string>;
  initial: ContactsDraft;
  mode: "add" | "edit";
  onClose: () => void;
  onOpenClient: (key: string) => void;
  onSave: (draft: ContactsDraft, confirmed: boolean) => void;
  open: boolean;
  similar: SimilarClientView[];
}) => {
  const id = useId();
  const [draft, setDraft] = useState(initial);
  const set = (patch: Partial<ContactsDraft>) => setDraft({ ...draft, ...patch });
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
  const fieldError = (field: string) =>
    fieldErrors[field] ? (
      <FieldError>{FIELD_ERRORS[fieldErrors[field]!]}</FieldError>
    ) : null;

  return (
    <SheetDialog
      open={open}
      busy={busy}
      dirty={dirty}
      title={mode === "add" ? "Новый человек" : "Контакты"}
      onClose={onClose}
      footer={
        <AdminButton
          variant="primary"
          loading={busy}
          onClick={() => onSave(draft, similar.length > 0)}
        >
          {mode === "edit"
            ? "Сохранить"
            : similar.length
              ? "Всё равно добавить"
              : "Добавить"}
        </AdminButton>
      }
    >
      <Stack $gap={14}>
        {similar.length > 0 && (
          <Callout tone="warning" title="Похоже, этот человек уже есть">
            <Stack $gap={6}>
              {similar.map((client) => (
                <div key={client.key}>
                  <TextButton type="button" onClick={() => onOpenClient(client.key)}>
                    {client.name}
                  </TextButton>
                  {client.email && <Muted>, {client.email}</Muted>}
                  <Muted style={{ display: "block" }}>{client.reasons.join("; ")}</Muted>
                </div>
              ))}
              <span>Если это другой человек, добавь как обычно.</span>
            </Stack>
          </Callout>
        )}
        <FormGrid>
          <Field htmlFor={`${id}-name`} label="Имя">
            <Input
              id={`${id}-name`}
              value={draft.fullName}
              autoComplete="off"
              onChange={(event) => set({ fullName: event.target.value })}
            />
            {fieldError("fullName")}
          </Field>
          <Field htmlFor={`${id}-email`} label="Почта">
            <Input
              id={`${id}-email`}
              type="email"
              value={draft.email}
              autoComplete="off"
              onChange={(event) => set({ email: event.target.value })}
            />
            {fieldError("email")}
            {error?.code === "email_taken" && error.holder && (
              <FieldError>
                Эта почта уже есть у {error.holder.name || "другого клиента"}.{" "}
                <TextButton type="button" onClick={() => onOpenClient(error.holder!.key)}>
                  Открыть карточку
                </TextButton>
              </FieldError>
            )}
          </Field>
          <Field htmlFor={`${id}-ig`} label={handleLabel("instagram")}>
            <Input
              id={`${id}-ig`}
              value={draft.instagram}
              placeholder="@ник или ссылка"
              autoCapitalize="off"
              onChange={(event) => set({ instagram: event.target.value })}
            />
            {fieldError("instagram")}
          </Field>
          <Field htmlFor={`${id}-tg`} label={handleLabel("telegram")}>
            <Input
              id={`${id}-tg`}
              value={draft.telegram}
              placeholder="@ник"
              autoCapitalize="off"
              onChange={(event) => set({ telegram: event.target.value })}
            />
            {fieldError("telegram")}
          </Field>
          <Field htmlFor={`${id}-country`} label="Страна">
            <Select
              id={`${id}-country`}
              value={draft.country}
              onChange={(event) => set({ country: event.target.value })}
            >
              <option value="">Не знаю</option>
              {COUNTRIES.map((country) => (
                <option key={country.value} value={country.value}>
                  {country.label}
                </option>
              ))}
            </Select>
          </Field>
        </FormGrid>
        {error?.code === "contact_required" ? (
          <FieldError>
            Нужен хотя бы один контакт: почта, Instagram или Telegram.
          </FieldError>
        ) : (
          <Meta>Нужны имя и хотя бы один контакт: почта, Instagram или Telegram.</Meta>
        )}
        {mode === "edit" && (
          <Meta>
            Покупки и счета хранят данные на момент оплаты, их правка не меняет. Анкеты и
            оплаты дальше дополняют только пустые поля.
          </Meta>
        )}
      </Stack>
    </SheetDialog>
  );
};
