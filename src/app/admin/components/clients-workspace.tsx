import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Search,
  Settings2,
  SlidersHorizontal,
  Trash2,
  UserRoundPlus,
  X,
} from "lucide-react";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import styled from "styled-components";

import { getLocalizedCountryOptions } from "@/constants/countries";
import type { ClientList, ClientListRow } from "@/db/client-base";
import type { SimilarPairView } from "@/db/client-similar";
import type { ClientMark } from "@/db/client-tools";
import type {
  ClientChoiceField,
  PersonCard,
  PersonFieldChoice,
  PersonSearchResult,
} from "@/db/person-data";
import {
  historyDayWords,
  type HistoryEntry,
  type HistoryEntryInput,
  type HistoryEvent,
  type HistoryItem,
  historyToday,
  sortHistory,
} from "@/lib/admin/client-history";
import { erasableFrom, type PersonAccess } from "@/lib/admin/person-access";
import { personConfirmationText } from "@/lib/admin/person-key";

import { type CardData, type RowMarks, useClientCard } from "../hooks/use-client-card";
import { ADMIN_API_ENDPOINTS, RATE_LIMITED_STATUS_TEXT } from "../lib/admin.constants";
import { formatDate, plural } from "../lib/admin.utils";
import { clientCardHref } from "../lib/admin-deep-link";
import { requestAdminJson } from "../lib/admin-request";
import {
  applyFilters,
  dropGoneMark,
  facetOptions,
  type ListFilters,
  markValues,
  NO_FILTERS,
  NO_MARKS,
  type Order,
  ORDERS,
  passes,
  type Who,
} from "../lib/client-list";
import {
  type ClientsTab,
  readListMemory,
  rememberList,
  type RepeatEntry,
} from "../lib/client-list-memory";
import {
  CardBar,
  CardLines,
  ChoiceActions,
  ChoiceGroups,
  ChoiceHead,
  ChoiceRow,
  ClientCards,
  ClientsRoot,
  ClientsTable,
  ClientsToolbar,
  FormHistory,
  Handles,
  HighlightLines,
  ListHead,
  NameLine,
  NameLink,
  PendingRing,
  PlainList,
  SortList,
  SortRoot,
  SortTrigger,
  SpokenNote,
  StepButton,
  StepCount,
  StepsDock,
  StepsInline,
} from "../styles/clients.styles";
import { DangerText, DashedToggle } from "../styles/signup-forms.styles";
import {
  WorkspaceGrid,
  WorkspacePrimary,
  WorkspaceSecondary,
} from "../styles/workspace-shared.styles";
import { ConfirmDialog, useToast } from "../ui/feedback";
import { Field, Input, Select } from "../ui/forms";
import {
  AdminButton,
  Callout,
  Disclosure,
  EmptyState,
  IconButton,
  Meta,
  Muted,
  NetworkIcon,
  Panel,
  Row,
  SegmentedTabs,
  Skeleton,
  Stack,
  TextButton,
} from "../ui/primitives";
import { CellPrimary, CellSecondary, DataTable, TableScroller } from "../ui/table";
import { CountryFlag, CountryValue, type HeadFact, PersonHead } from "./client-card-head";
import { PurchaseRows } from "./client-card-purchases";
import { ContactItem, selectingText } from "./client-contact";
import {
  type AnswerRef,
  ContactLine,
  HistoryPanel,
  type HistoryPanelProps,
} from "./client-history";
import { CardSimilar, LinkedRecords, MergeDialog, SimilarPanel } from "./client-merge";
import {
  ContactsDialog,
  type ContactsDraft,
  MarkChips,
  MarksDialog,
  NoteEditor,
  type SimilarClientView,
  UnsavedNoteDialog,
  type UnsavedWhat,
} from "./client-tools";
import { InvoiceButton } from "./invoice-button";
import { plainClick } from "./person-link";

type ClientsWorkspaceProps = {
  /** A person's card is open: the section's own description steps aside. */
  onCardChange?: (open: boolean) => void;
  /** Opens a purchase in «Покупки» by its payment. */
  onOpenAnswer: (ref: AnswerRef) => void;
  onOpenPurchase: (paymentIntentId: string) => void;
  onUnauthorized: () => void;
  /** A note or a history entry typed but not saved: another section asks first. */
  onUnsavedChange?: (
    unsaved: { save: () => Promise<boolean>; what: UnsavedWhat } | null,
  ) => void;
};

const ERROR_TEXTS: Record<string, string> = {
  already_merged: "Эти записи уже один человек.",
  not_merged: "Эта запись уже отдельная.",
  mark_exists: "Такая метка уже есть.",
  mark_label_invalid: "Название метки: от 1 до 40 знаков.",
  text_too_long: "Слишком длинная заметка: до 4000 знаков.",
  blocked: "Стереть пока нельзя: доступ ещё идёт или оплата свежая.",
  network_error: "Нет связи. Проверь интернет и повтори.",
  not_found: "Сайт больше ничего не хранит об этом человеке.",
  telegram_invalid:
    "Это не ник Telegram: в нике только латинские буквы, цифры и «_», без пробелов.",
  instagram_invalid:
    "Это не ник Instagram: в нике только латинские буквы, цифры, «.» и «_», без пробелов.",
  fullName_invalid: "Имя пустое или длиннее 120 знаков.",
  country_invalid: "Такой страны нет в списке.",
  rate_limited: RATE_LIMITED_STATUS_TEXT,
  history_channel_invalid: "Выбери канал.",
  history_day_invalid: "Такого дня быть не может: выбери день не позже сегодняшнего.",
  history_text_required: "Напиши, что было.",
  history_text_too_long: "Слишком длинная запись: до 500 знаков.",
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

const peopleWord = (count: number) => plural(count, "человек", "человека", "человек");

/**
 * The order as a word in the sentence over the list: the word opens a small menu; arrows
 * move in it, Escape and a click elsewhere close it.
 */
const SortMenu = ({
  onChange,
  value,
}: {
  onChange: (order: Order) => void;
  value: Order;
}) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLSpanElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const current = ORDERS.find((order) => order.id === value) ?? ORDERS[0]!;

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) {
        setOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    // The opened menu answers the press: its chosen item takes the focus.
    itemRefs.current[ORDERS.indexOf(current)]?.focus();
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, current]);

  const move = (event: ReactKeyboardEvent, index: number) => {
    const delta = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (!delta) return;
    event.preventDefault();
    itemRefs.current[(index + delta + ORDERS.length) % ORDERS.length]?.focus();
  };

  return (
    <SortRoot ref={rootRef}>
      <SortTrigger
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {current.phrase}
        <ChevronDown aria-hidden />
      </SortTrigger>
      {open && (
        <SortList role="menu" aria-label="Порядок списка">
          {ORDERS.map((order, index) => (
            <button
              key={order.id}
              ref={(element) => {
                itemRefs.current[index] = element;
              }}
              type="button"
              role="menuitemradio"
              aria-checked={order.id === value}
              onKeyDown={(event) => move(event, index)}
              onClick={() => {
                onChange(order.id);
                setOpen(false);
                triggerRef.current?.focus();
              }}
            >
              <Check aria-hidden />
              {order.label}
            </button>
          ))}
        </SortList>
      )}
    </SortRoot>
  );
};

/** «14 сентября 2026»: the day without the «г.» tail, for short lines. */
const shortDate = (iso: string) => formatDate(iso).replace(/\s*г\.$/u, "");

/** Genitive after «из»: из 21 покупки, из 3 покупок. */
const ofPurchases = (count: number) =>
  count % 10 === 1 && count % 100 !== 11 ? "покупки" : "покупок";

/**
 * What the list says of a person in two lines (readable at a glance, no run-on
 * sentence): a small label of what and when, then the thing.
 */
const highlightLines = ({ highlight, purchases }: ClientListRow) => {
  const when = shortDate(highlight.atIso);
  switch (highlight.kind) {
    case "purchase":
      return {
        label: `${purchases > 1 ? `Последняя из ${purchases} ${ofPurchases(purchases)}` : "Покупка"}, ${when}`,
        value: highlight.title,
      };
    case "invitation":
      return { label: `Приглашение, ${when}`, value: highlight.title };
    case "form":
      return {
        label: `Анкета, ${when}`,
        value: `${highlight.form}, набор «${highlight.round}»`,
      };
    case "added":
      return { label: `В базе с ${when}`, value: "Добавлено вручную" };
    default:
      return { label: `В базе с ${when}`, value: "Без покупок и анкет" };
  }
};

/** What and when, then the thing; under it the admin's last contact, if there was one. */
const Highlight = ({ client }: { client: ClientListRow }) => {
  const { label, value } = highlightLines(client);
  return (
    <HighlightLines>
      <small>{label}</small>
      <span>{value}</span>
      {client.lastContact && (
        <ContactLine
          channel={client.lastContact.channel}
          day={client.lastContact.day}
          today={historyToday()}
        />
      )}
    </HighlightLines>
  );
};

const rowMarks = (key: string, marks: RowMarks) => ({
  "data-came-back": (marks.cameBack && key === marks.lastSeen) || undefined,
  "data-client-key": key,
  "data-last-seen": key === marks.lastSeen || undefined,
});

/** The person's name as the card's link, with the ring while the card is on the way. */
const NameOpener = ({
  name,
  onOpen,
  personKey,
  pending,
}: {
  name: string;
  onOpen: (key: string) => void;
  personKey: string;
  pending: boolean;
}) => (
  <NameLine>
    <NameLink
      href={clientCardHref(personKey)}
      onClick={(event) => {
        if (!plainClick(event)) return;
        event.preventDefault();
        onOpen(personKey);
      }}
    >
      {name}
    </NameLink>
    {pending && <PendingRing aria-hidden />}
  </NameLine>
);

/** A row's handles, the same as everywhere: a click copies, the mark opens the network. */
const RowHandles = ({
  client,
  inline = false,
}: {
  client: ClientListRow;
  inline?: boolean;
}) =>
  client.instagram || client.telegram ? (
    <Handles $inline={inline}>
      {client.instagram && <ContactItem network="instagram" value={client.instagram} />}
      {client.telegram && <ContactItem network="telegram" value={client.telegram} />}
    </Handles>
  ) : inline ? null : (
    <Muted>Нет</Muted>
  );

const RowEmail = ({ email, more = 0 }: { email: string; more?: number }) => (
  <span>
    <ContactItem network="email" value={email} />
    {more > 0 && <Muted> и ещё {more}</Muted>}
  </span>
);

const ClientRows = ({
  clients,
  marks,
  onOpen,
  rowState,
}: {
  clients: ClientListRow[];
  marks: ClientMark[];
  onOpen: (key: string) => void;
  rowState: RowMarks;
}) => {
  // The row opens the card, unless the click ended a selection of its text or landed
  // on something of its own (the name link, a contact to copy).
  const openRow = (event: ReactMouseEvent, key: string) => {
    const target = event.target as Element;
    if (selectingText() || target.closest("a, button, [role='button']")) return;
    onOpen(key);
  };
  return (
    <>
      <ClientsTable aria-label="Клиенты">
        <thead>
          <tr>
            <th>Имя</th>
            <th>Почта</th>
            <th>Соцсети</th>
            <th>Последнее</th>
          </tr>
        </thead>
        <tbody>
          {clients.map((client) => (
            <tr
              key={client.key}
              {...rowMarks(client.key, rowState)}
              onClick={(event) => openRow(event, client.key)}
            >
              <td>
                <Stack $gap={4}>
                  <NameOpener
                    name={client.name}
                    personKey={client.key}
                    pending={rowState.loading === client.key}
                    onOpen={onOpen}
                  />
                  <MarkChips ids={client.markIds} marks={marks} />
                </Stack>
              </td>
              <td>
                {client.email ? (
                  <RowEmail email={client.email} more={client.otherEmails.length} />
                ) : (
                  <Muted>Нет</Muted>
                )}
              </td>
              <td>
                <RowHandles client={client} />
              </td>
              <td>
                <Highlight client={client} />
              </td>
            </tr>
          ))}
        </tbody>
      </ClientsTable>
      <ClientCards>
        {clients.map((client) => (
          <article
            key={client.key}
            {...rowMarks(client.key, rowState)}
            onClick={(event) => openRow(event, client.key)}
          >
            <span data-head>
              <NameOpener
                name={client.name}
                personKey={client.key}
                pending={rowState.loading === client.key}
                onOpen={onOpen}
              />
              {client.country && <small>{countryName(client.country)}</small>}
            </span>
            <MarkChips ids={client.markIds} marks={marks} />
            <Highlight client={client} />
            <CardLines>
              {client.email && (
                <RowEmail email={client.email} more={client.otherEmails.length} />
              )}
              <RowHandles client={client} inline />
            </CardLines>
          </article>
        ))}
      </ClientCards>
    </>
  );
};

const ClientsListPanel = ({
  busy,
  extras,
  filters,
  list,
  onAdd,
  onFilters,
  onMarksSettings,
  onOpen,
  rowState,
  shown,
}: {
  busy: boolean;
  extras: PersonSearchResult[];
  filters: ListFilters;
  list: ClientList | null;
  onAdd: () => void;
  onFilters: (filters: ListFilters) => void;
  onMarksSettings: () => void;
  onOpen: (key: string) => void;
  rowState: RowMarks;
  shown: ClientListRow[];
}) => {
  const [filtersOpen, setFiltersOpen] = useState(false);
  const facets = useMemo(() => {
    const clients = list?.clients ?? [];
    const productLabels = new Map(
      list?.filters.map((option) => [option.key, option.label]),
    );
    const markLabels = new Map(list?.marks.map((mark) => [mark.id, mark.label]));
    const who = new Map<string, number>();
    for (const client of clients) {
      if (!passes(client, filters, "who")) continue;
      const key = client.buyer ? "buyers" : "forms";
      who.set(key, (who.get(key) ?? 0) + 1);
    }
    return {
      countries: facetOptions(
        clients,
        filters,
        "country",
        (client) => (client.country ? [client.country] : []),
        (code) => countryName(code) ?? code,
      ),
      // «Без меток» after the marks themselves.
      marks: facetOptions(clients, filters, "mark", markValues, (id) =>
        id === NO_MARKS ? "Без меток" : (markLabels.get(id) ?? id),
      ).sort((a, b) => Number(a.value === NO_MARKS) - Number(b.value === NO_MARKS)),
      products: facetOptions(
        clients,
        filters,
        "product",
        (client) => client.filters,
        (key) => productLabels.get(key) ?? key,
      ),
      who,
    };
  }, [list, filters]);
  const set = (patch: Partial<ListFilters>) => onFilters({ ...filters, ...patch });
  const narrowed = [filters.who, filters.product, filters.country, filters.mark].filter(
    Boolean,
  ).length;
  const searching = Boolean(filters.query.trim()) || narrowed > 0;
  const total = list?.clients.length ?? 0;

  return (
    <Panel
      title="Все клиенты"
      actions={
        <>
          <AdminButton icon={<Settings2 aria-hidden />} onClick={onMarksSettings}>
            Метки
          </AdminButton>
          <AdminButton
            variant="primary"
            icon={<UserRoundPlus aria-hidden />}
            onClick={onAdd}
          >
            Добавить человека
          </AdminButton>
        </>
      }
    >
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
            <option value="buyers">Покупатели ({facets.who.get("buyers") ?? 0})</option>
            <option value="forms">Без покупок ({facets.who.get("forms") ?? 0})</option>
          </Select>
          <Select
            aria-label="Продукт или поток"
            value={filters.product}
            onChange={(event) => set({ product: event.target.value })}
          >
            <option value="">Любой продукт</option>
            {facets.products.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label} ({option.count})
              </option>
            ))}
          </Select>
          <Select
            aria-label="Страна"
            value={filters.country}
            onChange={(event) => set({ country: event.target.value })}
          >
            <option value="">Любая страна</option>
            {facets.countries.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label} ({option.count})
              </option>
            ))}
          </Select>
          <Select
            aria-label="Метка"
            value={filters.mark}
            onChange={(event) => set({ mark: event.target.value })}
          >
            <option value="">Любая метка</option>
            {facets.marks.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label} ({option.count})
              </option>
            ))}
          </Select>
        </ClientsToolbar>

        <ListHead>
          {!list ? (
            <div data-line>Загружаю…</div>
          ) : (
            <div data-line>
              {searching
                ? `Нашлось ${shown.length} из ${total}, `
                : `${total} ${peopleWord(total)}, `}
              <SortMenu value={filters.order} onChange={(order) => set({ order })} />
              {searching && (
                <>
                  .{" "}
                  <TextButton
                    type="button"
                    onClick={() => onFilters({ ...NO_FILTERS, order: filters.order })}
                  >
                    Сбросить
                  </TextButton>
                </>
              )}
            </div>
          )}
        </ListHead>

        {!list ? (
          <Stack $gap={8} aria-hidden>
            <Skeleton $height={44} />
            <Skeleton $height={44} />
            <Skeleton $height={44} />
          </Stack>
        ) : shown.length ? (
          <ClientRows
            clients={shown}
            marks={list.marks}
            rowState={rowState}
            onOpen={onOpen}
          />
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
                          loading={rowState.loading === found.key}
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

/* ---------- Soon deleted ---------- */

/**
 * «Скоро удалятся»: clients without a purchase whose day comes within the month. The
 * admin keeps someone one more year, with a reason.
 */
const SoonDeletedPanel = ({
  busy,
  clients,
  onKeep,
  onOpen,
  rowState,
}: {
  busy: boolean;
  clients: ClientListRow[];
  onKeep: (client: ClientListRow, reason: string) => Promise<boolean>;
  onOpen: (key: string) => void;
  rowState: RowMarks;
}) => {
  const reasonId = useId();
  const [keeping, setKeeping] = useState<ClientListRow | null>(null);
  const [reason, setReason] = useState("");
  return (
    <Panel
      title="Скоро удалятся"
      description="Эти люди ничего не покупали, и почти два года от них не было ни анкет, ни других действий. Ночная чистка удалит каждого в указанный день вместе с историей, заметкой и метками. Оставь тех, кто ещё нужен: срок сдвинется на год."
    >
      {clients.length === 0 ? (
        <Meta>В ближайший месяц никто не удалится.</Meta>
      ) : (
        <TableScroller>
          <DataTable aria-label="Скоро удалятся">
            <thead>
              <tr>
                <th>Имя</th>
                <th>Последнее</th>
                <th>Удалится</th>
                <th aria-label="Действия" />
              </tr>
            </thead>
            <tbody>
              {clients.map((client) => (
                <tr key={client.key} {...rowMarks(client.key, rowState)}>
                  <td data-label="Имя">
                    <NameOpener
                      name={client.name}
                      personKey={client.key}
                      pending={rowState.loading === client.key}
                      onOpen={onOpen}
                    />
                    {client.email && <CellSecondary>{client.email}</CellSecondary>}
                  </td>
                  <td data-label="Последнее">
                    <Highlight client={client} />
                  </td>
                  <td data-label="Удалится" data-nowrap>
                    {shortDate(client.deletesOnIso ?? "")}
                  </td>
                  <td data-actions>
                    <AdminButton
                      size="sm"
                      disabled={busy}
                      onClick={() => {
                        setReason("");
                        setKeeping(client);
                      }}
                    >
                      Оставить ещё на год
                    </AdminButton>
                  </td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        </TableScroller>
      )}
      <ConfirmDialog
        open={Boolean(keeping)}
        busy={busy}
        title={`Оставить ${keeping?.name ?? ""} ещё на год?`}
        description="Срок сдвинется на год от сегодняшнего дня. Причина останется в карточке."
        confirmLabel="Оставить"
        confirmDisabled={!reason.trim()}
        onCancel={() => setKeeping(null)}
        onConfirm={() => {
          if (!keeping) return;
          void onKeep(keeping, reason.trim()).then((done) => done && setKeeping(null));
        }}
      >
        <Field
          htmlFor={reasonId}
          label="Зачем оставить"
          hint="Например: ждёт офлайн-группу весной."
        >
          <Input
            id={reasonId}
            value={reason}
            maxLength={200}
            autoComplete="off"
            onChange={(event) => setReason(event.target.value)}
          />
        </Field>
      </ConfirmDialog>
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

const CHOICE_LABEL: Record<ClientChoiceField, string> = {
  country: "Страна",
  fullName: "Имя",
  instagram: "Instagram",
  telegram: "Telegram",
};

/** A field's value as the card shows it: a handle with its mark, a country by name. */
const ChoiceValue = ({ field, value }: { field: ClientChoiceField; value: string }) =>
  field === "instagram" || field === "telegram" ? (
    <ContactItem network={field} value={value} />
  ) : (
    <>{field === "country" ? (countryName(value) ?? value) : value}</>
  );

const spoken = (field: ClientChoiceField, value: string) =>
  field === "instagram" || field === "telegram"
    ? `@${value}`
    : field === "country"
      ? (countryName(value) ?? value)
      : value;

/**
 * The other values forms, payments, chat joins and joined records hold: the card's own
 * value on top, the tick puts a value in its place, the cross stops offering it. The
 * sources themselves never change.
 */
const FieldChoices = ({
  busy,
  choices,
  onDismiss,
  onTake,
}: {
  busy: boolean;
  choices: PersonFieldChoice[];
  onDismiss: (field: ClientChoiceField, value: string) => void;
  onTake: (choice: PersonFieldChoice, value: string) => void;
}) => (
  <Callout tone="info" title="Другие варианты">
    Галочка ставит вариант в карточку вместо нынешнего, крестик убирает его из списка.
    Анкеты, оплаты и входы в чат при этом не меняются.
    <ChoiceGroups>
      {choices.map((choice) => (
        <div key={choice.field}>
          <ChoiceHead>
            <b>
              {choice.field === "instagram" || choice.field === "telegram" ? (
                <>
                  <NetworkIcon network={choice.field} />
                  Ник
                </>
              ) : (
                CHOICE_LABEL[choice.field]
              )}
            </b>
            <Muted>в карточке</Muted>
            {choice.current ? (
              <ChoiceValue field={choice.field} value={choice.current} />
            ) : (
              <Muted>пусто</Muted>
            )}
          </ChoiceHead>
          {choice.options.map((option) => {
            const what = spoken(choice.field, option.value);
            return (
              <ChoiceRow key={option.value}>
                <span>
                  <ChoiceValue field={choice.field} value={option.value} />
                  <small>
                    {option.source}, {formatDate(option.atIso)}
                  </small>
                </span>
                <ChoiceActions>
                  <IconButton
                    type="button"
                    disabled={busy}
                    aria-label={
                      choice.current
                        ? `Поставить ${what} в карточку вместо ${spoken(choice.field, choice.current)}`
                        : `Поставить ${what} в карточку`
                    }
                    title={
                      choice.current
                        ? `Поставить в карточку вместо ${spoken(choice.field, choice.current)}`
                        : "Поставить в карточку"
                    }
                    onClick={() => onTake(choice, option.value)}
                  >
                    <Check aria-hidden />
                  </IconButton>
                  <IconButton
                    type="button"
                    disabled={busy}
                    aria-label={`Отклонить ${what}: больше не предлагать`}
                    title="Отклонить: больше не предлагать"
                    onClick={() => onDismiss(choice.field, option.value)}
                  >
                    <X aria-hidden />
                  </IconButton>
                </ChoiceActions>
              </ChoiceRow>
            );
          })}
        </div>
      ))}
    </ChoiceGroups>
  </Callout>
);

type LinkedRecord = NonNullable<PersonCard["client"]>["linked"][number];

type ClientTools = {
  marks: ClientMark[];
  onCompare: (pair: SimilarPairView) => void;
  onDistinct: (pair: SimilarPairView, on: boolean) => void;
  onUnmerge: (record: LinkedRecord) => void;
  similar: SimilarPairView[];
  onEdit: () => void;
  noteDraft: string | null;
  onMarksSettings: () => void;
  onNoteDraft: (draft: string) => void;
  onSaveNote: (note: string) => void;
  onDismiss: (field: ClientChoiceField, value: string) => void;
  onTake: (choice: PersonFieldChoice, value: string) => void;
  onToggleMark: (markId: string, on: boolean) => void;
  toolBusy: boolean;
};

/** Where the card stands in the list behind it: the arrows step to the neighbours. */
type CardSteps = { at: number; next?: string; previous?: string; total: number };

/** «‹ 37 из 199 ›»: the arrows to the neighbours in the list behind the card. */
const StepArrows = ({
  disabled,
  loading,
  onStep,
  steps,
}: {
  disabled: boolean;
  loading: string;
  onStep: (key: string, at: number) => void;
  steps: CardSteps;
}) => {
  const arrow = (key: string | undefined, at: number, label: string, icon: ReactNode) => (
    <StepButton
      type="button"
      aria-label={label}
      data-pending={(key !== undefined && loading === key) || undefined}
      disabled={disabled || !key}
      onClick={() => key && onStep(key, at)}
    >
      {icon}
      {key !== undefined && loading === key && <PendingRing aria-hidden />}
    </StepButton>
  );
  return (
    <>
      {arrow(
        steps.previous,
        steps.at - 1,
        "Предыдущий человек",
        <ChevronLeft aria-hidden />,
      )}
      <StepCount $digits={String(steps.total).length}>
        {steps.at + 1} из {steps.total}
      </StepCount>
      {arrow(steps.next, steps.at + 1, "Следующий человек", <ChevronRight aria-hidden />)}
    </>
  );
};

/** The day without the «г.» tail. */
const plainDay = (iso: string) => formatDate(iso).replace(/\s*г\.$/u, "");

/** «Письма с сайта»: how many went and the last one, or the day they unsubscribed. */
const lettersFact = (history: HistoryItem[], today: string) => {
  const events = history.filter((item): item is HistoryEvent => item.kind === "event");
  const unsubscribed = events.find((event) => event.type === "unsubscribe");
  if (unsubscribed) return `Отписка ${historyDayWords(unsubscribed.day, today)}`;
  const letters = events.filter((event) => event.type === "letter");
  if (!letters[0]) return "Не было";
  return `${letters.length} ${plural(letters.length, "письмо", "письма", "писем")}, последнее ${historyDayWords(letters[0].day, today)}`;
};

const PersonDetails = ({
  busy,
  erasing,
  history,
  nameRef,
  onErase,
  onOpen,
  onOpenAnswer,
  onOpenPurchase,
  person,
  tools,
}: {
  busy: boolean;
  erasing: boolean;
  /** The history's form and its actions; a person without a client record has none. */
  history: Omit<
    HistoryPanelProps,
    "items" | "onOpenAnswer" | "onOpenPurchase" | "today"
  > | null;
  nameRef: (node: HTMLHeadingElement | null) => void;
  onErase: () => Promise<void>;
  onOpen: (key: string) => void;
  onOpenAnswer: (ref: AnswerRef) => void;
  onOpenPurchase: (paymentIntentId: string) => void;
  person: PersonCard;
  tools: ClientTools;
}) => {
  const [confirming, setConfirming] = useState(false);
  const blocked =
    Boolean(person.recentPaymentUntil) || person.accesses.some((access) => access.blocks);
  const lostAccesses = person.accesses.filter((access) => !access.blocks);
  const paidCount = person.purchases.filter((purchase) => purchase.paid).length;
  const entryCount = person.history.filter((item) => item.kind === "entry").length;
  const { client } = person;
  const today = historyToday();

  const facts: HeadFact[] = client
    ? [
        {
          label: "Страна",
          value: client.country ? (
            <CountryValue>
              <CountryFlag code={client.country} />
              {countryName(client.country)}
            </CountryValue>
          ) : (
            "Не указана"
          ),
        },
        {
          label: "В базе с",
          note: client.since.how,
          value: plainDay(client.since.atIso),
        },
        {
          label: "Последнее действие",
          note: [
            client.lastActivity.what,
            client.keptUntilIso ? `Хранится до ${plainDay(client.keptUntilIso)}` : null,
            client.keptReason ? `Оставлено на год: ${client.keptReason}` : null,
          ]
            .filter(Boolean)
            .join(". "),
          value: plainDay(client.lastActivity.atIso),
        },
        { label: "Письма с сайта", value: lettersFact(person.history, today) },
      ]
    : [
        ...(person.names.length > 1
          ? [{ label: "Имена", value: person.names.join(", ") }]
          : []),
        { label: "Письма с сайта", value: lettersFact(person.history, today) },
      ];

  const head = (
    <Panel>
      <PersonHead
        name={personTitle(person)}
        nameRef={nameRef}
        emails={person.emails}
        instagram={person.instagram}
        telegram={person.telegram}
        facts={facts}
        editBusy={tools.toolBusy}
        onEdit={client ? tools.onEdit : undefined}
        marks={
          client
            ? {
                busy: tools.toolBusy,
                ids: client.markIds,
                marks: tools.marks,
                onSettings: tools.onMarksSettings,
                onToggle: tools.onToggleMark,
              }
            : undefined
        }
      >
        {client?.telegramOnly && (
          <Callout tone="info" title="Известен только по Telegram">
            Доступ выдан по старому приглашению без почты. «Мой доступ» этому человеку
            недоступен, пока у него нет почты.
          </Callout>
        )}
        {client && client.choices.length > 0 && (
          <FieldChoices
            busy={tools.toolBusy}
            choices={client.choices}
            onDismiss={tools.onDismiss}
            onTake={tools.onTake}
          />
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
      </PersonHead>
    </Panel>
  );

  const purchases = (
    <PurchaseRows
      purchases={person.purchases}
      onOpen={onOpenPurchase}
      invoice={(purchase) => (
        <>
          {purchase.invoiceNumber}
          <InvoiceButton
            invoice={purchase.invoiceNumber}
            paymentIntentId={purchase.paymentIntentId}
          />
        </>
      )}
    />
  );

  // Without a client record nothing can be written down: the forms stay a list.
  const forms = !client && person.forms.length > 0 && (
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
  );

  // Rare and final: folded until asked for.
  const erasePanel = (
    <Panel>
      <Disclosure
        title="Удаление по просьбе"
        hint="Стереть данные, если человек об этом просит"
      >
        <Stack $gap={12}>
          <Meta>
            Сотрутся имя, почта, ники, адрес, Telegram, анкеты с их историей, записи
            истории и рассылки. От покупок останутся инвойс, дата, сумма, продукт и
            страна: их нужно хранить для бухгалтерии.
            {person.client?.linked.length
              ? " Объединённые записи сотрутся вместе с этой: это один человек."
              : ""}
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
      </Disclosure>
    </Panel>
  );

  return (
    <Stack $gap={16}>
      {client ? (
        <WorkspaceGrid>
          <WorkspacePrimary>
            {head}
            {history && (
              <HistoryPanel
                {...history}
                items={person.history}
                today={today}
                onOpenAnswer={onOpenAnswer}
                onOpenPurchase={onOpenPurchase}
              />
            )}
            {purchases}
          </WorkspacePrimary>
          <WorkspaceSecondary>
            <CardSimilar
              busy={tools.toolBusy}
              pairs={tools.similar.filter(
                (pair) => pair.a.key === person.key || pair.b.key === person.key,
              )}
              selfKey={person.key}
              onCompare={tools.onCompare}
              onDistinct={tools.onDistinct}
              onOpen={onOpen}
            />
            <Panel title="Заметка">
              <NoteEditor
                busy={tools.toolBusy}
                draft={tools.noteDraft}
                note={client.note}
                onDraft={tools.onNoteDraft}
                onSave={tools.onSaveNote}
              />
            </Panel>
            <LinkedRecords
              busy={tools.toolBusy}
              linked={client.linked}
              onUnmerge={tools.onUnmerge}
            />
            {erasePanel}
          </WorkspaceSecondary>
        </WorkspaceGrid>
      ) : (
        <>
          {head}
          {purchases}
          {forms}
          {erasePanel}
        </>
      )}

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
          {entryCount > 0 && (
            <li>
              {entryCount} {plural(entryCount, "запись", "записи", "записей")} истории
              удалится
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

/** Problems the contacts dialog shows itself, not as a toast. */
const CONTACT_ERRORS = new Set(["contact_required", "email_taken", "fields_invalid"]);

type ContactsState = {
  error: { code: string; holder?: { key: string; name: string } } | null;
  fieldErrors: Record<string, string>;
  initial: ContactsDraft;
  key: string | null;
  mode: "add" | "edit";
  similar: SimilarClientView[];
};

/** «Клиенты»: the client base, a person's card, and erasure at their request. */
export const ClientsWorkspace = ({
  onCardChange,
  onOpenAnswer,
  onOpenPurchase,
  onUnauthorized,
  onUnsavedChange,
}: ClientsWorkspaceProps) => {
  const toast = useToast();
  const [memory] = useState(readListMemory);
  const [list, setList] = useState<ClientList | null>(null);
  const [filters, setFilters] = useState<ListFilters>(memory.filters);
  const [extras, setExtras] = useState<PersonSearchResult[]>([]);
  const [erased, setErased] = useState(false);
  const [busy, setBusy] = useState<"" | "erase" | "read">("");
  const [marks, setMarks] = useState<ClientMark[]>([]);
  const [marksOpen, setMarksOpen] = useState(false);
  const [toolBusy, setToolBusy] = useState(false);
  const [contacts, setContacts] = useState<ContactsState | null>(null);
  const [deletingMark, setDeletingMark] = useState<ClientMark | null>(null);
  const [tab, setTab] = useState<ClientsTab>(memory.tab);
  const [similar, setSimilar] = useState<{
    dismissed: SimilarPairView[];
    pairs: SimilarPairView[];
  }>({ dismissed: [], pairs: [] });
  const [merging, setMerging] = useState<{
    left: PersonCard;
    pair: SimilarPairView;
    right: PersonCard;
  } | null>(null);
  const [unmerging, setUnmerging] = useState<LinkedRecord | null>(null);
  // The entry just written glows once; the last one written is offered on the next card.
  const [freshId, setFreshId] = useState<string | null>(null);
  const [repeat, setRepeat] = useState<RepeatEntry | null>(memory.repeat);
  // The bar over the card names the person once their name has scrolled away under it.
  const [nameNode, setNameNode] = useState<HTMLHeadingElement | null>(null);
  const [nameAway, setNameAway] = useState(false);
  const sequence = useRef(0);
  const request = async <T,>(body: Record<string, unknown>) => {
    const result = await requestAdminJson<T>(ADMIN_API_ENDPOINTS.clients, {
      body,
      method: "POST",
    });
    if (result.unauthorized) onUnauthorized();
    return result;
  };

  const loadSimilar = async () => {
    const result = await request<{
      dismissed: SimilarPairView[];
      pairs: SimilarPairView[];
    }>({
      action: "similar",
    });
    if (result.ok) setSimilar(result.data);
  };

  const loadList = async () => {
    void loadSimilar();
    const result = await request<ClientList>({ action: "list" });
    if (result.ok) {
      setList(result.data);
      setMarks(result.data.marks);
      setFilters((current) => dropGoneMark(current, result.data.marks));
    } else if (!result.unauthorized)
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
    body: Record<string, unknown>,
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

  const neighbours = useRef<string[]>([]);
  const card = useClientCard({
    list,
    memory,
    neighbours,
    onOpened: (data) => {
      setErased(false);
      setMarks(data.marks);
    },
    read: (key) => send<CardData>("read", { key }),
  });
  const {
    entryDirty,
    entryDraft,
    noteDirty,
    noteDraft,
    opening,
    person,
    personKey,
    setEntryDraft,
    setNoteDraft,
    setPerson,
    unsaved,
  } = card;

  useEffect(
    () => onCardChange?.(Boolean(person || opening)),
    [person, opening, onCardChange],
  );

  useEffect(() => {
    if (!nameNode) {
      setNameAway(false);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) =>
        setNameAway(
          Boolean(entry && !entry.isIntersecting && entry.boundingClientRect.top < 0),
        ),
      { threshold: 0 },
    );
    observer.observe(nameNode);
    return () => observer.disconnect();
  }, [nameNode]);

  // Search, filters and tab are kept for a later visit or a reload, like the place.
  useEffect(() => rememberList({ filters, tab }), [filters, tab]);

  /* ---------- the admin's tools ---------- */

  /** One tool call: a toast for its result; field problems go back to the dialog. */
  const tool = async <T,>(body: Record<string, unknown>, done?: string) => {
    setToolBusy(true);
    const result = await request<T & { details?: Record<string, string> }>(body);
    setToolBusy(false);
    if (result.ok && done) toast({ title: done, tone: "success" });
    if (!result.ok && !result.unauthorized && !CONTACT_ERRORS.has(result.errorCode)) {
      toast({ title: errorText(result.errorCode), tone: "danger" });
    }
    return result;
  };

  /**
   * The card and the list after a change, read again so both say the same. A change the
   * list does not show (a note) reads only the card: the clients route allows 60
   * requests a minute, and the arrows invite many quick changes in a row.
   */
  const refresh = async ({ list: withList = true } = {}) => {
    const key = person?.key;
    if (key) {
      const data = await request<{ marks: ClientMark[]; person: PersonCard }>({
        action: "read",
        key,
      });
      if (data.ok) {
        setMarks(data.data.marks);
        // Only into the same card: the person may have left it meanwhile.
        setPerson((current) => (current?.key === key ? data.data.person : current));
      }
    }
    if (withList) void loadList();
  };

  const draftBody = (draft: ContactsDraft) => ({
    country: draft.country,
    email: draft.email,
    fullName: draft.fullName,
    instagram: draft.instagram,
    telegram: draft.telegram,
  });

  const saveContacts = async (draft: ContactsDraft, confirmed: boolean) => {
    if (!contacts) return;
    const result = await tool<{ key?: string; similar?: SimilarClientView[] }>(
      contacts.mode === "add"
        ? { action: "add", confirmed, contacts: draftBody(draft) }
        : { action: "contacts", contacts: draftBody(draft), key: contacts.key },
    );
    if (result.ok && result.data.similar) {
      setContacts({
        ...contacts,
        error: null,
        fieldErrors: {},
        similar: result.data.similar,
      });
      return;
    }
    if (!result.ok) {
      const details = (result.data.details ?? {}) as Record<string, string>;
      setContacts({
        ...contacts,
        error:
          result.errorCode === "fields_invalid"
            ? null
            : {
                code: result.errorCode,
                holder: details.key
                  ? { key: details.key, name: details.name ?? "" }
                  : undefined,
              },
        fieldErrors: result.errorCode === "fields_invalid" ? details : {},
      });
      return;
    }
    toast({
      title: contacts.mode === "add" ? "Человек добавлен" : "Контакты сохранены",
      tone: "success",
    });
    setContacts(null);
    if (contacts.mode === "add" && result.data.key) {
      void loadList();
      card.openFromList(result.data.key);
    } else {
      void refresh();
    }
  };

  const keep = async (client: ClientListRow, reason: string) => {
    const result = await tool<object>(
      { action: "keep", key: client.key, reason },
      `${client.name} останется ещё на год`,
    );
    if (result.ok) void loadList();
    return result.ok;
  };

  const soon = (list?.clients ?? [])
    .filter((client) => client.soon)
    .sort((a, b) => (a.deletesOnIso ?? "").localeCompare(b.deletesOnIso ?? ""));
  // The open person keeps their place in the filtered list until the card is left: a mark
  // taken off here must not take the arrows away with it.
  const [keptKey, setKeptKey] = useState("");
  const kept = keptKey === personKey ? keptKey : "";
  const shown = useMemo(
    () => (list ? applyFilters(list.clients, filters, kept) : []),
    [list, filters, kept],
  );
  const behind = tab === "all" ? shown : tab === "soon" ? soon : [];
  const at = behind.findIndex((client) => client.key === personKey);
  const steps =
    at < 0
      ? null
      : {
          at,
          next: behind[at + 1]?.key,
          previous: behind[at - 1]?.key,
          total: behind.length,
        };
  useEffect(() => setKeptKey(at < 0 ? "" : personKey), [at, personKey]);
  useLayoutEffect(() => {
    neighbours.current = [steps?.next, steps?.previous].filter(
      (key) => key !== undefined,
    );
  });
  // The arrows; a screen reader hears who came and where they stand.
  const step = (key: string, index: number) =>
    card.openFromCard(
      key,
      `${behind[index]?.name ?? ""}, ${index + 1} из ${behind.length}`,
    );

  /* ---------- the history ---------- */

  /** The newest entry of the person's history, for their «Связь» line in the list. */
  const lastContactOf = (items: HistoryItem[]) => {
    const latest = items.find((item): item is HistoryEntry => item.kind === "entry");
    return latest ? { channel: latest.channel, day: latest.day } : null;
  };

  /** The card's history and the list row's «Связь» after a change: nothing is read again. */
  const applyHistory = (key: string, change: (items: HistoryItem[]) => HistoryItem[]) => {
    let next: HistoryItem[] = [];
    setPerson((current) => {
      if (current?.key !== key) return current;
      next = sortHistory(change(current.history));
      return { ...current, history: next };
    });
    setList(
      (current) =>
        current && {
          ...current,
          clients: current.clients.map((row) =>
            row.key === key ? { ...row, lastContact: lastContactOf(next) } : row,
          ),
        },
    );
  };

  /** Writes an entry: the typed one, or the previous person's again («Записать то же»). */
  const record = async (input: HistoryEntryInput, again: boolean) => {
    if (!person?.client) return false;
    const key = person.key;
    const result = await tool<{ entry: HistoryEntry }>(
      { action: "history-add", entry: input, key },
      "Записано",
    );
    if (!result.ok) return false;
    const { entry } = result.data;
    applyHistory(key, (items) => [entry, ...items]);
    setFreshId(entry.id);
    const kept: RepeatEntry =
      again && repeat
        ? { ...repeat, usedBy: [...repeat.usedBy, key] }
        : {
            channel: entry.channel,
            fromKey: key,
            fromName: personTitle(person),
            text: entry.text,
            usedBy: [],
          };
    setRepeat(kept);
    rememberList({ repeat: kept });
    if (!again) setEntryDraft({ channel: entry.channel, day: historyToday(), text: "" });
    return true;
  };

  const historyProps: Omit<
    HistoryPanelProps,
    "items" | "onOpenAnswer" | "onOpenPurchase" | "today"
  > | null = person?.client
    ? {
        busy: toolBusy,
        draft: entryDraft,
        freshId,
        onDelete: async (id) => {
          const key = person.key;
          const result = await tool(
            { action: "history-delete", entryId: id, key },
            "Запись удалена",
          );
          if (result.ok)
            applyHistory(key, (items) => items.filter((item) => item.id !== id));
          return result.ok;
        },
        onDraft: setEntryDraft,
        onEdit: async (id, input) => {
          const key = person.key;
          const result = await tool<{ entry: HistoryEntry }>(
            { action: "history-edit", entry: input, entryId: id, key },
            "Запись изменена",
          );
          if (result.ok) {
            applyHistory(key, (items) =>
              items.map((item) => (item.id === id ? result.data.entry : item)),
            );
          }
          return result.ok;
        },
        onRecord: () => void record(entryDraft, false),
        onRepeat: () =>
          repeat &&
          void record(
            { channel: repeat.channel, day: historyToday(), text: repeat.text },
            true,
          ),
        repeat:
          repeat && repeat.fromKey !== person.key && !repeat.usedBy.includes(person.key)
            ? repeat
            : null,
      }
    : null;

  /** Saves what was typed on the way out of the card: the note, the entry, or both. */
  const saveUnsaved = async () => {
    if (!person) return true;
    if (noteDirty && noteDraft !== null) {
      const result = await tool(
        { action: "note", key: person.key, note: noteDraft },
        "Заметка сохранена",
      );
      if (!result.ok) return false;
      setNoteDraft(null);
    }
    if (entryDirty) return record(entryDraft, false);
    return true;
  };

  // Another section, a reload or closing the tab with something typed asks first too.
  const saveUnsavedNow = useRef(saveUnsaved);
  useLayoutEffect(() => {
    saveUnsavedNow.current = saveUnsaved;
  });
  // Told in the same frame as the typing: «Назад» right after a letter already asks.
  useLayoutEffect(() => {
    onUnsavedChange?.(
      unsaved
        ? {
            save: () => saveUnsavedNow.current(),
            what: noteDirty && entryDirty ? "both" : entryDirty ? "entry" : "note",
          }
        : null,
    );
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved, noteDirty, entryDirty, onUnsavedChange]);
  useEffect(() => () => onUnsavedChange?.(null), [onUnsavedChange]);

  const markAction = async (body: Record<string, unknown>, done: string) => {
    const result = await tool<object>({ action: "marks", ...body }, done);
    if (result.ok) void refresh();
    return result.ok;
  };

  const compare = async (pair: SimilarPairView) => {
    setToolBusy(true);
    const [left, right] = await Promise.all(
      [pair.a.key, pair.b.key].map((key) =>
        request<{ marks: ClientMark[]; person: PersonCard }>({ action: "read", key }),
      ),
    );
    setToolBusy(false);
    if (left?.ok && right?.ok) {
      setMerging({ left: left.data.person, pair, right: right.data.person });
    } else {
      toast({
        title: errorText(left?.errorCode ?? right?.errorCode ?? ""),
        tone: "danger",
      });
    }
  };

  const distinct = async (pair: SimilarPairView, on: boolean) => {
    const result = await tool(
      { a: pair.a.key, action: "distinct", b: pair.b.key, on },
      on ? "Отмечено, что это разные люди" : "Пара снова в похожих",
    );
    if (result.ok) void loadSimilar();
  };

  const merge = async (mainKey: string, otherKey: string) => {
    const result = await tool(
      { action: "merge", main: mainKey, other: otherKey },
      "Записи объединены",
    );
    if (!result.ok) return;
    setMerging(null);
    void loadList();
    card.openHere(mainKey);
  };

  const tools: ClientTools = {
    marks,
    onCompare: (pair) => void compare(pair),
    onDistinct: (pair, on) => void distinct(pair, on),
    onUnmerge: (record) => setUnmerging(record),
    similar: similar.pairs,
    onEdit: () => {
      const own = person?.client;
      if (!own) return;
      setContacts({
        error: null,
        fieldErrors: {},
        initial: {
          country: own.contacts.country ?? "",
          email: own.contacts.email ?? "",
          fullName: own.contacts.fullName ?? "",
          instagram: own.contacts.instagram ? `@${own.contacts.instagram}` : "",
          telegram: own.contacts.telegram ? `@${own.contacts.telegram}` : "",
        },
        key: person.key,
        mode: "edit",
        similar: [],
      });
    },
    noteDraft,
    onMarksSettings: () => setMarksOpen(true),
    onNoteDraft: setNoteDraft,
    onSaveNote: (note) => {
      if (!person) return;
      void tool({ action: "note", key: person.key, note }, "Заметка сохранена").then(
        (result) =>
          result.ok && void refresh({ list: false }).then(() => setNoteDraft(null)),
      );
    },
    onDismiss: (field, value) => {
      if (!person) return;
      void tool(
        { action: "dismiss", field, key: person.key, value },
        `Больше не предлагается: ${spoken(field, value)}`,
      ).then((result) => result.ok && void refresh());
    },
    onTake: (choice, value) => {
      if (!person) return;
      const done = choice.current
        ? `${CHOICE_LABEL[choice.field]} в карточке: ${spoken(choice.field, value)} вместо ${spoken(choice.field, choice.current)}`
        : `${CHOICE_LABEL[choice.field]} в карточке: ${spoken(choice.field, value)}`;
      void tool(
        { action: "take", field: choice.field, key: person.key, value },
        done,
      ).then((result) => result.ok && void refresh());
    },
    onToggleMark: (markId, on) => {
      if (!person?.client) return;
      const client = person.client;
      const markIds = on
        ? [...client.markIds, markId]
        : client.markIds.filter((id) => id !== markId);
      // The tick changes at once; a failure puts it back.
      setPerson({ ...person, client: { ...client, markIds } });
      void tool({ action: "mark", key: person.key, markId, on }).then((result) => {
        if (!result.ok) {
          void refresh();
          return;
        }
        // The list row takes the same ticks: nothing is read again for a mark.
        setList(
          (current) =>
            current && {
              ...current,
              clients: current.clients.map((row) =>
                row.key === person.key ? { ...row, markIds } : row,
              ),
            },
        );
      });
    },
    toolBusy,
  };

  const erase = async () => {
    if (!person) return;
    const key = person.key;
    const data = await send<{ status: string }>("erase", { key });
    if (!data) return;
    toast({ title: "Данные стёрты", tone: "success" });
    // Gone from the list at once: it opens at its top, where the note on what is left
    // to delete stands, and then reads itself again.
    setList(
      (current) =>
        current && {
          ...current,
          clients: current.clients.filter((client) => client.key !== key),
        },
    );
    card.leave();
    setErased(true);
    setExtras([]);
    setFilters(NO_FILTERS);
    void loadList();
  };

  const dialogs = (
    <>
      {contacts && (
        <ContactsDialog
          key={`${contacts.mode}:${contacts.key ?? ""}`}
          open
          busy={toolBusy}
          error={contacts.error}
          fieldErrors={contacts.fieldErrors}
          initial={contacts.initial}
          mode={contacts.mode}
          similar={contacts.similar}
          onClose={() => setContacts(null)}
          onOpenClient={(key) => {
            setContacts(null);
            if (person) card.openFromCard(key);
            else card.openFromList(key);
          }}
          onSave={(draft, confirmed) => void saveContacts(draft, confirmed)}
        />
      )}
      <MarksDialog
        open={marksOpen}
        busy={toolBusy}
        marks={marks}
        onClose={() => setMarksOpen(false)}
        onAdd={(label) => markAction({ label }, "Метка добавлена")}
        onRename={(mark, label) =>
          void markAction({ id: mark.id, label }, "Метка переименована")
        }
        onDelete={(mark) => setDeletingMark(mark)}
      />
      {merging && (
        <MergeDialog
          busy={toolBusy}
          left={merging.left}
          pair={merging.pair}
          right={merging.right}
          onClose={() => setMerging(null)}
          onMerge={(mainKey, otherKey) => void merge(mainKey, otherKey)}
        />
      )}
      <UnsavedNoteDialog
        open={card.leaving}
        busy={toolBusy}
        what={noteDirty && entryDirty ? "both" : entryDirty ? "entry" : "note"}
        onStay={card.stay}
        onDiscard={card.discard}
        onSave={() => void saveUnsaved().then((saved) => saved && card.proceed())}
      />
      <ConfirmDialog
        open={Boolean(unmerging)}
        busy={toolBusy}
        title={`Разъединить ${unmerging?.email ?? unmerging?.name ?? ""}?`}
        description="Эта запись снова станет отдельным человеком со своими покупками и анкетами. «Мой доступ» по её почте покажет только её покупки, рассылка снова пойдёт на её адрес отдельно."
        confirmLabel="Разъединить"
        onCancel={() => setUnmerging(null)}
        onConfirm={() => {
          const record = unmerging;
          setUnmerging(null);
          if (!record) return;
          void tool({ action: "unmerge", key: record.key }, "Записи разъединены").then(
            (result) => result.ok && void refresh(),
          );
        }}
      />
      <ConfirmDialog
        open={Boolean(deletingMark)}
        busy={toolBusy}
        tone="danger"
        title={`Удалить метку «${deletingMark?.label ?? ""}»?`}
        description="Она снимется со всех, у кого стоит."
        confirmLabel="Удалить"
        onCancel={() => setDeletingMark(null)}
        onConfirm={() => {
          const mark = deletingMark;
          setDeletingMark(null);
          if (mark) void markAction({ id: mark.id, label: null }, "Метка удалена");
        }}
      />
    </>
  );

  if (person || opening) {
    const arrows = steps && (
      <StepArrows
        disabled={busy === "erase"}
        loading={card.loading}
        steps={steps}
        onStep={step}
      />
    );
    return (
      <>
        <Stack $gap={16}>
          <CardBar data-named={(person && nameAway) || undefined}>
            <AdminButton
              size="sm"
              icon={<ArrowLeft aria-hidden />}
              disabled={busy === "erase" || !person}
              onClick={card.back}
            >
              К списку
            </AdminButton>
            <strong aria-hidden>{person ? personTitle(person) : ""}</strong>
            {arrows && (
              <StepsInline role="group" aria-label="Соседи по списку">
                {arrows}
              </StepsInline>
            )}
          </CardBar>
          <SpokenNote role="status">{card.announcement}</SpokenNote>
          {person ? (
            <PersonDetails
              key={person.key}
              busy={busy !== ""}
              erasing={busy === "erase"}
              history={historyProps}
              nameRef={setNameNode}
              onErase={erase}
              onOpen={(key) => card.openFromCard(key)}
              onOpenAnswer={onOpenAnswer}
              onOpenPurchase={onOpenPurchase}
              person={person}
              tools={tools}
            />
          ) : (
            <Stack $gap={16} aria-hidden>
              <Skeleton $height={160} />
              <Skeleton $height={240} />
            </Stack>
          )}
          {arrows && (
            <StepsDock role="group" aria-label="Соседи по списку">
              {arrows}
            </StepsDock>
          )}
        </Stack>
        {dialogs}
      </>
    );
  }

  const { rowState } = card;

  return (
    <ClientsRoot $gap={16}>
      {dialogs}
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
      <SegmentedTabs
        label="Списки клиентов"
        value={tab}
        onChange={setTab}
        items={[
          { id: "all", label: "Все" },
          { count: soon.length, id: "soon", label: "Скоро удалятся" },
          { count: similar.pairs.length, id: "similar", label: "Похожие записи" },
        ]}
      />
      {tab === "similar" ? (
        <SimilarPanel
          busy={toolBusy}
          dismissed={similar.dismissed}
          pairs={similar.pairs}
          onCompare={(pair) => void compare(pair)}
          onDistinct={(pair, on) => void distinct(pair, on)}
          onOpen={card.openFromList}
        />
      ) : tab === "soon" ? (
        <SoonDeletedPanel
          busy={toolBusy}
          clients={soon}
          rowState={rowState}
          onKeep={keep}
          onOpen={card.openFromList}
        />
      ) : (
        <ClientsListPanel
          busy={busy !== ""}
          extras={extras}
          filters={filters}
          list={list}
          onAdd={() =>
            setContacts({
              error: null,
              fieldErrors: {},
              initial: {
                country: "",
                email: "",
                fullName: "",
                instagram: "",
                telegram: "",
              },
              key: null,
              mode: "add",
              similar: [],
            })
          }
          onFilters={setFilters}
          onMarksSettings={() => setMarksOpen(true)}
          onOpen={card.openFromList}
          rowState={rowState}
          shown={shown}
        />
      )}
    </ClientsRoot>
  );
};
