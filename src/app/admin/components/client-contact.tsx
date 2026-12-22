"use client";

import type { ReactNode } from "react";
import styled from "styled-components";

import { isNetworkHandle } from "@/lib/admin/client-input";

import { CopyTarget, Handles } from "../styles/clients.styles";
import { useToast } from "../ui/feedback";
import { MailIcon, NetworkIcon } from "../ui/primitives";

/*
 * A person's contact, the same way wherever the admin meets it: a click on the value
 * copies it; for Instagram and Telegram the network's own mark, drawn as a small round
 * button, opens the profile or the chat in a new tab. The envelope sits in the same box
 * so mail and handles line up, and only copies.
 */

/** A click that ends a text selection is for the selection, not a copy. */
export const selectingText = () => Boolean(window.getSelection()?.toString());

export const Copyable = ({
  children,
  label,
  text,
}: {
  children: ReactNode;
  /** What is copied, for a screen reader: «почту», «ник». */
  label: string;
  text: string;
}) => {
  const toast = useToast();
  const copy = async (event: { stopPropagation: () => void }) => {
    event.stopPropagation();
    if (selectingText()) return;
    try {
      await navigator.clipboard.writeText(text);
      toast({ title: `Скопировано: ${text}`, tone: "success" });
    } catch {
      toast({
        description: "Выдели текст и скопируй вручную.",
        title: "Не удалось скопировать",
        tone: "danger",
      });
    }
  };
  return (
    <CopyTarget
      role="button"
      tabIndex={0}
      aria-label={`${text}, скопировать ${label}`}
      onClick={(event) => void copy(event)}
      onKeyDown={(event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        void copy(event);
      }}
    >
      {children}
    </CopyTarget>
  );
};

const Item = styled.span`
  display: inline-flex;
  align-items: center;
  min-width: 0;
  max-width: 100%;

  > [role="button"] {
    min-width: 0;
    overflow-wrap: anywhere;
  }
`;

/* The mark's box: 26px, so a row of contacts lines up whatever the network. */
const markBox = `
  position: relative;
  display: inline-grid;
  place-items: center;
  flex-shrink: 0;
  width: 26px;
  height: 26px;
  margin-right: 7px;

  svg {
    width: 14px;
    height: 14px;
    margin-right: 0;
    vertical-align: 0;
  }
`;

const StillMark = styled.span`
  ${markBox}

  svg {
    width: 15px;
    height: 15px;
  }
`;

/*
 * A light grey disc with a hairline reads as a button without a hover; hover darkens it
 * and brings its own tip (the browser's title waits a second). The tip starts at the
 * disc's left edge, so near a card's edge it never sticks out.
 */
const OpenMark = styled.a`
  ${markBox}
  border: 1px solid var(--a-border);
  border-radius: 50%;
  background: var(--a-surface-hover);
  transition:
    background-color var(--a-motion-fast) var(--a-ease),
    border-color var(--a-motion-fast) var(--a-ease);

  /* The target, wider than the drawing: 40px with a mouse, 44px on touch. */
  &::before {
    content: "";
    position: absolute;
    inset: -7px;
  }

  &::after {
    content: attr(data-tip);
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
    border-color: var(--a-border-strong);
    background: #e4e6e9;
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

  @media (hover: none) {
    &::before {
      inset: -9px;
    }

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

const NETWORKS = {
  instagram: {
    href: (handle: string) => `https://www.instagram.com/${encodeURIComponent(handle)}/`,
    tip: "Открыть в Instagram",
  },
  telegram: {
    href: (handle: string) => `https://t.me/${encodeURIComponent(handle)}`,
    tip: "Открыть чат в Telegram",
  },
};

/** The address, allowed to wrap before its «@» first. */
const breakableEmail = (email: string) => {
  const at = email.indexOf("@");
  return at > 0 ? (
    <>
      {email.slice(0, at)}
      <wbr />
      {email.slice(at)}
    </>
  ) : (
    email
  );
};

/**
 * An email (copies) or a handle (copies; its mark opens the network). A stored value
 * that is not a handle (an old invitation's «Для кого» label, a name typed at payment)
 * stays plain text.
 */
export const ContactItem = ({
  network,
  value,
}: {
  network: "email" | "instagram" | "telegram";
  value: string;
}) => {
  if (network === "email") {
    return (
      <Item>
        <StillMark aria-hidden>
          <MailIcon />
        </StillMark>
        <Copyable label="почту" text={value}>
          {breakableEmail(value)}
        </Copyable>
      </Item>
    );
  }
  if (!isNetworkHandle(network, value)) {
    return (
      <Item>
        <StillMark aria-hidden />
        {value.trim()}
      </Item>
    );
  }
  const handle = value.trim().replace(/^@+/u, "");
  const { href, tip } = NETWORKS[network];
  return (
    <Item>
      <OpenMark
        href={href(handle)}
        target="_blank"
        rel="noreferrer"
        data-tip={tip}
        aria-label={`${tip}: @${handle}`}
        onClick={(event) => event.stopPropagation()}
      >
        <NetworkIcon network={network} />
      </OpenMark>
      <Copyable label="ник" text={`@${handle}`}>
        @{handle}
      </Copyable>
    </Item>
  );
};

/* Under a name in a table: quieter than the name, line to line. */
const Contacts = styled(Handles)`
  gap: 0;
  color: var(--a-ink-2);
  font-size: var(--a-text-sm);
`;

/** Everything known to reach a person by, one line each; nothing when none is known. */
export const PersonContacts = ({
  email,
  instagram,
  telegram,
}: {
  email?: string | null;
  instagram?: string | null;
  telegram?: string | null;
}) =>
  email || instagram || telegram ? (
    <Contacts>
      {email && <ContactItem network="email" value={email} />}
      {instagram && <ContactItem network="instagram" value={instagram} />}
      {telegram && <ContactItem network="telegram" value={telegram} />}
    </Contacts>
  ) : null;
