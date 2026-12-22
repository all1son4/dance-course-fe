"use client";

import {
  createContext,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  useContext,
} from "react";
import styled, { css } from "styled-components";

import { clientCardHref } from "../lib/admin-deep-link";

/*
 * A person met in any section leads to their card in «Клиенты»: their name itself is the
 * link. It reads as plain text until the pointer comes, then a quiet underline.
 */

type ClientLinks = {
  /** `backTo`: the address «Назад» returns to, when the section's own is not enough. */
  openClient: (key: string, backTo?: string) => void;
  /** «Клиенты» with only the people of one Online Group cohort. */
  openCohortClients: (cohortId: string) => void;
};

const ClientLinksContext = createContext<ClientLinks>({
  openClient: () => {},
  openCohortClients: () => {},
});

export const ClientLinksProvider = ClientLinksContext.Provider;

/** A click on a link that is not meant for a new tab or window. */
export const plainClick = (event: ReactMouseEvent) =>
  event.button === 0 &&
  !event.metaKey &&
  !event.ctrlKey &&
  !event.shiftKey &&
  !event.altKey;

const quietLink = css`
  color: inherit;
  text-decoration: underline;
  text-decoration-color: transparent;
  text-decoration-thickness: 1px;
  text-underline-offset: 3px;
  cursor: pointer;
  transition: text-decoration-color var(--a-motion-fast) var(--a-ease);

  &:hover {
    text-decoration-color: var(--a-ink-3);
  }

  &:focus-visible {
    outline: none;
    border-radius: 4px;
    box-shadow: var(--a-focus);
  }

  /* No hover on touch: a faint line says it can be tapped. */
  @media (hover: none) {
    text-decoration-color: var(--a-border-strong);
  }
`;

const NameAnchor = styled.a`
  ${quietLink}
  overflow-wrap: anywhere;
`;

const CountButton = styled.button`
  ${quietLink}
  padding: 0;
  border: 0;
  background: none;
  font: inherit;
  /* A bare number gives no other sign that it opens something. */
  text-decoration-color: var(--a-border-strong);
`;

/** A person's name as the way to their card; plain text without a client record. */
export const PersonLink = ({
  backTo,
  children,
  customerId,
}: {
  backTo?: string;
  children: ReactNode;
  customerId: string | null;
}) => {
  const { openClient } = useContext(ClientLinksContext);
  if (!customerId) return <>{children}</>;
  const key = `customer:${customerId}`;
  return (
    <NameAnchor
      href={clientCardHref(key)}
      title="Открыть карточку"
      onClick={(event) => {
        if (!plainClick(event)) return;
        event.preventDefault();
        openClient(key, backTo);
      }}
    >
      {children}
    </NameAnchor>
  );
};

/** How many people a cohort has, as the way to their list in «Клиенты». */
export const CohortClientsLink = ({
  cohortId,
  count,
}: {
  cohortId: string;
  count: number;
}) => {
  const { openCohortClients } = useContext(ClientLinksContext);
  if (count === 0) return <>{count}</>;
  return (
    <CountButton
      type="button"
      title="Показать в «Клиентах»"
      aria-label={`Участников: ${count}, показать в «Клиентах»`}
      onClick={() => openCohortClients(cohortId)}
    >
      {count}
    </CountButton>
  );
};
