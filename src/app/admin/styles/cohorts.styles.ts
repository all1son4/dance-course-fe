import styled, { css } from "styled-components";

import { Input, Textarea } from "../ui/forms";

/* The «Потоки» panel: the cohort cards and the «Закрыть поток» window. */

export const DurationEditor = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;

  ${Input} {
    width: 88px;
  }

  /* Phones: the label above, the field and its button together under it. */
  @container admin-content (max-width: 520px) {
    label {
      flex-basis: 100%;
    }
  }
`;

export const List = styled.div`
  display: grid;
  gap: 12px;
`;

export const CohortCard = styled.article<{ $current: boolean; $closed: boolean }>`
  --fact-fill: ${({ $closed }) => ($closed ? "var(--a-surface)" : "var(--a-surface-sunken)")};
  display: grid;
  gap: 14px;
  padding: 16px 18px;
  border: 1px solid var(--a-border);
  border-radius: var(--a-radius);
  background: ${({ $closed }) => ($closed ? "var(--a-surface-sunken)" : "var(--a-surface)")};
  ${({ $current }) =>
    $current &&
    css`
      border-color: var(--a-accent-ring);
      box-shadow: 0 0 0 1px var(--a-accent-ring);
    `}

  dl {
    display: grid;
    /* One label width for every card, so the values line up down the list. */
    grid-template-columns: minmax(0, 11em) minmax(0, 1fr);
    gap: 6px 16px;
    margin: 0;
    font-size: var(--a-text-sm);
  }

  dt {
    color: var(--a-ink-2);
  }

  dd {
    margin: 0;
    font-weight: 600;
    overflow-wrap: anywhere;
  }
`;

export const CardHead = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;

  h3 {
    margin: 0;
    font-size: var(--a-text-md);
    font-weight: 700;
  }

  > button {
    margin-left: auto;
  }

  @media (max-width: 640px) {
    > button {
      width: 100%;
      margin-left: 0;
    }
  }
`;

export const CardBody = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.3fr);
  gap: 16px 28px;
  align-items: start;

  /* Below this the left column gets too narrow for the figures and the editor. */
  @container admin-content (max-width: 980px) {
    grid-template-columns: minmax(0, 1fr);
  }
`;

export const Facts = styled.div<{ $rows?: boolean }>`
  display: grid;
  /* Four figures in two even rows: participants, paid / invited, Plus, continuations. */
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  max-width: 420px;

  div {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 4px;
    min-width: 0;
    padding: 8px 12px;
    border-radius: 10px;
    background: var(--fact-fill, var(--a-surface-sunken));
  }

  small {
    color: var(--a-ink-2);
    font-size: var(--a-text-xs);
    line-height: 1.3;
  }

  b {
    font-size: var(--a-text-lg);
    line-height: 1.2;
  }

  /* Phones: one tidy row per figure instead of squeezed tiles. */
  @container admin-content (max-width: 520px) {
    grid-template-columns: minmax(0, 1fr);
    max-width: none;

    div {
      flex-direction: row;
      align-items: center;
      gap: 12px;
    }

    small {
      font-size: var(--a-text-sm);
    }

    b {
      font-size: var(--a-text-md);
      text-align: right;
    }
  }

  /* The closure window: rows always, its values are phrases, not numbers. */
  ${({ $rows }) =>
    $rows &&
    css`
      grid-template-columns: minmax(0, 1fr);
      max-width: none;

      div {
        flex-direction: row;
        align-items: center;
        gap: 12px;
      }

      small {
        font-size: var(--a-text-sm);
      }

      b {
        font-size: var(--a-text-md);
        text-align: right;
      }
    `}
`;

export const CardFooter = styled.div`
  padding-top: 12px;
  border-top: 1px solid var(--a-border);
`;

export const SwitchSetting = styled.div`
  display: flex;
  align-items: flex-start;
  gap: 12px;
  max-width: 560px;

  > div {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  b {
    font-size: var(--a-text-sm);
    font-weight: 600;
  }

  small {
    color: var(--a-ink-2);
    font-size: var(--a-text-xs);
    line-height: 1.4;
  }
`;

export const SectionCaption = styled.p`
  margin: 0;
  color: var(--a-ink-2);
  font-size: var(--a-text-sm);
`;

/* The post is long: a taller field in the smaller text of the preview. */
export const PostEditor = styled(Textarea)`
  min-height: 220px;
  font-size: var(--a-text-sm);

  @media (max-width: 640px) {
    font-size: 16px;
  }
`;
