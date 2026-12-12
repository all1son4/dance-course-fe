import {
  ArrowLeft,
  CircleAlert,
  CircleCheck,
  Search,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import styled from "styled-components";

import { getLocalizedCountryOptions } from "@/constants/countries";
import type { ClientList, ClientListRow } from "@/db/client-base";
import type { PersonCard, PersonSearchResult } from "@/db/person-data";
import { erasableFrom, type PersonAccess } from "@/lib/admin/person-access";
import { personConfirmationText } from "@/lib/admin/person-key";

import { ADMIN_API_ENDPOINTS, RATE_LIMITED_STATUS_TEXT } from "../lib/admin.constants";
import { formatDate, plural } from "../lib/admin.utils";
import { requestAdminJson } from "../lib/admin-request";
import {
  CardLines,
  ClientCards,
  ClientsTable,
  ClientsToolbar,
  FormHistory,
  Handles,
  ListHead,
  NameButton,
  PersonFacts,
  PlainHandle,
  PlainList,
} from "../styles/clients.styles";
import { DangerText, DashedToggle } from "../styles/signup-forms.styles";
import { ConfirmDialog, useToast } from "../ui/feedback";
import { Fact, Input, Select } from "../ui/forms";
import {
  AdminButton,
  Callout,
  EmptyState,
  HandleLink,
  Meta,
  Muted,
  NetworkIcon,
  Panel,
  Row,
  Skeleton,
  Stack,
  TextButton,
} from "../ui/primitives";
import { CellPrimary, DataTable, TableScroller } from "../ui/table";

type ClientsWorkspaceProps = { onUnauthorized: () => void };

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

const COUNTRY_NAMES = new Map(
  getLocalizedCountryOptions("ru").map((country) => [country.value, country.label]),
);
const countryName = (code: string | null) =>
  code ? (COUNTRY_NAMES.get(code.toUpperCase()) ?? code) : null;

/** As the list names them: the name, else the Telegram handle, else the email. */
const personTitle = (person: { emails: string[]; names: string[]; telegram: string[] }) =>
  person.names[0] ??
  (person.telegram[0] ? `@${person.telegram[0]}` : null) ??
  person.emails[0] ??
  "Без имени";

const describeResult = ({ hasAnswer, hasPurchase }: PersonSearchResult) =>
  [hasPurchase && "покупки", hasAnswer && "анкеты"].filter(Boolean).join(" и ") ||
  "рассылки";

const describeBlock = (access: PersonAccess) =>
  access.endsAtIso
    ? `${access.title}: доступ до ${formatDate(access.endsAtIso)}`
    : `${access.title}: доступ ещё идёт, дата окончания пока неизвестна`;

/** Deletion is red text, not a filled button (admin rule). */
const EraseButton = styled(DangerText)`
  display: inline-flex;
  align-items: center;
  gap: 6px;

  svg {
    width: 15px;
    height: 15px;
  }
`;

const SubHeading = styled.h3`
  margin: 0;
  font-size: var(--a-text);
  font-weight: 650;
`;

/* ---------- The list ---------- */

type Who = "" | "buyers" | "forms";
type Order = "recent" | "name";
type ListFilters = {
  country: string;
  order: Order;
  product: string;
  query: string;
  who: Who;
};
const NO_FILTERS: ListFilters = {
  country: "",
  order: "recent",
  product: "",
  query: "",
  who: "",
};

const matchesQuery = (client: ClientListRow, query: string) => {
  const text = [client.name, client.email, client.instagram, client.telegram]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/u)
    .filter(Boolean)
    .every((word) => text.includes(word.replace(/^@+/u, "")));
};

const applyFilters = (clients: ClientListRow[], filters: ListFilters) =>
  clients
    .filter(
      (client) =>
        matchesQuery(client, filters.query) &&
        (filters.who !== "buyers" || client.buyer) &&
        (filters.who !== "forms" || !client.buyer) &&
        (!filters.product || client.filters.includes(filters.product)) &&
        (!filters.country || client.country === filters.country),
    )
    .sort((a, b) =>
      filters.order === "name"
        ? a.name.localeCompare(b.name, "ru")
        : b.lastActivityIso.localeCompare(a.lastActivityIso),
    );

/** Handles in a row are plain text: the row opens the card, the card has the links. */
const RowHandles = ({
  client,
  inline = false,
}: {
  client: ClientListRow;
  inline?: boolean;
}) =>
  client.instagram || client.telegram ? (
    <Handles $inline={inline}>
      {client.instagram && (
        <PlainHandle>
          <NetworkIcon network="instagram" />@{client.instagram}
        </PlainHandle>
      )}
      {client.telegram && (
        <PlainHandle>
          <NetworkIcon network="telegram" />@{client.telegram}
        </PlainHandle>
      )}
    </Handles>
  ) : inline ? null : (
    <Muted>Нет</Muted>
  );

const ClientRows = ({
  clients,
  onOpen,
}: {
  clients: ClientListRow[];
  onOpen: (key: string) => void;
}) => (
  <>
    <ClientsTable aria-label="Клиенты">
      <thead>
        <tr>
          <th>Имя</th>
          <th>Почта</th>
          <th>Соцсети</th>
        </tr>
      </thead>
      <tbody>
        {clients.map((client) => (
          <tr key={client.key} onClick={() => onOpen(client.key)}>
            <td>
              <NameButton type="button" onClick={() => onOpen(client.key)}>
                {client.name}
              </NameButton>
            </td>
            <td>{client.email ?? <Muted>Нет</Muted>}</td>
            <td>
              <RowHandles client={client} />
            </td>
          </tr>
        ))}
      </tbody>
    </ClientsTable>
    <ClientCards>
      {clients.map((client) => (
        <button key={client.key} type="button" onClick={() => onOpen(client.key)}>
          <strong>{client.name}</strong>
          <CardLines>
            <span data-summary>{client.summary}</span>
            {client.country && <small>{countryName(client.country)}</small>}
          </CardLines>
          <CardLines>
            {client.email && <span>{client.email}</span>}
            <RowHandles client={client} inline />
          </CardLines>
        </button>
      ))}
    </ClientCards>
  </>
);

const ClientsListPanel = ({
  busy,
  extras,
  filters,
  list,
  onFilters,
  onOpen,
}: {
  busy: boolean;
  extras: PersonSearchResult[];
  filters: ListFilters;
  list: ClientList | null;
  onFilters: (filters: ListFilters) => void;
  onOpen: (key: string) => void;
}) => {
  const [filtersOpen, setFiltersOpen] = useState(false);
  const shown = useMemo(
    () => (list ? applyFilters(list.clients, filters) : []),
    [list, filters],
  );
  const countries = useMemo(
    () =>
      [...new Set((list?.clients ?? []).flatMap((client) => client.country ?? []))]
        .map((code) => ({ code, name: countryName(code) ?? code }))
        .sort((a, b) => a.name.localeCompare(b.name, "ru")),
    [list],
  );
  const set = (patch: Partial<ListFilters>) => onFilters({ ...filters, ...patch });
  const narrowed = [filters.who, filters.product, filters.country].filter(Boolean).length;
  const searching = Boolean(filters.query.trim()) || narrowed > 0;
  const total = list?.clients.length ?? 0;

  return (
    <Panel title="Все клиенты">
      <Stack $gap={14}>
        <ClientsToolbar role="search" data-open={filtersOpen ? "" : undefined}>
          <div data-search>
            <Search aria-hidden />
            <Input
              type="search"
              aria-label="Поиск по клиентам"
              placeholder="Имя, почта, Instagram или Telegram"
              value={filters.query}
              onChange={(event) => set({ query: event.target.value })}
            />
          </div>
          <DashedToggle
            type="button"
            data-filters
            aria-pressed={filtersOpen || narrowed > 0}
            onClick={() => setFiltersOpen(!filtersOpen)}
          >
            <SlidersHorizontal aria-hidden />
            Фильтры{narrowed ? ` (${narrowed})` : ""}
          </DashedToggle>
          <Select
            aria-label="Кто"
            value={filters.who}
            onChange={(event) => set({ who: event.target.value as Who })}
          >
            <option value="">Все клиенты</option>
            <option value="buyers">Покупатели</option>
            <option value="forms">Без покупок</option>
          </Select>
          <Select
            aria-label="Продукт или поток"
            value={filters.product}
            onChange={(event) => set({ product: event.target.value })}
          >
            <option value="">Любой продукт</option>
            {list?.filters.map((option) => (
              <option key={option.key} value={option.key}>
                {option.label}
              </option>
            ))}
          </Select>
          <Select
            aria-label="Страна"
            value={filters.country}
            onChange={(event) => set({ country: event.target.value })}
          >
            <option value="">Любая страна</option>
            {countries.map((country) => (
              <option key={country.code} value={country.code}>
                {country.name}
              </option>
            ))}
          </Select>
        </ClientsToolbar>

        <ListHead>
          <p>
            {!list ? (
              "Загружаю…"
            ) : searching ? (
              <>
                Нашлось {shown.length} из {total}.{" "}
                <TextButton
                  type="button"
                  onClick={() => onFilters({ ...NO_FILTERS, order: filters.order })}
                >
                  Сбросить
                </TextButton>
              </>
            ) : (
              `Всего ${total}`
            )}
          </p>
          <Select
            aria-label="Порядок"
            value={filters.order}
            onChange={(event) => set({ order: event.target.value as Order })}
          >
            <option value="recent">Сначала недавние</option>
            <option value="name">По имени</option>
          </Select>
        </ListHead>

        {!list ? (
          <Stack $gap={8} aria-hidden>
            <Skeleton $height={44} />
            <Skeleton $height={44} />
            <Skeleton $height={44} />
          </Stack>
        ) : shown.length ? (
          <ClientRows clients={shown} onOpen={onOpen} />
        ) : (
          <EmptyState
            icon={<Search aria-hidden />}
            title="В базе никого не нашлось"
            text="Попробуй почту или ник без лишних слов, или сбрось фильтры."
            action={
              <AdminButton
                disabled={busy}
                onClick={() => onFilters({ ...NO_FILTERS, order: filters.order })}
              >
                Сбросить фильтры
              </AdminButton>
            }
          />
        )}

        {extras.length > 0 && (
          <Stack $gap={8}>
            <SubHeading>Вне базы</SubHeading>
            <Meta>
              Адреса из рассылок и записи без контактов: их тоже можно открыть и стереть.
            </Meta>
            <TableScroller>
              <DataTable aria-label="Найдено вне базы">
                <thead>
                  <tr>
                    <th>Имя</th>
                    <th>Почта</th>
                    <th>Что есть</th>
                    <th aria-label="Действия" />
                  </tr>
                </thead>
                <tbody>
                  {extras.map((found) => (
                    <tr key={found.key}>
                      <td data-label="Имя">
                        <CellPrimary>{found.name || "Без имени"}</CellPrimary>
                      </td>
                      <td data-label="Почта">{found.email || "Нет"}</td>
                      <td data-label="Что есть">{describeResult(found)}</td>
                      <td data-actions>
                        <AdminButton
                          size="sm"
                          disabled={busy}
                          onClick={() => onOpen(found.key)}
                        >
                          Открыть
                        </AdminButton>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </DataTable>
            </TableScroller>
          </Stack>
        )}
      </Stack>
    </Panel>
  );
};

/* ---------- The card ---------- */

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
  const { client } = person;

  return (
    <Stack $gap={16}>
      <Row>
        <AdminButton
          size="sm"
          icon={<ArrowLeft aria-hidden />}
          disabled={erasing}
          onClick={onBack}
        >
          К списку
        </AdminButton>
      </Row>

      <Panel
        title={personTitle(person)}
        description={
          client
            ? `В базе с ${formatDate(client.since.atIso)}, ${client.since.how}`
            : undefined
        }
      >
        <Stack $gap={16}>
          <PersonFacts>
            <Fact
              label={person.emails.length > 1 ? "Почты" : "Почта"}
              value={
                person.emails.length
                  ? person.emails.map((email) => <div key={email}>{email}</div>)
                  : "Нет"
              }
            />
            <Fact
              label="Соцсети"
              value={
                person.instagram.length + person.telegram.length ? (
                  <Handles>
                    {person.instagram.map((handle) => (
                      <HandleLink
                        key={`i:${handle}`}
                        handle={handle}
                        network="instagram"
                      />
                    ))}
                    {person.telegram.map((handle) => (
                      <HandleLink
                        key={`t:${handle}`}
                        handle={handle}
                        network="telegram"
                      />
                    ))}
                  </Handles>
                ) : (
                  "Нет"
                )
              }
            />
            {client && (
              <Fact label="Страна" value={countryName(client.country) ?? "Нет"} />
            )}
            {/* A client's other names are listed among the differences instead. */}
            {!client && person.names.length > 1 && (
              <Fact label="Имена" value={person.names.join(", ")} />
            )}
            {client && (
              <Fact
                label="Последнее действие"
                value={
                  <>
                    {formatDate(client.lastActivity.atIso)}
                    <small>{client.lastActivity.what}</small>
                  </>
                }
              />
            )}
            {client?.keptUntilIso && (
              <Fact
                label="Хранится до"
                value={
                  <>
                    {formatDate(client.keptUntilIso)}
                    {client.keptReason && (
                      <small>Оставлено на год: {client.keptReason}</small>
                    )}
                  </>
                }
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

          {client?.telegramOnly && (
            <Callout tone="info" title="Известен только по Telegram">
              Доступ выдан по старому приглашению без почты. «Мой доступ» этому человеку
              недоступен, пока у него нет почты.
            </Callout>
          )}

          {client && client.differences.length > 0 && (
            <Callout tone="info" title="В анкетах и оплатах другие данные">
              <PlainList>
                {client.differences.map((difference) => (
                  <li key={`${difference.label}:${difference.value}`}>
                    {difference.label}:{" "}
                    {difference.label === "Страна"
                      ? countryName(difference.value)
                      : difference.value}{" "}
                    <Muted>({difference.source})</Muted>
                  </li>
                ))}
              </PlainList>
            </Callout>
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

      {person.purchases.length > 0 && (
        <Panel title="Покупки">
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
        </Panel>
      )}

      {person.forms.length > 0 && (
        <Panel title="Анкеты">
          <FormHistory>
            {person.forms.map((line) => (
              <li
                key={`${line.atIso}:${line.form}`}
                data-removed={line.removedIso ? "" : undefined}
              >
                <strong>
                  {line.form}, набор «{line.round}»
                </strong>
                <span>
                  Отправлена {formatDate(line.atIso)},{" "}
                  {line.paid ? "оплачено" : "не оплачено"}
                </span>
                {line.removedIso && (
                  <small>
                    Ответы удалены {formatDate(line.removedIso)}, осталась эта строка
                  </small>
                )}
              </li>
            ))}
          </FormHistory>
        </Panel>
      )}

      <Panel title="Удаление по просьбе">
        <Stack $gap={12}>
          <Meta>
            Сотрутся имя, почта, ники, адрес, Telegram, анкеты с их историей и рассылки.
            От покупок останутся инвойс, дата, сумма, продукт и страна: их нужно хранить
            для бухгалтерии.
          </Meta>
          {blocked && <BlockedCallout person={person} />}
          <Row>
            <EraseButton
              type="button"
              disabled={blocked || busy}
              onClick={() => setConfirming(true)}
            >
              <Trash2 aria-hidden />
              Стереть данные
            </EraseButton>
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
          {person.forms.length > 0 && (
            <li>
              {person.forms.length}{" "}
              {plural(person.forms.length, "анкета", "анкеты", "анкет")} удалится вместе с
              историей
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

/* ---------- The section ---------- */

const SEARCH_DELAY_MS = 400;

/** «Клиенты»: the client base, a person's card, and erasure at their request. */
export const ClientsWorkspace = ({ onUnauthorized }: ClientsWorkspaceProps) => {
  const toast = useToast();
  const [list, setList] = useState<ClientList | null>(null);
  const [filters, setFilters] = useState<ListFilters>(NO_FILTERS);
  const [extras, setExtras] = useState<PersonSearchResult[]>([]);
  const [person, setPerson] = useState<PersonCard | null>(null);
  const [erased, setErased] = useState(false);
  const [busy, setBusy] = useState<"" | "erase" | "read">("");
  const sequence = useRef(0);
  const listScroll = useRef(0);

  const request = async <T,>(body: Record<string, string>) => {
    const result = await requestAdminJson<T>(ADMIN_API_ENDPOINTS.clients, {
      body,
      method: "POST",
    });
    if (result.unauthorized) onUnauthorized();
    return result;
  };

  const loadList = async () => {
    const result = await request<ClientList>({ action: "list" });
    if (result.ok) setList(result.data);
    else if (!result.unauthorized)
      toast({ title: errorText(result.errorCode), tone: "danger" });
  };

  useEffect(() => {
    void loadList();
    // The list loads once per visit; a change made here reloads it itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Waitlist addresses and lone records are not clients, but are still found.
  const query = filters.query.trim();
  useEffect(() => {
    if (query.length < 2) {
      setExtras([]);
      return;
    }
    const timer = setTimeout(async () => {
      const result = await request<{ people: PersonSearchResult[] }>({
        action: "search",
        query,
      });
      if (result.ok) {
        setExtras(
          result.data.people.filter((found) => !found.key.startsWith("customer:")),
        );
      }
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  // Only the latest answer may fill the screen; a failure is a toast.
  const send = async <T,>(
    kind: "erase" | "read",
    body: Record<string, string>,
  ): Promise<T | null> => {
    const current = ++sequence.current;
    setBusy(kind);
    const result = await request<T>({ action: kind, ...body });
    if (current !== sequence.current) return null;
    setBusy("");
    if (!result.ok && !result.unauthorized) {
      toast({ title: errorText(result.errorCode), tone: "danger" });
    }
    return result.ok ? result.data : null;
  };

  const open = async (key: string) => {
    if (!person) listScroll.current = window.scrollY;
    const data = await send<{ person: PersonCard }>("read", { key });
    if (!data) return;
    setErased(false);
    setPerson(data.person);
    window.scrollTo({ top: 0 });
  };

  const back = () => {
    setPerson(null);
    // The list comes back as it was left: same filters, same place.
    requestAnimationFrame(() => window.scrollTo({ top: listScroll.current }));
  };

  const erase = async () => {
    if (!person) return;
    const data = await send<{ status: string }>("erase", { key: person.key });
    if (!data) return;
    toast({ title: "Данные стёрты", tone: "success" });
    setPerson(null);
    setErased(true);
    setExtras([]);
    setFilters(NO_FILTERS);
    void loadList();
  };

  if (person) {
    return (
      <PersonDetails
        key={person.key}
        busy={busy !== ""}
        erasing={busy === "erase"}
        onBack={back}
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
      <ClientsListPanel
        busy={busy !== ""}
        extras={extras}
        filters={filters}
        list={list}
        onFilters={setFilters}
        onOpen={(key) => void open(key)}
      />
    </Stack>
  );
};
