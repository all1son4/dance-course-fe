import {
  CalendarClock,
  CircleAlert,
  LibraryBig,
  Link2,
  RefreshCw,
  Search,
  TriangleAlert,
  UserMinus,
  UsersRound,
} from "lucide-react";
import { Fragment, useMemo, useState } from "react";
import styled from "styled-components";

import type {
  HubAdminOverview,
  HubChatMembers,
  HubPeriodState,
} from "@/lib/admin/hub-admin";
import { toAdminSearchTokens } from "@/lib/admin/search-tokens";
import { DAY_MS } from "@/lib/time";

import type { ReissuedLink, ReissueOutcome } from "../hooks/use-hub-admin";
import { formatDayMonthTime } from "../lib/admin.utils";
import type { AdminTone } from "../styles/tokens.styles";
import { CopyField } from "../ui/copy";
import { useToast } from "../ui/feedback";
import { Input, SegmentedChoice } from "../ui/forms";
import {
  AdminButton,
  Badge,
  Callout,
  EmailText,
  EmptyState,
  HandleLink,
  Muted,
  NetworkIcon,
  PageHeader,
  Panel,
  Row,
  Skeleton,
  Stack,
  StatTile,
  TextButton,
  TileGrid,
} from "../ui/primitives";
import { CellPrimary, CellSecondary, DataTable, TableScroller } from "../ui/table";
import { AccessInvitations } from "./access-invitations";
import { BotRightsCheck } from "./bot-rights-check";
import { useShownRows } from "./shown-rows";

const STATE_LABELS: Record<HubPeriodState, { label: string; tone: AdminTone }> = {
  active: { label: "Идёт", tone: "success" },
  ended: { label: "Закончился", tone: "neutral" },
  scheduled: { label: "Начнётся", tone: "info" },
  waiting: { label: "После потока", tone: "info" },
};

type Filter = "all" | "active" | "endingSoon" | "upcoming" | "ended";

const FILTERS: { label: string; value: Filter }[] = [
  { label: "Все", value: "all" },
  { label: "Идут", value: "active" },
  { label: "Скоро закончатся", value: "endingSoon" },
  { label: "Начнутся", value: "upcoming" },
  { label: "Закончились", value: "ended" },
];

/** The table shows this many periods first, the rest under «Показать ещё». */
const SHOWN_PERIODS = 50;

/** The same 7-day window as the overview counts (ENDING_SOON_DAYS in hub-admin.ts). */
const ENDING_SOON_MS = 7 * DAY_MS;

const Columns = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 16px;
  align-items: start;

  @container admin-content (max-width: 900px) {
    grid-template-columns: minmax(0, 1fr);
  }
`;

const RemovalList = styled.ul`
  margin: 0;
  padding: 0;
  list-style: none;

  li {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 9px 0;
    border-top: 1px solid var(--a-border);
  }

  li:first-child {
    border-top: 0;
  }

  svg {
    width: 16px;
    height: 16px;
    color: var(--a-ink-3);
  }
`;

/* The panel's own inset, 16px on phones like its header. */
const TableArea = styled.div`
  padding: 0 20px 20px;

  @media (max-width: 640px) {
    padding: 0 16px 16px;
  }
`;

const FilterCount = styled.span`
  margin-left: 6px;
  color: var(--a-ink-3);
  font-weight: 500;
  font-variant-numeric: tabular-nums;
`;

const SearchBox = styled.div`
  position: relative;
  flex: 1 1 220px;
  max-width: 320px;

  svg {
    position: absolute;
    left: 11px;
    top: 50%;
    width: 15px;
    height: 15px;
    transform: translateY(-50%);
    color: var(--a-ink-3);
  }

  input {
    padding-left: 32px;
  }

  @media (max-width: 640px) {
    max-width: none;
  }
`;

const formatDate = (iso: string | null) =>
  iso
    ? new Intl.DateTimeFormat("ru-RU", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "Europe/Warsaw",
      }).format(new Date(iso))
    : "";

const toDateInput = (iso: string) => iso.slice(0, 10);

/** The name and each known handle, a handle led by its network's mark. */
const RemovalPerson = ({
  fullName,
  instagram,
  telegramUsername,
}: HubAdminOverview["preview"]["removals"][number]) => {
  const handles = [
    instagram && <HandleLink key="i" handle={instagram} network="instagram" />,
    telegramUsername && (
      <HandleLink key="t" handle={telegramUsername} network="telegram" />
    ),
  ].filter(Boolean);
  if (!fullName && handles.length === 0) return <>Без имени и @username</>;

  return (
    <>
      {fullName}
      {fullName && handles.length > 0 && " ("}
      {handles.map((handle, index) => (
        <Fragment key={index}>
          {index > 0 && ", "}
          {handle}
        </Fragment>
      ))}
      {fullName && handles.length > 0 && ")"}
    </>
  );
};

const Nowrap = styled.span`
  white-space: nowrap;
`;

type HubWorkspaceProps = {
  failed: boolean;
  hub: (HubAdminOverview & { members?: HubChatMembers | null }) | null;
  isLoading: boolean;
  onOpenPurchase: (paymentIntentId: string) => void;
  onPreviewAtChange: (value: string) => void;
  onRefresh: () => void;
  onReissue: (paymentIntentId: string) => Promise<ReissueOutcome>;
  onUnauthorized: () => void;
  previewAt: string;
  reissued: Record<string, ReissuedLink[] | "none">;
  reissuing: string;
};

export const HubWorkspace = ({
  failed,
  hub,
  isLoading,
  onOpenPurchase,
  onPreviewAtChange,
  onRefresh,
  onReissue,
  onUnauthorized,
  previewAt,
  reissued,
  reissuing,
}: HubWorkspaceProps) => {
  const toast = useToast();
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");

  // Search first, then each filter over what the search left: the counts on the
  // filter options always add up to what the table would show.
  const { counts, periods } = useMemo(() => {
    const tokens = toAdminSearchTokens(search);
    // Counted from the moment the server built the overview, like the tile itself.
    const endingSoonBefore = Date.parse(hub?.generatedAt ?? "") + ENDING_SOON_MS;
    const matches = (period: HubAdminOverview["periods"][number], value: Filter) =>
      value === "all" ||
      (value === "active" && period.state === "active") ||
      (value === "endingSoon" &&
        period.state === "active" &&
        period.expiresAt !== null &&
        Date.parse(period.expiresAt) <= endingSoonBefore) ||
      (value === "upcoming" &&
        (period.state === "scheduled" || period.state === "waiting")) ||
      (value === "ended" && period.state === "ended");
    const found = (hub?.periods ?? []).filter((period) => {
      const haystack = [
        period.customerName,
        period.customerEmail,
        period.instagram ?? "",
        period.telegramUsername ?? "",
        period.offerLabel,
        period.paymentIntentId,
      ]
        .join(" ")
        .toLowerCase();
      return tokens.every((token) => haystack.includes(token));
    });
    return {
      counts: Object.fromEntries(
        FILTERS.map(({ value }) => [
          value,
          found.filter((period) => matches(period, value)).length,
        ]),
      ) as Record<Filter, number>,
      periods: found.filter((period) => matches(period, filter)),
    };
  }, [filter, hub, search]);
  const shown = useShownRows(periods, SHOWN_PERIODS);
  /** A tile sets its filter; pressed again, it goes back to all periods. */
  const toggleFilter = (value: Filter) =>
    setFilter((current) => (current === value ? "all" : value));

  if (!hub) {
    return (
      <Stack $gap={20}>
        <PageHeader
          title="Inspiration Hub"
          description="Загружаю периоды и состояние библиотеки…"
        />
        {failed ? (
          <Panel>
            <EmptyState
              icon={<CircleAlert aria-hidden />}
              title="Не удалось загрузить библиотеку"
              action={<AdminButton onClick={onRefresh}>Обновить</AdminButton>}
            />
          </Panel>
        ) : (
          <TileGrid>
            {Array.from({ length: 4 }, (_, index) => (
              <Panel key={index}>
                <Skeleton $height={46} />
              </Panel>
            ))}
          </TileGrid>
        )}
      </Stack>
    );
  }

  const problems = hub.problems;
  const ownerless = [
    ...problems.ownerlessPaymentIntentIds,
    ...problems.endedOwnerlessPaymentIntentIds,
  ];

  const reissue = async (paymentIntentId: string) => {
    const outcome = await onReissue(paymentIntentId);
    toast(
      outcome === "ready"
        ? {
            tone: "success",
            title: "Ссылка готова",
            description: "Она ниже, в строке покупки.",
          }
        : outcome === "not_needed"
          ? {
              tone: "info",
              title: "Новая ссылка не нужна",
              description: "Доступ уже активен или ещё не начался.",
            }
          : outcome === "telegram_failed"
            ? {
                tone: "danger",
                title: "Telegram не создал ссылку",
                description: "Проверь права бота в группе библиотеки и попробуй ещё раз.",
              }
            : {
                tone: "danger",
                title: "Ссылку выдать не удалось",
                description: "Попробуй ещё раз через минуту.",
              },
    );
  };

  return (
    <Stack $gap={20}>
      <PageHeader
        title="Inspiration Hub"
        description="Оплаченные периоды, доступ в чат и проблемы, которые нужно решить вручную."
        actions={
          <AdminButton
            icon={<RefreshCw aria-hidden />}
            loading={isLoading}
            onClick={onRefresh}
          >
            Обновить
          </AdminButton>
        }
      />

      {failed && (
        <Callout tone="warning" title="Данные не обновились">
          Показан прошлый расчёт: последний запрос не прошёл. Нажми «Обновить».
        </Callout>
      )}

      {(problems.stalledPaymentIntentIds.length > 0 || ownerless.length > 0) && (
        <Stack $gap={10}>
          {problems.stalledPaymentIntentIds.length > 0 && (
            <Callout
              tone="danger"
              icon={<CircleAlert aria-hidden />}
              title="Покупки библиотеки без дат после закрытия потока"
            >
              Люди пока остаются в библиотеке. Напиши разработчику; покупки:{" "}
              {problems.stalledPaymentIntentIds.map((id, index) => (
                <Fragment key={id}>
                  {index > 0 && ", "}
                  <TextButton type="button" onClick={() => onOpenPurchase(id)}>
                    {id}
                  </TextButton>
                </Fragment>
              ))}
              .
            </Callout>
          )}
          {ownerless.length > 0 && (
            <Callout
              tone="warning"
              icon={<TriangleAlert aria-hidden />}
              title={`Не вошли по ссылке больше 3 дней: ${ownerless.length}`}
            >
              Без входа система не знает их Telegram и не уберёт по окончании. Напиши им
              или выдай ссылку заново: строки отмечены в таблице ниже.
            </Callout>
          )}
        </Stack>
      )}

      <TileGrid>
        {hub.members && (
          <StatTile
            icon={<UsersRound aria-hidden />}
            label="Сейчас в группе"
            value={hub.members.telegram ?? "—"}
            hint={
              hub.members.telegram === null
                ? `Telegram не ответил. По записям с доступом: ${hub.members.withAccess}`
                : `По записям с доступом: ${hub.members.withAccess}. Telegram считает и админов с ботом`
            }
          />
        )}
        <StatTile
          icon={<LibraryBig aria-hidden />}
          label="Периодов идёт"
          value={hub.counts.active}
          onClick={() => toggleFilter("active")}
          selected={filter === "active"}
        />
        <StatTile
          icon={<CalendarClock aria-hidden />}
          label="Начнутся позже"
          value={hub.counts.scheduled}
          hint="Ссылка придёт в день начала"
          onClick={() => toggleFilter("upcoming")}
          selected={filter === "upcoming"}
        />
        <StatTile
          icon={<TriangleAlert aria-hidden />}
          label="Закончатся за 7 дней"
          value={hub.counts.endingSoon}
          hintTone={hub.counts.endingSoon > 0 ? "warning" : undefined}
          hint={
            hub.counts.endingSoon > 0
              ? "Хороший момент напомнить о продлении"
              : "Спокойная неделя"
          }
          onClick={() => toggleFilter("endingSoon")}
          selected={filter === "endingSoon"}
        />
      </TileGrid>

      <Columns>
        <Panel
          title="Telegram-группа библиотеки"
          description={
            hub.chat
              ? "Сюда бот добавляет купивших библиотеку и отсюда убирает по окончании."
              : "Группа не выбрана"
          }
        >
          {hub.chat ? (
            <Stack $gap={10}>
              <strong>{hub.chat.title}</strong>
              <BotRightsCheck chatId={hub.chat.chatId} onUnauthorized={onUnauthorized} />
            </Stack>
          ) : (
            <Callout tone="danger" icon={<CircleAlert aria-hidden />}>
              Ссылки в библиотеку не выдаются, окончания доступа не отслеживаются. Напиши
              разработчику.
            </Callout>
          )}
        </Panel>

        <Panel
          title="Кого бот уберёт из библиотеки ночью"
          description={`Это предпросмотр, он никого не удаляет. Ближайшая проверка: ${formatDayMonthTime(hub.nextCronAt)}. Можно выбрать другую дату.`}
          actions={
            <Row $gap={6}>
              <Input
                type="date"
                aria-label="Дата проверки"
                // The server previews at most 120 days ahead.
                min={toDateInput(hub.nextCronAt)}
                max={toDateInput(
                  new Date(Date.parse(hub.nextCronAt) + 120 * DAY_MS).toISOString(),
                )}
                value={previewAt ? toDateInput(previewAt) : toDateInput(hub.nextCronAt)}
                onChange={(event) =>
                  onPreviewAtChange(
                    event.target.value ? `${event.target.value}T03:00:00.000Z` : "",
                  )
                }
                style={{ width: 160 }}
              />
              {previewAt && (
                <AdminButton
                  size="sm"
                  variant="ghost"
                  onClick={() => onPreviewAtChange("")}
                >
                  Сбросить
                </AdminButton>
              )}
            </Row>
          }
        >
          {hub.preview.removals.length === 0 ? (
            <EmptyState
              title="Никого"
              text={`На ${formatDayMonthTime(hub.preview.at)} никто не будет удалён.`}
            />
          ) : (
            <RemovalList>
              {hub.preview.removals.map((removal) => (
                <li key={`${removal.chatId}:${removal.telegramUserId}`}>
                  <UserMinus aria-hidden />
                  <span>
                    <RemovalPerson {...removal} />{" "}
                    <Muted>(ID {removal.telegramUserId})</Muted>
                  </span>
                </li>
              ))}
            </RemovalList>
          )}
        </Panel>
      </Columns>

      <Panel
        flush
        title="Покупки библиотеки"
        description="Последние 300 периодов. Поиск по имени, email, Instagram, Telegram или номеру платежа."
        actions={
          <Row $gap={8}>
            <SearchBox>
              <Search aria-hidden />
              <Input
                type="search"
                placeholder="Найти"
                aria-label="Найти покупку библиотеки"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </SearchBox>
            <SegmentedChoice<Filter>
              label="Фильтр периодов"
              name="hub-period-filter"
              value={filter}
              onChange={setFilter}
              options={FILTERS.map(({ label, value }) => ({
                label: (
                  <>
                    {label}
                    <FilterCount>{counts[value]}</FilterCount>
                  </>
                ),
                value,
              }))}
            />
          </Row>
        }
      >
        <TableArea>
          {hub.periods.length === 0 ? (
            <EmptyState title="Периодов пока нет" />
          ) : periods.length === 0 ? (
            <EmptyState title="Ничего не найдено" text="Измени фильтр или поиск." />
          ) : (
            <TableScroller $stickyHead>
              <DataTable>
                <thead>
                  <tr>
                    <th>Имя</th>
                    <th>Тариф</th>
                    <th>Период</th>
                    <th>
                      <NetworkIcon network="telegram" />
                    </th>
                    <th>Состояние</th>
                    <th aria-label="Действия" />
                  </tr>
                </thead>
                <tbody>
                  {shown.rows.map((period) => {
                    const state = STATE_LABELS[period.state];
                    const links = reissued[period.paymentIntentId];
                    const isOwnerless = ownerless.includes(period.paymentIntentId);
                    return (
                      <tr key={period.paymentIntentId}>
                        <td data-label="Имя">
                          <CellPrimary>{period.customerName || "Без имени"}</CellPrimary>
                          {period.customerEmail && (
                            <CellSecondary>
                              <EmailText email={period.customerEmail} />
                            </CellSecondary>
                          )}
                          {period.instagram && (
                            <CellSecondary>
                              <HandleLink handle={period.instagram} network="instagram" />
                            </CellSecondary>
                          )}
                        </td>
                        <td data-label="Тариф">
                          <CellPrimary>
                            {period.byInvitation
                              ? "По приглашению"
                              : period.offerLabel || "Inspiration Hub"}
                          </CellPrimary>
                          <CellSecondary>
                            {period.byInvitation ? "Выдано" : "Оплата"}{" "}
                            <Nowrap>{formatDate(period.paidAt)}</Nowrap>
                          </CellSecondary>
                        </td>
                        <td data-label="Период">
                          {period.startsAt ? (
                            <span>
                              <Nowrap>{formatDate(period.startsAt)}</Nowrap> —{" "}
                              <Nowrap>{formatDate(period.expiresAt)}</Nowrap>
                            </span>
                          ) : (
                            <Muted>После окончания потока</Muted>
                          )}
                        </td>
                        <td data-label="Аккаунт" data-nowrap>
                          {period.telegramUsername ? (
                            <HandleLink
                              handle={period.telegramUsername}
                              network="telegram"
                            />
                          ) : period.telegramUserId ? (
                            <Muted>ID {period.telegramUserId}</Muted>
                          ) : (
                            <Badge $tone={isOwnerless ? "warning" : "neutral"}>
                              Ещё не привязан
                            </Badge>
                          )}
                        </td>
                        <td data-label="Состояние">
                          <Stack $gap={4}>
                            <span>
                              <Badge $tone={state.tone}>{state.label}</Badge>
                            </span>
                            {(period.state === "scheduled" ||
                              period.state === "waiting") && (
                              <CellSecondary>Ссылка придёт в день начала</CellSecondary>
                            )}
                          </Stack>
                        </td>
                        <td data-actions>
                          <Stack $gap={8}>
                            <Row $gap={6} $justify="flex-end">
                              {period.state === "active" && (
                                <AdminButton
                                  size="sm"
                                  icon={<Link2 aria-hidden />}
                                  loading={reissuing === period.paymentIntentId}
                                  onClick={() => void reissue(period.paymentIntentId)}
                                >
                                  Ссылка заново
                                </AdminButton>
                              )}
                              {!period.byInvitation && (
                                <AdminButton
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => onOpenPurchase(period.paymentIntentId)}
                                >
                                  Покупка
                                </AdminButton>
                              )}
                            </Row>
                            {links === "none" && (
                              <Muted>
                                Ссылка не нужна: доступ уже активен или ещё не начался.
                              </Muted>
                            )}
                            {Array.isArray(links) &&
                              links.map((link) => (
                                <CopyField key={link.accessUrl} value={link.accessUrl} />
                              ))}
                          </Stack>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </DataTable>
            </TableScroller>
          )}
          {shown.toggle}
        </TableArea>
      </Panel>

      <AccessInvitations scope="hub" onUnauthorized={onUnauthorized} />
    </Stack>
  );
};
