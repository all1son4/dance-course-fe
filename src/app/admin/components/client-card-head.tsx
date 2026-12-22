"use client";

import { Pencil, Tag } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import styled from "styled-components";

import type { ClientMark } from "@/db/client-tools";
import { visuallyHidden } from "@/styles/mixins/a11y";

import { MailIcon, NetworkIcon, TextButton } from "../ui/primitives";
import { ContactItem } from "./client-contact";
import { MarkChips, MarkTicks } from "./client-tools";

/*
 * The head of a person's card: the name with the marks, then the ways to reach them
 * beside what is known about them. Laid out by the panel's own width, not the window's:
 * the same window can hold the card alone or beside the note.
 *  - 600px and wider: contacts | facts, a hairline between;
 *  - narrower: contacts, then the facts under a hairline;
 *  - «Изменить» is a quiet labelled pill when there is room, a round pencil when not.
 */

const ISO_COUNTRY = /^[A-Z]{2}$/u;

const FlagImage = styled.img`
  flex-shrink: 0;
  width: 18px;
  height: 12px;
  border-radius: 2px;
  /* A hairline, so a white stripe never melts into a white card. */
  outline: 1px solid rgba(0, 0, 0, 0.12);
  outline-offset: -1px;
  object-fit: cover;
`;

/** A country's small flag (country-flag-icons, MIT; static files under /flags). */
export const CountryFlag = ({ code }: { code: string | null }) => {
  const iso = code?.trim().toUpperCase() ?? "";
  if (!ISO_COUNTRY.test(iso)) return null;
  return (
    <FlagImage
      src={`/flags/3x2/${iso}.svg`}
      alt=""
      width={18}
      height={12}
      loading="lazy"
      decoding="async"
    />
  );
};

const Root = styled.div`
  container: person-head / inline-size;
  display: grid;
  gap: 14px;
`;

const Top = styled.div`
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
`;

const NameBlock = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 12px;
  min-width: 0;

  h2 {
    margin: 0;
    color: var(--a-ink);
    font-size: 20px;
    font-weight: 700;
    letter-spacing: -0.01em;
    line-height: 1.2;
    overflow-wrap: anywhere;
  }
`;

const EditButton = styled.button`
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
  min-height: 32px;
  padding: 0 12px;
  border: 1px solid var(--a-border-strong);
  border-radius: var(--a-radius-pill);
  background: var(--a-surface);
  color: var(--a-ink);
  font: inherit;
  font-size: var(--a-text-sm);
  font-weight: 600;
  cursor: pointer;
  transition: background-color var(--a-motion-fast) var(--a-ease);

  &:hover:not(:disabled) {
    background: var(--a-surface-hover);
  }

  &:focus-visible {
    outline: none;
    box-shadow: var(--a-focus);
  }

  &:disabled {
    cursor: not-allowed;
    opacity: 0.5;
  }

  svg {
    width: 14px;
    height: 14px;
  }

  /* Narrow: only the pencil, 36px drawn, 44px to tap; the word stays for a screen reader. */
  @container person-head (max-width: 599px) {
    justify-content: center;
    width: 36px;
    min-height: 36px;
    padding: 0;

    > span {
      ${visuallyHidden}
    }

    svg {
      width: 16px;
      height: 16px;
    }

    &::after {
      content: "";
      position: absolute;
      inset: -4px;
    }
  }
`;

const Columns = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr);
  padding-top: 14px;
  border-top: 1px solid var(--a-border);

  > :first-child {
    padding-right: 24px;
  }

  > :last-child {
    padding-left: 24px;
    border-left: 1px solid var(--a-border);
  }

  @container person-head (max-width: 599px) {
    grid-template-columns: minmax(0, 1fr);
    row-gap: 14px;

    > :first-child {
      padding-right: 0;
    }

    > :last-child {
      padding: 14px 0 0;
      border-top: 1px solid var(--a-border);
      border-left: 0;
    }
  }
`;

const Contacts = styled.ul`
  display: grid;
  gap: 4px;
  align-content: start;
  margin: 0;
  padding: 0;
  list-style: none;

  li {
    display: flex;
    align-items: center;
    min-width: 0;
    min-height: 32px;
    font-size: var(--a-text);
  }

  li[data-missing] {
    color: var(--a-ink-3);
    font-size: var(--a-text-sm);
  }

  /* No such contact: the mark goes grey with the words. */
  li[data-missing] > span {
    display: inline-grid;
    place-items: center;
    width: 26px;
    height: 26px;
    margin-right: 7px;
    filter: grayscale(1);
    opacity: 0.45;

    svg {
      width: 15px;
      height: 15px;
      margin-right: 0;
    }
  }
`;

const Facts = styled.dl`
  display: grid;
  gap: 9px;
  align-content: start;
  margin: 0;

  > div {
    display: grid;
    grid-template-columns: 136px minmax(0, 1fr);
    gap: 12px;
    align-items: baseline;
  }

  dt {
    color: var(--a-ink-3);
    font-size: var(--a-text-sm);
  }

  dd {
    min-width: 0;
    margin: 0;
    color: var(--a-ink);
    font-size: var(--a-text-sm);
    font-weight: 600;
    overflow-wrap: anywhere;
  }

  dd small {
    display: block;
    color: var(--a-ink-2);
    font-size: var(--a-text-xs);
    font-weight: 400;
  }

  /* A phone: the label narrows, the value keeps the room. */
  @container person-head (max-width: 380px) {
    > div {
      grid-template-columns: 112px minmax(0, 1fr);
      gap: 10px;
    }

    dt {
      font-size: var(--a-text-xs);
      line-height: 1.6;
    }
  }
`;

/** A country by its flag and name. */
export const CountryValue = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 7px;
`;

/* ---------- Marks at the name ---------- */

const MarksRoot = styled.span`
  position: relative;
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
`;

const MarksButton = styled.button`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 26px;
  padding: 0 9px;
  border: 1px dashed var(--a-border-strong);
  border-radius: var(--a-radius-pill);
  background: none;
  color: var(--a-ink-2);
  font: inherit;
  font-size: var(--a-text-xs);
  font-weight: 600;
  cursor: pointer;

  &:hover,
  &[aria-expanded="true"] {
    border-style: solid;
    color: var(--a-ink);
  }

  &:focus-visible {
    outline: none;
    box-shadow: var(--a-focus);
  }

  svg {
    width: 13px;
    height: 13px;
  }

  @media (max-width: 640px) {
    min-height: 36px;
  }
`;

const MarksPopover = styled.div`
  position: absolute;
  z-index: 25;
  top: calc(100% + 8px);
  left: 0;
  display: grid;
  gap: 12px;
  width: max-content;
  max-width: min(340px, calc(100vw - 48px));
  padding: 14px;
  border: 1px solid var(--a-border);
  border-radius: var(--a-radius);
  background: var(--a-surface);
  box-shadow: var(--a-shadow-lg);
`;

export type HeadMarksProps = {
  busy: boolean;
  ids: string[];
  marks: ClientMark[];
  onSettings: () => void;
  onToggle: (markId: string, on: boolean) => void;
};

/** The person's marks beside the name; «Метки» opens their ticks in a small window. */
const HeadMarks = ({ busy, ids, marks, onSettings, onToggle }: HeadMarksProps) => {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  return (
    <MarksRoot ref={root}>
      <MarkChips ids={ids} marks={marks} />
      <MarksButton
        ref={button}
        type="button"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen(!open)}
      >
        <Tag aria-hidden />
        {ids.length ? "Метки" : "Поставить метку"}
      </MarksButton>
      {open && (
        <MarksPopover role="dialog" aria-label="Метки человека">
          <MarkTicks busy={busy} ids={ids} marks={marks} onToggle={onToggle} />
          <span>
            <TextButton
              type="button"
              onClick={() => {
                setOpen(false);
                onSettings();
              }}
            >
              Настроить метки
            </TextButton>
          </span>
        </MarksPopover>
      )}
    </MarksRoot>
  );
};

/* ---------- The head ---------- */

export type HeadFact = { label: string; note?: ReactNode; value: ReactNode };

export const PersonHead = ({
  children,
  editBusy = false,
  emails,
  facts,
  instagram,
  marks,
  name,
  nameRef,
  onEdit,
  telegram,
}: {
  /** What sits under the contacts and facts: other values, notes about the record. */
  children?: ReactNode;
  editBusy?: boolean;
  emails: string[];
  facts: HeadFact[];
  instagram: string[];
  /** A client's marks; a person without a client record has none. */
  marks?: HeadMarksProps;
  name: string;
  nameRef?: (node: HTMLHeadingElement | null) => void;
  onEdit?: () => void;
  telegram: string[];
}) => (
  <Root>
    <Top>
      <NameBlock>
        <h2 ref={nameRef}>{name}</h2>
        {marks && <HeadMarks {...marks} />}
      </NameBlock>
      {onEdit && (
        <EditButton
          type="button"
          title="Изменить контакты"
          disabled={editBusy}
          onClick={onEdit}
        >
          <Pencil aria-hidden />
          <span>Изменить</span>
        </EditButton>
      )}
    </Top>

    <Columns>
      <Contacts aria-label="Контакты">
        {emails.length ? (
          emails.map((email) => (
            <li key={`e:${email}`}>
              <ContactItem network="email" value={email} />
            </li>
          ))
        ) : (
          <li data-missing>
            <span aria-hidden>
              <MailIcon />
            </span>
            Почты нет
          </li>
        )}
        {instagram.length ? (
          instagram.map((handle) => (
            <li key={`i:${handle}`}>
              <ContactItem network="instagram" value={handle} />
            </li>
          ))
        ) : (
          <li data-missing>
            <span aria-hidden>
              <NetworkIcon network="instagram" />
            </span>
            Instagram нет
          </li>
        )}
        {telegram.length ? (
          telegram.map((handle) => (
            <li key={`t:${handle}`}>
              <ContactItem network="telegram" value={handle} />
            </li>
          ))
        ) : (
          <li data-missing>
            <span aria-hidden>
              <NetworkIcon network="telegram" />
            </span>
            Telegram нет
          </li>
        )}
      </Contacts>
      <Facts>
        {facts.map((fact) => (
          <div key={fact.label}>
            <dt>{fact.label}</dt>
            <dd>
              {fact.value}
              {fact.note && <small>{fact.note}</small>}
            </dd>
          </div>
        ))}
      </Facts>
    </Columns>

    {children}
  </Root>
);
