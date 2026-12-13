import { CircleAlert, Unlink, UsersRound } from "lucide-react";
import { useState } from "react";
import styled from "styled-components";

import type { SimilarPairView } from "@/db/client-similar";
import type { PersonCard } from "@/db/person-data";

import { formatDate } from "../lib/admin.utils";
import { SheetDialog } from "../ui/feedback";
import {
  AdminButton,
  Badge,
  Callout,
  Meta,
  Muted,
  Panel,
  Row,
  Stack,
  TextButton,
} from "../ui/primitives";

/*
 * Duplicates and joining (owner decisions 2026-12-12, mockups approved): two
 * labelled levels with what matched, never joined by themselves; the compare
 * window shows both people side by side; «Разъединить» puts a record back.
 */

export const LevelBadge = ({ level }: { level: "maybe" | "sure" }) =>
  level === "sure" ? (
    <Badge $tone="warning">Почти наверняка один человек</Badge>
  ) : (
    <Badge $tone="neutral">Возможно, один человек</Badge>
  );

const PairRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  padding: 12px 14px;
  border-radius: var(--a-radius-sm);
  background: var(--a-surface-sunken);
  font-size: var(--a-text-sm);

  > div:first-child {
    display: grid;
    gap: 3px;
    min-width: 0;
    overflow-wrap: anywhere;
  }
`;

const Folded = styled.details`
  font-size: var(--a-text-sm);

  summary {
    color: var(--a-ink-2);
    font-weight: 600;
    cursor: pointer;
  }

  > div {
    display: grid;
    gap: 8px;
    margin-top: 10px;
  }
`;

const PairNames = ({
  onOpen,
  pair,
}: {
  onOpen: (key: string) => void;
  pair: SimilarPairView;
}) => (
  <span>
    <TextButton type="button" onClick={() => onOpen(pair.a.key)}>
      {pair.a.name}
    </TextButton>{" "}
    и{" "}
    <TextButton type="button" onClick={() => onOpen(pair.b.key)}>
      {pair.b.name}
    </TextButton>
  </span>
);

/** «Похожие записи»: every pair worth a look, and the pairs marked «разные люди». */
export const SimilarPanel = ({
  busy,
  dismissed,
  onCompare,
  onDistinct,
  onOpen,
  pairs,
}: {
  busy: boolean;
  dismissed: SimilarPairView[];
  onCompare: (pair: SimilarPairView) => void;
  onDistinct: (pair: SimilarPairView, on: boolean) => void;
  onOpen: (key: string) => void;
  pairs: SimilarPairView[];
}) => (
  <Panel
    title="Похожие записи"
    description="Записи, которые могут быть одним человеком. Сайт сам ничего не объединяет: сравни и реши."
  >
    <Stack $gap={12}>
      {pairs.length === 0 && <Meta>Похожих записей нет.</Meta>}
      {pairs.map((pair) => (
        <PairRow key={`${pair.a.key}|${pair.b.key}`}>
          <div>
            <Row $gap={8}>
              <PairNames pair={pair} onOpen={onOpen} />
              <LevelBadge level={pair.level} />
            </Row>
            {pair.reasons.map((reason) => (
              <Muted key={reason}>{reason}</Muted>
            ))}
          </div>
          <Row $gap={8}>
            <AdminButton size="sm" disabled={busy} onClick={() => onCompare(pair)}>
              Сравнить
            </AdminButton>
            <AdminButton
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => onDistinct(pair, true)}
            >
              Это разные люди
            </AdminButton>
          </Row>
        </PairRow>
      ))}
      {dismissed.length > 0 && (
        <Folded>
          <summary>Отмечены как разные люди ({dismissed.length})</summary>
          <div>
            {dismissed.map((pair) => (
              <PairRow key={`${pair.a.key}|${pair.b.key}`}>
                <div>
                  <PairNames pair={pair} onOpen={onOpen} />
                  <Muted>Подсказка больше не появляется</Muted>
                </div>
                <AdminButton
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => onDistinct(pair, false)}
                >
                  Вернуть
                </AdminButton>
              </PairRow>
            ))}
          </div>
        </Folded>
      )}
    </Stack>
  </Panel>
);

/** In a person's card: the pairs they are part of. */
export const CardSimilar = ({
  busy,
  onCompare,
  onDistinct,
  onOpen,
  pairs,
  selfKey,
}: {
  busy: boolean;
  onCompare: (pair: SimilarPairView) => void;
  onDistinct: (pair: SimilarPairView, on: boolean) => void;
  onOpen: (key: string) => void;
  pairs: SimilarPairView[];
  selfKey: string;
}) =>
  pairs.length ? (
    <Panel title="Похоже на другую запись">
      <Stack $gap={14}>
        {pairs.map((pair) => {
          const other = pair.a.key === selfKey ? pair.b : pair.a;
          return (
            <Stack key={other.key} $gap={8}>
              <LevelBadge level={pair.level} />
              <Meta>
                <TextButton type="button" onClick={() => onOpen(other.key)}>
                  {other.name}
                </TextButton>
                {other.email ? `, ${other.email}` : ""}
              </Meta>
              <Stack $gap={2}>
                {pair.reasons.map((reason) => (
                  <Muted key={reason} style={{ fontSize: "var(--a-text-sm)" }}>
                    {reason}
                  </Muted>
                ))}
              </Stack>
              <Row>
                <AdminButton
                  size="sm"
                  icon={<UsersRound aria-hidden />}
                  disabled={busy}
                  onClick={() => onCompare(pair)}
                >
                  Сравнить и объединить
                </AdminButton>
                <AdminButton
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => onDistinct(pair, true)}
                >
                  Это разные люди
                </AdminButton>
              </Row>
            </Stack>
          );
        })}
      </Stack>
    </Panel>
  ) : null;

const LinkedRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px 12px;
  padding: 10px 12px;
  border-radius: var(--a-radius-sm);
  background: var(--a-surface-sunken);
  font-size: var(--a-text-sm);

  > div {
    display: grid;
    min-width: 0;
    overflow-wrap: anywhere;
  }
`;

/** In a joined person's card: the records joined to the main one. */
export const LinkedRecords = ({
  busy,
  linked,
  onUnmerge,
}: {
  busy: boolean;
  linked: NonNullable<PersonCard["client"]>["linked"];
  onUnmerge: (record: NonNullable<PersonCard["client"]>["linked"][number]) => void;
}) =>
  linked.length ? (
    <Panel
      title="Объединённые записи"
      description="Одна карточка, «Мой доступ» по любой почте и одно письмо в рассылке. Разъединить можно в любой момент, всё вернётся как было."
    >
      <Stack $gap={8}>
        {linked.map((record) => (
          <LinkedRow key={record.key}>
            <div>
              <strong>{record.email ?? record.name}</strong>
              <Muted>
                {record.name}
                {record.purchases ? `, покупок: ${record.purchases}` : ", без покупок"}
              </Muted>
            </div>
            <AdminButton
              size="sm"
              variant="ghost"
              icon={<Unlink aria-hidden />}
              disabled={busy}
              onClick={() => onUnmerge(record)}
            >
              Разъединить
            </AdminButton>
          </LinkedRow>
        ))}
      </Stack>
    </Panel>
  ) : null;

/* ---------- The compare window ---------- */

const CompareGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;

  @media (max-width: 640px) {
    grid-template-columns: minmax(0, 1fr);
  }
`;

const CompareCard = styled.label<{ $chosen: boolean }>`
  display: grid;
  gap: 10px;
  align-content: start;
  min-width: 0;
  padding: 14px 16px;
  border: 1px solid
    ${({ $chosen }) => ($chosen ? "var(--a-ink)" : "var(--a-border-strong)")};
  border-radius: var(--a-radius);
  box-shadow: ${({ $chosen }) => ($chosen ? "inset 0 0 0 1px var(--a-ink)" : "none")};
  cursor: pointer;

  header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px;
  }

  header strong {
    font-size: var(--a-text-md);
    overflow-wrap: anywhere;
  }

  input {
    width: 18px;
    height: 18px;
    margin: 2px 0 0;
    accent-color: var(--a-ink);
  }

  dl {
    display: grid;
    grid-template-columns: minmax(84px, auto) minmax(0, 1fr);
    gap: 4px 10px;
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

  [data-same] {
    color: var(--a-warning);
    font-weight: 600;
  }

  > small {
    color: var(--a-ink-3);
    font-size: var(--a-text-xs);
  }
`;

const lower = (values: string[]) => values.map((value) => value.toLowerCase());

const CompareSide = ({
  chosen,
  onChoose,
  other,
  person,
}: {
  chosen: boolean;
  onChoose: () => void;
  other: PersonCard;
  person: PersonCard;
}) => {
  const title =
    person.names[0] ??
    person.emails[0] ??
    (person.telegram[0] ? `@${person.telegram[0]}` : "Без имени");
  const shared = (mine: string[], theirs: string[]) =>
    mine.some((value) => lower(theirs).includes(value.toLowerCase()))
      ? { "data-same": "" }
      : {};
  return (
    <CompareCard $chosen={chosen}>
      <header>
        <strong>{title}</strong>
        <input
          type="radio"
          name="merge-main"
          aria-label={`Главная запись: ${title}`}
          checked={chosen}
          onChange={onChoose}
        />
      </header>
      <dl>
        <dt>Почта</dt>
        <dd>{person.emails.join(", ") || "Нет"}</dd>
        <dt>Instagram</dt>
        <dd {...shared(person.instagram, other.instagram)}>
          {person.instagram.map((handle) => `@${handle}`).join(", ") || "Нет"}
        </dd>
        <dt>Telegram</dt>
        <dd {...shared(person.telegram, other.telegram)}>
          {person.telegram.map((handle) => `@${handle}`).join(", ") || "Нет"}
        </dd>
        <dt>В базе с</dt>
        <dd>{person.client ? formatDate(person.client.since.atIso) : "Нет"}</dd>
        <dt>Покупки</dt>
        <dd>
          {person.purchases.filter((purchase) => purchase.paid).length
            ? person.purchases
                .filter((purchase) => purchase.paid)
                .map((purchase) => (
                  <div key={purchase.id}>
                    {purchase.title}, {formatDate(purchase.atIso)}
                  </div>
                ))
            : "Нет"}
        </dd>
        <dt>Анкеты</dt>
        <dd>
          {person.forms.length
            ? person.forms.map((line) => (
                <div key={`${line.atIso}:${line.form}`}>
                  {line.form}, «{line.round}»
                </div>
              ))
            : "Нет"}
        </dd>
      </dl>
      <small>
        {chosen
          ? "Имя и контакты этой записи будут в карточке"
          : "Станет частью карточки"}
      </small>
    </CompareCard>
  );
};

/**
 * «Один это человек?»: both people side by side, the main one chosen (by default
 * the one with purchases), what changes said plainly, and a single «Объединить».
 */
export const MergeDialog = ({
  busy,
  left,
  onClose,
  onMerge,
  pair,
  right,
}: {
  busy: boolean;
  left: PersonCard;
  onClose: () => void;
  onMerge: (mainKey: string, otherKey: string) => void;
  pair: SimilarPairView;
  right: PersonCard;
}) => {
  const paid = (person: PersonCard) =>
    person.purchases.filter((purchase) => purchase.paid).length;
  const [main, setMain] = useState<"left" | "right">(
    paid(right) > paid(left) ? "right" : "left",
  );
  const mainCard = main === "left" ? left : right;
  const otherCard = main === "left" ? right : left;
  return (
    <SheetDialog
      open
      busy={busy}
      title="Один это человек?"
      onClose={onClose}
      footer={
        <AdminButton
          variant="primary"
          icon={<UsersRound aria-hidden />}
          loading={busy}
          onClick={() => onMerge(mainCard.key, otherCard.key)}
        >
          Объединить
        </AdminButton>
      }
    >
      <Stack $gap={14}>
        <Row>
          <LevelBadge level={pair.level} />
        </Row>
        <Stack $gap={2}>
          {pair.reasons.map((reason) => (
            <Muted key={reason}>{reason}</Muted>
          ))}
        </Stack>
        <CompareGrid>
          <CompareSide
            person={left}
            other={right}
            chosen={main === "left"}
            onChoose={() => setMain("left")}
          />
          <CompareSide
            person={right}
            other={left}
            chosen={main === "right"}
            onChoose={() => setMain("right")}
          />
        </CompareGrid>
        <Callout tone="warning" icon={<CircleAlert aria-hidden />} title="Что изменится">
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            <li>«Мой доступ» по любой из почт покажет покупки обеих записей.</li>
            <li>Счёт потоков и штампы станут общими, письмо рассылки придёт одно.</li>
            <li>Доступы в Telegram и счета не меняются.</li>
            <li>Разъединить можно в карточке, всё вернётся как было.</li>
          </ul>
        </Callout>
      </Stack>
    </SheetDialog>
  );
};
