import styled from "styled-components";

import { Select } from "../ui/forms";
import { capsLabel } from "../ui/primitives";

/* «Пригласить»: the form of a new invitation and the open entry of its journal. */

export const Form = styled.form`
  display: grid;
  gap: 20px;
`;

export const Group = styled.fieldset`
  display: grid;
  gap: 12px;
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;

  > legend {
    margin-bottom: 10px;
    padding: 0;
    ${capsLabel}
  }
`;

/* Имя · Фамилия · Почта in one row where there is room; the email gets the widest cell. */
export const PeopleGrid = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1.3fr);
  gap: 14px 16px;

  @container admin-content (max-width: 760px) {
    grid-template-columns: repeat(2, minmax(0, 1fr));

    > :last-child {
      grid-column: 1 / -1;
    }
  }

  @container admin-content (max-width: 520px) {
    grid-template-columns: minmax(0, 1fr);
  }
`;

/* The switches side by side while they fit, then one under another. */
export const ChoiceRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 14px 28px;
`;

export const ChoiceField = styled.div`
  display: grid;
  gap: 6px;
  min-width: 0;

  > span {
    color: var(--a-ink);
    font-size: var(--a-text-sm);
    font-weight: 600;
  }

  @container admin-content (max-width: 520px) {
    flex: 1 1 100%;
  }
`;

/* «КОМУ», «ДОСТУПЫ»: the same small caption over each block of an open entry. */
export const BlockLabel = styled.p`
  margin: 4px 0 0;
  ${capsLabel}
`;

/* As wide as its longest option, the whole row on a phone. */
export const PaymentSelect = styled(Select)`
  justify-self: start;
  width: auto;

  @container admin-content (max-width: 520px) {
    width: 100%;
  }
`;

/* «Письмо отправлено → Telegram подтверждён»: plain text; a failed step is red. */
export const Chain = styled.ol`
  display: flex;
  flex-wrap: wrap;
  gap: 2px 6px;
  margin: 0;
  padding: 0;
  list-style: none;
  color: var(--a-ink-2);
  font-size: var(--a-text-sm);

  > li + li::before {
    content: "→ ";
    color: var(--a-ink-3);
  }

  > li[data-failed] {
    color: var(--a-danger);
  }
`;

/* One access: the chat, its state, its date and the link to copy — on one line. */
export const AccessRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 12px;
  padding: 8px 12px;
  border-radius: var(--a-radius-sm);
  background: var(--a-surface-sunken);
  font-size: var(--a-text-sm);

  > strong {
    flex: 1 1 200px;
    min-width: 0;
    font-weight: 600;
    overflow-wrap: anywhere;
  }

  > [data-end] {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 8px;
    margin-left: auto;
    color: var(--a-ink-2);
  }
`;

/* What to do on the left, the tidy-up on the right; they wrap on a phone. */
export const Actions = styled.div`
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 8px;
  margin-top: 4px;

  > div {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
`;
