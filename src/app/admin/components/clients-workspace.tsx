import { ArrowLeft, CircleAlert, CircleCheck, Search, Trash2 } from "lucide-react";
import { type FormEvent, useRef, useState } from "react";
import styled from "styled-components";

import type { PersonCard, PersonSearchResult } from "@/db/person-data";
import { erasableFrom, type PersonAccess } from "@/lib/admin/person-access";
import { personConfirmationText } from "@/lib/admin/person-key";

import { ADMIN_API_ENDPOINTS, RATE_LIMITED_STATUS_TEXT } from "../lib/admin.constants";
import { formatDate, plural } from "../lib/admin.utils";
import { requestAdminJson } from "../lib/admin-request";
import { SearchForm } from "../styles/workspace-shared.styles";
import { ConfirmDialog, useToast } from "../ui/feedback";
import { Fact, FactGrid, Input } from "../ui/forms";
import {
  AdminButton,
  Callout,
  EmptyState,
  HandleLink,
  Muted,
  Panel,
  Row,
  Stack,
  TextButton,
} from "../ui/primitives";
import { CellPrimary, DataTable, TableScroller } from "../ui/table";

type ClientsWorkspaceProps = { onUnauthorized: () => void };

const SubHeading = styled.h3`
  margin: 0;
  font-size: var(--a-text);
  font-weight: 650;
`;

/* Wider tiles than usual: an email fits on one line. */
const PersonFacts = styled(FactGrid)`
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr));
`;

const PlainList = styled.ul`
  display: grid;
  gap: 4px;
  margin: 0;
  padding-left: 18px;
  font-size: var(--a-text-sm);
`;

const ERROR_TEXTS: Record<string, string> = {
  blocked: "Стереть пока нельзя: доступ ещё идёт или оплата свежая.",
  network_error: "Нет связи. Проверь интернет и повтори.",
  not_found: "Сайт больше ничего не хранит об этом человеке.",
  rate_limited: RATE_LIMITED_STATUS_TEXT,
};
const errorText = (code: string) =>
  ERROR_TEXTS[code] ?? "Не получилось. Попробуй ещё раз через минуту.";

/** Everything outside the site the owner clears by hand; the site cannot reach it. */
const OUTSIDE_PLACES = [
  "Stripe: найти человека по почте, удалить клиента и попросить поддержку Stripe стереть данные его платежей",
  "Telegram: удалить уведомления о покупках из чата уведомлений",
  "Gmail: удалить переписку и письма с сайта",
  "Google Таблицы и Формы: старые списки, анкеты и скачанные отчёты",
];

const personTitle = (person: { emails: string[]; names: string[] }) =>
  person.names[0] ?? person.emails[0] ?? "Без имени";

const describeResult = ({ hasAnswer, hasPurchase }: PersonSearchResult) =>
  [hasPurchase && "покупки", hasAnswer && "анкеты"].filter(Boolean).join(" и ") ||
  "рассылки";

const describeBlock = (access: PersonAccess) =>
  access.endsAtIso
    ? `${access.title}: доступ до ${formatDate(access.endsAtIso)}`
    : `${access.title}: доступ ещё идёт, дата окончания пока неизвестна`;

/** Why the data cannot be erased yet, and from which day it can. */
const BlockedCallout = ({ person }: { person: PersonCard }) => {
  const from = erasableFrom(person);
  return (
    <Callout
      tone="warning"
      icon={<CircleAlert aria-hidden />}
      title={from ? `Стереть можно с ${formatDate(from)}` : "Стереть пока нельзя"}
    >
      <PlainList>
        {person.accesses
          .filter((access) => access.blocks)
          .map((access) => (
            <li key={`${access.title}:${access.endsAtIso}`}>{describeBlock(access)}</li>
          ))}
        {person.recentPaymentUntil && (
          <li>После последней оплаты ещё не прошла неделя</li>
        )}
      </PlainList>
    </Callout>
  );
};

const PersonDetails = ({
  busy,
  erasing,
  onBack,
  onErase,
  onOpen,
  person,
}: {
  busy: boolean;
  erasing: boolean;
  onBack: () => void;
  onErase: () => Promise<void>;
  onOpen: (key: string) => void;
  person: PersonCard;
}) => {
  const [confirming, setConfirming] = useState(false);
  const blocked =
    Boolean(person.recentPaymentUntil) || person.accesses.some((access) => access.blocks);
  const lostAccesses = person.accesses.filter((access) => !access.blocks);
  const paidCount = person.purchases.filter((purchase) => purchase.paid).length;

  return (
    <Stack $gap={16}>
      <Panel
        title={personTitle(person)}
        pinActions
        actions={
          <AdminButton
            size="sm"
            icon={<ArrowLeft aria-hidden />}
            disabled={erasing}
            onClick={onBack}
          >
            К поиску
          </AdminButton>
        }
      >
        <Stack $gap={18}>
          <PersonFacts>
            <Fact label="Почта" value={person.emails.join(", ") || "Нет"} />
            {person.names.length > 1 && (
              <Fact label="Имена" value={person.names.join(", ")} />
            )}
            {person.instagram.length > 0 && (
              <Fact
                label="Instagram"
                value={person.instagram.map((handle) => (
                  <div key={handle}>
                    <HandleLink handle={handle} network="instagram" />
                  </div>
                ))}
              />
            )}
            {person.telegram.length > 0 && (
              <Fact
                label="Telegram"
                value={person.telegram.map((handle) => (
                  <div key={handle}>
                    <HandleLink handle={handle} network="telegram" />
                  </div>
                ))}
              />
            )}
            <Fact
              label="Рассылки"
              value={
                person.unsubscribed
                  ? "Есть отписка"
                  : person.mailings > 0
                    ? `${person.mailings} ${plural(person.mailings, "запись", "записи", "записей")}`
                    : "Нет"
              }
            />
          </PersonFacts>

          {person.purchases.length > 0 && (
            <Stack $gap={8}>
              <SubHeading>Покупки</SubHeading>
              <TableScroller>
                <DataTable aria-label="Покупки человека">
                  <thead>
                    <tr>
                      <th>Дата</th>
                      <th>Покупка</th>
                      <th data-num>Сумма</th>
                      <th>Инвойс</th>
                    </tr>
                  </thead>
                  <tbody>
                    {person.purchases.map((purchase) => (
                      <tr key={purchase.id}>
                        <td data-label="Дата" data-nowrap>
                          {formatDate(purchase.atIso)}
                        </td>
                        <td data-label="Покупка">
                          <CellPrimary>{purchase.title}</CellPrimary>
                          {!purchase.paid && <Muted>Оплата не прошла</Muted>}
                        </td>
                        <td data-label="Сумма" data-num>
                          {purchase.amountLabel}
                        </td>
                        <td data-label="Инвойс">{purchase.invoiceNumber || "Нет"}</td>
                      </tr>
                    ))}
                  </tbody>
                </DataTable>
              </TableScroller>
            </Stack>
          )}

          {person.answers.length > 0 && (
            <Stack $gap={8}>
              <SubHeading>Анкеты</SubHeading>
              <PlainList>
                {person.answers.map((answer) => (
                  <li key={answer.id}>
                    {answer.title}, {formatDate(answer.atIso)}
                  </li>
                ))}
              </PlainList>
            </Stack>
          )}

          {person.sameTelegram.length > 0 && (
            <Callout tone="info" title="Тот же Telegram на другой почте">
              Это может быть тот же человек или кто-то, кому подарили доступ. Вместе не
              стирается, открой и проверь:
              <PlainList>
                {person.sameTelegram.map((other) => (
                  <li key={other.key}>
                    <TextButton
                      type="button"
                      disabled={busy}
                      onClick={() => onOpen(other.key)}
                    >
                      {other.label}
                    </TextButton>
                  </li>
                ))}
              </PlainList>
            </Callout>
          )}
        </Stack>
      </Panel>

      <Panel
        title="Удаление данных по просьбе"
        description="Сотрутся имя, почта, ники, адрес, Telegram, анкеты и рассылки. От покупок останутся инвойс, дата, сумма, продукт и страна: их нужно хранить для бухгалтерии."
      >
        <Stack $gap={14}>
          {blocked && <BlockedCallout person={person} />}
          <Row>
            <AdminButton
              variant="danger"
              icon={<Trash2 aria-hidden />}
              disabled={blocked || busy}
              onClick={() => setConfirming(true)}
            >
              Стереть данные
            </AdminButton>
          </Row>
        </Stack>
      </Panel>

      <ConfirmDialog
        busy={erasing}
        confirmLabel="Стереть навсегда"
        description="Вернуть данные будет нельзя."
        onCancel={() => setConfirming(false)}
        onConfirm={() => void onErase()}
        open={confirming}
        requireText={personConfirmationText(person)}
        title={`Стереть данные: ${personTitle(person)}?`}
        tone="danger"
      >
        <PlainList>
          {paidCount > 0 && (
            <li>
              {paidCount} {plural(paidCount, "покупка", "покупки", "покупок")}: в списке
              останется «Данные стёрты»
            </li>
          )}
          {person.answers.length > 0 && (
            <li>
              {person.answers.length}{" "}
              {plural(person.answers.length, "анкета", "анкеты", "анкет")} удалится
              целиком
            </li>
          )}
          {person.unsubscribed && (
            <li>Почта останется только в списке отписавшихся, чтобы больше не писать</li>
          )}
        </PlainList>
        {lostAccesses.length > 0 && (
          <Callout
            tone="warning"
            icon={<CircleAlert aria-hidden />}
            title="Есть доступ без даты окончания"
          >
            {lostAccesses.map((access) => access.title).join(", ")}. Если человек уже в
            канале, он там останется, но новую ссылку получить не сможет. Неоткрытый
            доступ пропадёт.
          </Callout>
        )}
      </ConfirmDialog>
    </Stack>
  );
};

/** «Клиенты»: find a person, see what the site keeps, erase it at their request. */
export const ClientsWorkspace = ({ onUnauthorized }: ClientsWorkspaceProps) => {
  const toast = useToast();
  const [query, setQuery] = useState("");
  const [people, setPeople] = useState<PersonSearchResult[] | null>(null);
  const [person, setPerson] = useState<PersonCard | null>(null);
  const [erased, setErased] = useState(false);
  const [busy, setBusy] = useState<"" | "erase" | "read" | "search">("");
  const sequence = useRef(0);

  // Only the latest answer may fill the screen; a failure is a toast.
  const send = async <T,>(
    kind: "erase" | "read" | "search",
    body: Record<string, string>,
  ): Promise<T | null> => {
    const current = ++sequence.current;
    setBusy(kind);
    const result = await requestAdminJson<T>(ADMIN_API_ENDPOINTS.clients, {
      body: { action: kind, ...body },
      method: "POST",
    });
    if (current !== sequence.current) return null;
    setBusy("");
    if (result.unauthorized) onUnauthorized();
    else if (!result.ok) toast({ title: errorText(result.errorCode), tone: "danger" });
    return result.ok ? result.data : null;
  };

  const search = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = await send<{ people: PersonSearchResult[] }>("search", { query });
    if (!data) return;
    setErased(false);
    setPerson(null);
    setPeople(data.people);
  };

  const open = async (key: string) => {
    const data = await send<{ person: PersonCard }>("read", { key });
    if (data) setPerson(data.person);
  };

  const erase = async () => {
    if (!person) return;
    const data = await send<{ status: string }>("erase", { key: person.key });
    if (!data) return;
    toast({ title: "Данные стёрты", tone: "success" });
    setPerson(null);
    setPeople(null);
    setQuery("");
    setErased(true);
  };

  if (person) {
    return (
      <PersonDetails
        key={person.key}
        busy={busy !== ""}
        erasing={busy === "erase"}
        onBack={() => setPerson(null)}
        onErase={erase}
        onOpen={(key) => void open(key)}
        person={person}
      />
    );
  }

  return (
    <Stack $gap={16}>
      {erased && (
        <Callout
          tone="success"
          icon={<CircleCheck aria-hidden />}
          title="Осталось удалить вручную"
        >
          <PlainList>
            {OUTSIDE_PLACES.map((place) => (
              <li key={place}>{place}</li>
            ))}
          </PlainList>
        </Callout>
      )}
      <Panel title="Найти человека">
        <Stack $gap={14}>
          <SearchForm role="search" onSubmit={(event) => void search(event)}>
            <div>
              <Search aria-hidden />
              <Input
                type="search"
                aria-label="Поиск человека"
                value={query}
                placeholder="Имя, email, Instagram или Telegram"
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>
            <AdminButton
              type="submit"
              disabled={!query.trim() || busy !== ""}
              loading={busy === "search"}
            >
              Найти
            </AdminButton>
          </SearchForm>

          {people?.length === 0 && (
            <EmptyState
              icon={<Search aria-hidden />}
              title="Никого не нашлось"
              text="Попробуй почту или ник без лишних слов."
            />
          )}
          {people && people.length > 0 && (
            <TableScroller>
              <DataTable aria-label="Найденные люди">
                <thead>
                  <tr>
                    <th>Имя</th>
                    <th>Почта</th>
                    <th>Что есть</th>
                    <th aria-label="Действия" />
                  </tr>
                </thead>
                <tbody>
                  {people.map((found) => (
                    <tr key={found.key}>
                      <td data-label="Имя">
                        <CellPrimary>{found.name || "Без имени"}</CellPrimary>
                      </td>
                      <td data-label="Почта">{found.email || "Нет"}</td>
                      <td data-label="Что есть">{describeResult(found)}</td>
                      <td data-actions>
                        <AdminButton
                          size="sm"
                          disabled={busy !== ""}
                          onClick={() => void open(found.key)}
                        >
                          Открыть
                        </AdminButton>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </DataTable>
            </TableScroller>
          )}
        </Stack>
      </Panel>
    </Stack>
  );
};
