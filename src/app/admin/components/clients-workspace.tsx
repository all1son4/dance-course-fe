import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Pencil,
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
import { erasableFrom, type PersonAccess } from "@/lib/admin/person-access";
import { personConfirmationText } from "@/lib/admin/person-key";

import { ADMIN_API_ENDPOINTS, RATE_LIMITED_STATUS_TEXT } from "../lib/admin.constants";
import { formatDate, plural } from "../lib/admin.utils";
import { clientCardHref, readAdminDeepLink } from "../lib/admin-deep-link";
import { requestAdminJson } from "../lib/admin-request";
import {
  CardLines,
  ChoiceActions,
  ChoiceGroups,
  ChoiceHead,
  ChoiceRow,
  ClientCards,
  ClientsRoot,
  ClientsTable,
  ClientsToolbar,
  CopyTarget,
  FormHistory,
  Handles,
  HighlightLines,
  ListHead,
  NameLine,
  NameLink,
  PendingRing,
  PersonFacts,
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
import { Fact, Field, Input, Select } from "../ui/forms";
import {
  AdminButton,
  Callout,
  EmailText,
  EmptyState,
  HandleLink,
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
import { adminScroller } from "./app-frame";
import { CardSimilar, LinkedRecords, MergeDialog, SimilarPanel } from "./client-merge";
import {
  ContactsDialog,
  type ContactsDraft,
  MarkChips,
  MarksDialog,
  MarkTicks,
  NoteEditor,
  type SimilarClientView,
  UnsavedNoteDialog,
} from "./client-tools";

type ClientsWorkspaceProps = {
  onUnauthorized: () => void;
  /** A note typed but not saved: another section asks first, and may save it. */
  onUnsavedChange?: (unsaved: { save: () => Promise<boolean> } | null) => void;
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
type Order = "recent" | "quiet" | "new" | "name";

/** The list's orders: the menu's word and the phrase it makes over the list. */
const ORDERS: { id: Order; label: string; phrase: string }[] = [
  { id: "recent", label: "Были недавно", phrase: "сначала те, кто был недавно" },
  { id: "quiet", label: "Давно не были", phrase: "сначала те, кто давно не был" },
  { id: "new", label: "Новые в базе", phrase: "сначала новые в базе" },
  { id: "name", label: "По имени", phrase: "по имени" },
];

const byOrder: Record<Order, (a: ClientListRow, b: ClientListRow) => number> = {
  name: (a, b) => a.name.localeCompare(b.name, "ru"),
  new: (a, b) => b.sinceIso.localeCompare(a.sinceIso),
  quiet: (a, b) => a.lastActivityIso.localeCompare(b.lastActivityIso),
  recent: (a, b) => b.lastActivityIso.localeCompare(a.lastActivityIso),
};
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
  const text = [
    client.name,
    client.email,
    ...client.otherEmails,
    client.instagram,
    client.telegram,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/u)
    .filter(Boolean)
    .every((word) => text.includes(word.replace(/^@+/u, "")));
};

type Facet = "who" | "product" | "country";

/** Whether a client passes every filter but `skip`: a filter's own counts ignore itself. */
const passes = (client: ClientListRow, filters: ListFilters, skip?: Facet) =>
  matchesQuery(client, filters.query) &&
  (skip === "who" ||
    !filters.who ||
    (filters.who === "buyers" ? client.buyer : !client.buyer)) &&
  (skip === "product" || !filters.product || client.filters.includes(filters.product)) &&
  (skip === "country" || !filters.country || client.country === filters.country);

const applyFilters = (clients: ClientListRow[], filters: ListFilters) =>
  clients.filter((client) => passes(client, filters)).sort(byOrder[filters.order]);

type FacetOption = { count: number; label: string; value: string };

/**
 * A filter's choices from the people the other filters leave, each with how many it
 * would show: no choice that finds nobody, except the one already chosen.
 */
const facetOptions = (
  clients: ClientListRow[],
  filters: ListFilters,
  facet: Facet,
  valuesOf: (client: ClientListRow) => string[],
  labelOf: (value: string) => string,
): FacetOption[] => {
  const counts = new Map<string, number>();
  for (const client of clients) {
    if (!passes(client, filters, facet)) continue;
    for (const value of valuesOf(client)) counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  const chosen = filters[facet];
  if (chosen && !counts.has(chosen)) counts.set(chosen, 0);
  return [...counts]
    .map(([value, count]) => ({ count, label: labelOf(value), value }))
    .sort((a, b) => a.label.localeCompare(b.label, "ru"));
};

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

const Highlight = ({ client }: { client: ClientListRow }) => {
  const { label, value } = highlightLines(client);
  return (
    <HighlightLines>
      <small>{label}</small>
      <span>{value}</span>
    </HighlightLines>
  );
};

/** Handles in a row are plain text: the row opens the card, the card has the links. */
/** A text the person selected with the mouse: a click that ends a selection opens nothing. */
const selectingText = () => Boolean(window.getSelection()?.toString());

/** A person's row in the list on screen: the table row or the narrow card, whichever shows. */
const shownRow = (key: string) =>
  [...document.querySelectorAll(`[data-client-key="${CSS.escape(key)}"]`)].find(
    (row) => row.getClientRects().length > 0,
  );

/** How a row looks for the person seen last and for the one whose card is on the way. */
type RowMarks = { cameBack: boolean; lastSeen: string; loading: string };

const rowMarks = (key: string, marks: RowMarks) => ({
  "data-came-back": (marks.cameBack && key === marks.lastSeen) || undefined,
  "data-client-key": key,
  "data-last-seen": key === marks.lastSeen || undefined,
});

/** A click on the name that is not meant for a new tab or window. */
const plainClick = (event: ReactMouseEvent) =>
  event.button === 0 &&
  !event.metaKey &&
  !event.ctrlKey &&
  !event.shiftKey &&
  !event.altKey;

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

/**
 * An email or handle in a list row: a click copies it with a toast instead of opening
 * the card, a drag selects it as usual. No button look: a quiet underline and the copy
 * cursor on hover.
 */
const CopyContact = ({
  children,
  label,
  text,
}: {
  children: ReactNode;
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

/** Handles in a row copy on a click; the profile links live in the card. */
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
        <CopyContact label="ник" text={`@${client.instagram}`}>
          <NetworkIcon network="instagram" />@{client.instagram}
        </CopyContact>
      )}
      {client.telegram && (
        <CopyContact label="ник" text={`@${client.telegram}`}>
          <NetworkIcon network="telegram" />@{client.telegram}
        </CopyContact>
      )}
    </Handles>
  ) : inline ? null : (
    <Muted>Нет</Muted>
  );

const RowEmail = ({ email, more = 0 }: { email: string; more?: number }) => (
  <span>
    <CopyContact label="почту" text={email}>
      <EmailText email={email} />
    </CopyContact>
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
  const narrowed = [filters.who, filters.product, filters.country].filter(Boolean).length;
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
      description="Эти люди ничего не покупали, и почти два года от них не было ни анкет, ни других действий. Ночная чистка удалит каждого в указанный день вместе с историей анкет, заметкой и метками. Оставь тех, кто ещё нужен: срок сдвинется на год."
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
    <HandleLink handle={value} network={field} />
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

const PersonDetails = ({
  busy,
  erasing,
  onErase,
  onOpen,
  person,
  tools,
}: {
  busy: boolean;
  erasing: boolean;
  onErase: () => Promise<void>;
  onOpen: (key: string) => void;
  person: PersonCard;
  tools: ClientTools;
}) => {
  const [confirming, setConfirming] = useState(false);
  const blocked =
    Boolean(person.recentPaymentUntil) || person.accesses.some((access) => access.blocks);
  const lostAccesses = person.accesses.filter((access) => !access.blocks);
  const paidCount = person.purchases.filter((purchase) => purchase.paid).length;
  const { client } = person;

  const contactsPanel = (
    <Panel
      title={personTitle(person)}
      description={
        client
          ? `В базе с ${formatDate(client.since.atIso)}, ${client.since.how}`
          : undefined
      }
      pinActions
      actions={
        client ? (
          <AdminButton
            size="sm"
            icon={<Pencil aria-hidden />}
            disabled={tools.toolBusy}
            onClick={tools.onEdit}
          >
            Изменить
          </AdminButton>
        ) : undefined
      }
    >
      <Stack $gap={16}>
        <PersonFacts>
          <Fact
            label={person.emails.length > 1 ? "Почты" : "Почта"}
            value={
              person.emails.length
                ? person.emails.map((email) => (
                    <div key={email}>
                      <EmailText email={email} />
                    </div>
                  ))
                : "Нет"
            }
          />
          <Fact
            label="Соцсети"
            value={
              person.instagram.length + person.telegram.length ? (
                <Handles>
                  {person.instagram.map((handle) => (
                    <HandleLink key={`i:${handle}`} handle={handle} network="instagram" />
                  ))}
                  {person.telegram.map((handle) => (
                    <HandleLink key={`t:${handle}`} handle={handle} network="telegram" />
                  ))}
                </Handles>
              ) : (
                "Нет"
              )
            }
          />
          {client && <Fact label="Страна" value={countryName(client.country) ?? "Нет"} />}
          {/* A client's other names are among the card's other values instead. */}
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
      </Stack>
    </Panel>
  );

  const historyPanels = (
    <>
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
                      {purchase.label && <CellSecondary>{purchase.label}</CellSecondary>}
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
    </>
  );

  const erasePanel = (
    <Panel title="Удаление по просьбе">
      <Stack $gap={12}>
        <Meta>
          Сотрутся имя, почта, ники, адрес, Telegram, анкеты с их историей и рассылки. От
          покупок останутся инвойс, дата, сумма, продукт и страна: их нужно хранить для
          бухгалтерии.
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
    </Panel>
  );

  return (
    <Stack $gap={16}>
      {client ? (
        <WorkspaceGrid>
          <WorkspacePrimary>
            {contactsPanel}
            {historyPanels}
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
            <Panel
              title="Метки"
              pinActions
              actions={
                <AdminButton size="sm" variant="ghost" onClick={tools.onMarksSettings}>
                  Настроить
                </AdminButton>
              }
            >
              <MarkTicks
                busy={tools.toolBusy}
                ids={client.markIds}
                marks={tools.marks}
                onToggle={tools.onToggleMark}
              />
            </Panel>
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
          {contactsPanel}
          {historyPanels}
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

/* ---------- What the list remembers ---------- */

type ClientsTab = "all" | "similar" | "soon";

/** What the list keeps while the browser tab is open: across sections and a reload. */
type ListMemory = {
  filters: ListFilters;
  lastSeen: string;
  offset: number;
  tab: ClientsTab;
};

const LIST_MEMORY_KEY = "admin:clients:list";
const FRESH_LIST: ListMemory = {
  filters: NO_FILTERS,
  lastSeen: "",
  offset: 0,
  tab: "all",
};

const readListMemory = (): ListMemory => {
  try {
    const saved = JSON.parse(
      window.sessionStorage.getItem(LIST_MEMORY_KEY) ?? "null",
    ) as Partial<ListMemory> | null;
    return saved
      ? { ...FRESH_LIST, ...saved, filters: { ...NO_FILTERS, ...saved.filters } }
      : FRESH_LIST;
  } catch {
    return FRESH_LIST;
  }
};

const rememberList = (patch: Partial<ListMemory>) => {
  try {
    window.sessionStorage.setItem(
      LIST_MEMORY_KEY,
      JSON.stringify({ ...readListMemory(), ...patch }),
    );
  } catch {
    // A browser that keeps nothing (private mode, full storage) just starts over.
  }
};

/** The card a browser history entry holds: its own state, or the address of a link. */
const cardInHistory = () => {
  if (typeof window === "undefined") return "";
  const state = window.history.state as { clientCard?: unknown } | null;
  return typeof state?.clientCard === "string"
    ? state.clientCard
    : readAdminDeepLink(new URLSearchParams(window.location.search)).client;
};

/** Where the list stands when it shows next: by a person's row, or at a kept offset. */
type ListPlace =
  { focus: boolean; keys: string[]; top: number | null } | { offset: number };

/** «Клиенты»: the client base, a person's card, and erasure at their request. */
export const ClientsWorkspace = ({
  onUnauthorized,
  onUnsavedChange,
}: ClientsWorkspaceProps) => {
  const toast = useToast();
  const [memory] = useState(readListMemory);
  const [list, setList] = useState<ClientList | null>(null);
  const [filters, setFilters] = useState<ListFilters>(memory.filters);
  const [extras, setExtras] = useState<PersonSearchResult[]>([]);
  const [person, setPerson] = useState<PersonCard | null>(null);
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
  const sequence = useRef(0);
  // A card from a link, a reload or «Вперёд» is read before the list shows.
  const [opening, setOpening] = useState(cardInHistory);
  const [loading, setLoading] = useState("");
  const [lastSeen, setLastSeen] = useState(memory.lastSeen);
  const [cameBack, setCameBack] = useState(false);
  const [noteDraft, setNoteDraft] = useState<string | null>(null);
  const [leaving, setLeaving] = useState<{ go: () => void; stay?: () => void } | null>(
    null,
  );
  const [announcement, setAnnouncement] = useState("");
  const place = useRef<ListPlace | null>(
    memory.offset ? { offset: memory.offset } : null,
  );
  // The card made its own history entry here, so leaving it goes back through it.
  const pushed = useRef(false);
  // Leaving was already asked about; the «Назад» it makes must not ask again.
  const leaveAsked = useRef(false);
  const personKey = person?.key ?? "";
  const noteDirty =
    noteDraft !== null && noteDraft.trim() !== (person?.client?.note ?? "").trim();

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

  /**
   * Opens a card. From a list it makes its own history entry and keeps where the row
   * stood; between cards it swaps the entry; from a link or the history it leaves the
   * history as it is.
   */
  const open = async (key: string, how: "push" | "replace" | "none", say = "") => {
    const top =
      how === "push" ? (shownRow(key)?.getBoundingClientRect().top ?? null) : null;
    setLoading(key);
    const data = await send<{ marks: ClientMark[]; person: PersonCard }>("read", { key });
    setLoading((current) => (current === key ? "" : current));
    setOpening("");
    if (!data) {
      if (how === "none" && !person)
        window.history.replaceState(null, "", "?view=clients");
      return;
    }
    if (how === "push") {
      place.current = { focus: true, keys: [key], top };
      // The list's place is put back below. The browser's own restore would land on the
      // row the card was opened from, not the last one seen, and Safari decides only
      // after the return, so it stays off.
      window.history.scrollRestoration = "manual";
      window.history.pushState({ clientCard: key }, "", clientCardHref(key));
      pushed.current = true;
    }
    if (how === "replace") {
      window.history.replaceState({ clientCard: key }, "", clientCardHref(key));
    }
    setErased(false);
    setMarks(data.marks);
    setPerson(data.person);
    setLastSeen(key);
    setCameBack(false);
    setNoteDraft(null);
    setAnnouncement(say);
  };

  const openFromList = (key: string) => void open(key, "push");

  /** Back at the list, where the last person seen stands in place of the clicked row. */
  const closeCard = () => {
    const from = place.current;
    place.current = {
      focus: true,
      keys: [personKey, ...(from && "keys" in from ? from.keys : [])],
      top: from && "top" in from ? from.top : null,
    };
    pushed.current = false;
    setPerson(null);
    setCameBack(true);
    setNoteDraft(null);
    setAnnouncement("");
  };

  /** A typed note that is not saved yet: leaving the card asks first. */
  const leaveCardThen = (go: () => void, stay?: () => void) => {
    if (noteDirty) setLeaving({ go, stay });
    else go();
  };

  /** Back through the card's own history entry when it made one. */
  const leave = () => {
    if (pushed.current) {
      leaveAsked.current = true;
      window.history.back();
    } else {
      window.history.replaceState(null, "", "?view=clients");
      closeCard();
    }
  };

  const back = () => leaveCardThen(leave);
  const openFromCard = (key: string) => leaveCardThen(() => void open(key, "replace"));

  // The browser's «Назад» and «Вперёд», and a phone's back swipe, move between the list
  // and the cards it opened.
  const onHistory = useRef(() => {});
  useLayoutEffect(() => {
    onHistory.current = () => {
      const key = cardInHistory();
      if (key === personKey) return;
      const go = () => (key ? void open(key, "none") : closeCard());
      const asked = leaveAsked.current;
      leaveAsked.current = false;
      if (asked || !personKey) {
        go();
        return;
      }
      // The browser has already left the card: staying puts its entry back.
      leaveCardThen(go, () => {
        window.history.pushState(
          { clientCard: personKey },
          "",
          clientCardHref(personKey),
        );
        pushed.current = true;
      });
    };
  });
  useEffect(() => {
    const follow = () => onHistory.current();
    window.addEventListener("popstate", follow);
    return () => window.removeEventListener("popstate", follow);
  }, []);

  useEffect(() => {
    if (opening) void open(opening, "none");
    // Once, for the card the address or the history entry held at the start.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A card opens at its top.
  useLayoutEffect(() => {
    if (personKey) adminScroller().scrollTop = 0;
  }, [personKey]);

  // The list comes back where it was: by the last person seen, whose name takes the
  // keyboard focus again (its ring shows only for the keyboard), or at the kept offset.
  useLayoutEffect(() => {
    const at = place.current;
    if (personKey || opening || !list || !at) return;
    place.current = null;
    const scroller = adminScroller();
    if ("offset" in at) {
      scroller.scrollTop = at.offset;
      return;
    }
    const row = at.keys.map(shownRow).find(Boolean);
    if (!row) {
      scroller.scrollTop = 0;
      return;
    }
    if (at.top === null) row.scrollIntoView({ block: "center" });
    else scroller.scrollTop += row.getBoundingClientRect().top - at.top;
    if (at.focus)
      row.querySelector<HTMLElement>("a[href]")?.focus({ preventScroll: true });
  }, [personKey, opening, list]);

  // While the browser tab is open the list keeps its search, filters, tab, last person
  // and offset: another section or a reload brings it back as it was.
  useEffect(() => rememberList({ filters, lastSeen, tab }), [filters, lastSeen, tab]);
  useEffect(() => {
    if (personKey || opening || !list) return;
    const scroller = adminScroller();
    const target = scroller === document.scrollingElement ? window : scroller;
    let timer = 0;
    const keep = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => rememberList({ offset: scroller.scrollTop }), 150);
    };
    target.addEventListener("scroll", keep, { passive: true });
    return () => {
      window.clearTimeout(timer);
      target.removeEventListener("scroll", keep);
    };
  }, [personKey, opening, list]);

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

  /** The card and the list after a change, read again so both say the same. */
  const refresh = async (key = person?.key) => {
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
    void loadList();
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
      openFromList(result.data.key);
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
  const shown = useMemo(
    () => (list ? applyFilters(list.clients, filters) : []),
    [list, filters],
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
  // The arrows; a screen reader hears who came and where they stand.
  const step = (key: string, index: number) =>
    leaveCardThen(
      () =>
        void open(
          key,
          "replace",
          `${behind[index]?.name ?? ""}, ${index + 1} из ${behind.length}`,
        ),
    );

  /** Saves the typed note on the way out of the card: the card is not read again. */
  const saveNote = async () => {
    if (!person || noteDraft === null) return true;
    const result = await tool(
      { action: "note", key: person.key, note: noteDraft },
      "Заметка сохранена",
    );
    if (result.ok) setNoteDraft(null);
    return result.ok;
  };

  // Another section, a reload or closing the tab with a typed note asks first too.
  const saveNoteNow = useRef(saveNote);
  useLayoutEffect(() => {
    saveNoteNow.current = saveNote;
  });
  useEffect(() => {
    onUnsavedChange?.(noteDirty ? { save: () => saveNoteNow.current() } : null);
    if (!noteDirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [noteDirty, onUnsavedChange]);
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
    void open(mainKey, person ? "replace" : "push");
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
        (result) => result.ok && void refresh().then(() => setNoteDraft(null)),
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
      // The tick changes at once; a failure puts it back.
      setPerson({
        ...person,
        client: {
          ...client,
          markIds: on
            ? [...client.markIds, markId]
            : client.markIds.filter((id) => id !== markId),
        },
      });
      void tool({ action: "mark", key: person.key, markId, on }).then((result) =>
        result.ok ? void loadList() : void refresh(),
      );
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
    leave();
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
            if (person) openFromCard(key);
            else openFromList(key);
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
        open={Boolean(leaving)}
        busy={toolBusy}
        onStay={() => {
          leaving?.stay?.();
          setLeaving(null);
        }}
        onDiscard={() => {
          const go = leaving?.go;
          setLeaving(null);
          setNoteDraft(null);
          go?.();
        }}
        onSave={() =>
          void saveNote().then((saved) => {
            if (!saved) return;
            const go = leaving?.go;
            setLeaving(null);
            go?.();
          })
        }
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
        loading={loading}
        steps={steps}
        onStep={step}
      />
    );
    return (
      <>
        <Stack $gap={16}>
          <Row $justify="space-between" $wrap={false}>
            <AdminButton
              size="sm"
              icon={<ArrowLeft aria-hidden />}
              disabled={busy === "erase" || !person}
              onClick={back}
            >
              К списку
            </AdminButton>
            {arrows && (
              <StepsInline role="group" aria-label="Соседи по списку">
                {arrows}
              </StepsInline>
            )}
          </Row>
          <SpokenNote role="status">{announcement}</SpokenNote>
          {person ? (
            <PersonDetails
              key={person.key}
              busy={busy !== ""}
              erasing={busy === "erase"}
              onErase={erase}
              onOpen={openFromCard}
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

  const rowState = { cameBack, lastSeen, loading };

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
          onOpen={openFromList}
        />
      ) : tab === "soon" ? (
        <SoonDeletedPanel
          busy={toolBusy}
          clients={soon}
          rowState={rowState}
          onKeep={keep}
          onOpen={openFromList}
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
          onOpen={openFromList}
          rowState={rowState}
          shown={shown}
        />
      )}
    </ClientsRoot>
  );
};
