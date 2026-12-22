import { ClipboardList, LayoutGrid, Search, ShoppingBag, UserRound } from "lucide-react";
import {
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import styled from "styled-components";

import type { AdminSearchResults } from "@/db/admin-search";
import { isNetworkHandle } from "@/lib/admin/client-input";
import { SEARCH_LENGTH } from "@/lib/admin/search-tokens";

import { ADMIN_API_ENDPOINTS, RATE_LIMITED_STATUS_TEXT } from "../lib/admin.constants";
import type { AdminFeatureId } from "../lib/admin.types";
import { formatDate } from "../lib/admin.utils";
import type { AnswerRef } from "../lib/admin-deep-link";
import { requestAdminJson } from "../lib/admin-request";
import { findSections, splitByWords } from "../lib/admin-search";
import { fieldFocus, MailIcon, NetworkIcon } from "../ui/primitives";

/*
 * One search for the whole admin, in the top bar: typing opens a short list of people,
 * sales, form answers and sections; the arrows and Enter (or a click) go there. The
 * words stay in the field, so the next look at it shows the same list again.
 */

/** Where a found line leads. */
export type SearchTarget =
  | { kind: "answer"; ref: AnswerRef }
  | { kind: "person"; key: string }
  | { kind: "purchase"; paymentIntentId: string }
  | { id: AdminFeatureId; kind: "section" };

type Option = {
  aside?: string;
  id: string;
  line?: ReactNode;
  target: SearchTarget;
  title: string;
};

type Group = { icon: ReactNode; label: string; options: Option[] };

const TYPING_PAUSE_MS = 200;

const Form = styled.form<{ $mobileOpen: boolean }>`
  position: relative;
  flex: 1;
  max-width: 460px;

  > svg {
    position: absolute;
    left: 11px;
    top: 50%;
    width: 16px;
    height: 16px;
    color: var(--a-ink-3);
    transform: translateY(-50%);
    pointer-events: none;
  }

  > input {
    width: 100%;
    height: 40px;
    padding: 0 38px 0 34px;
    border: 1px solid var(--a-border-control);
    border-radius: 10px;
    background: var(--a-surface);
    color: var(--a-ink);
    font: inherit;
    font-size: var(--a-text);
    text-overflow: ellipsis;
    ${fieldFocus}

    &::placeholder {
      color: var(--a-ink-3);
    }
  }

  > kbd {
    position: absolute;
    right: 9px;
    top: 50%;
    transform: translateY(-50%);
    padding: 1px 6px;
    border: 1px solid var(--a-border-strong);
    border-radius: 5px;
    color: var(--a-ink-3);
    font-family: var(--a-mono);
    font-size: var(--a-text-xs);
  }

  @media (max-width: 1023px) {
    display: ${({ $mobileOpen }) => ($mobileOpen ? "block" : "none")};
    position: absolute;
    inset: 100% 0 auto 0;
    max-width: none;
    padding: 8px 12px 10px;
    background: var(--a-canvas);
    border-bottom: 1px solid var(--a-border);

    > svg {
      left: 23px;
      top: calc(50% - 1px);
    }

    > input {
      height: 44px;
      padding-right: 12px;
      font-size: 16px;
    }

    > kbd {
      display: none;
    }
  }
`;

const Panel = styled.div`
  position: absolute;
  top: calc(100% + 6px);
  left: 0;
  width: max(100%, 560px);
  max-height: min(70dvh, 560px);
  overflow-y: auto;
  overscroll-behavior: contain;
  border: 1px solid var(--a-border);
  border-radius: var(--a-radius);
  background: var(--a-surface);
  box-shadow: var(--a-shadow-lg);

  /* Phones: the full width under the field, and short enough for the keyboard. */
  @media (max-width: 1023px) {
    top: calc(100% - 4px);
    left: 12px;
    right: 12px;
    width: auto;
  }

  @media (max-width: 640px) {
    max-height: 48dvh;
  }
`;

const List = styled.div`
  padding: 6px;

  &:empty {
    display: none;
  }
`;

const GroupLabel = styled.div`
  padding: 10px 10px 4px;
  color: var(--a-ink-3);
  font-size: var(--a-text-xs);
  font-weight: 600;
`;

const OptionRow = styled.div`
  display: grid;
  grid-template-columns: 18px minmax(0, 1fr) auto;
  align-items: center;
  align-content: center;
  gap: 2px 12px;
  min-height: 44px;
  padding: 7px 10px;
  border-radius: var(--a-radius-sm);
  cursor: pointer;
  scroll-margin: 32px 0 6px;

  &[aria-selected="true"] {
    background: var(--a-surface-hover);
  }

  > svg {
    grid-row: 1 / span 2;
    width: 16px;
    height: 16px;
    color: var(--a-ink-3);
  }

  &:not(:has([data-line])) > svg {
    grid-row: 1;
  }

  [data-title] {
    overflow: hidden;
    font-size: var(--a-text);
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  b {
    color: var(--a-ink);
    font-weight: 700;
  }

  [data-line] {
    grid-column: 2 / -1;
    display: flex;
    flex-wrap: wrap;
    gap: 0 12px;
    color: var(--a-ink-2);
    font-size: var(--a-text-xs);
    overflow-wrap: anywhere;
  }

  /* A contact is one line with its icon; a very long one ends in «…». */
  [data-line] > span:has(svg) {
    max-width: 100%;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  [data-line] svg {
    width: 12px;
    height: 12px;
  }

  [data-aside] {
    color: var(--a-ink-3);
    font-size: var(--a-text-xs);
    white-space: nowrap;
  }
`;

const Message = styled.p`
  margin: 0;
  padding: 16px;
  color: var(--a-ink-2);
  font-size: var(--a-text-sm);
`;

const Foot = styled.p`
  margin: 0;
  padding: 8px 16px;
  border-top: 1px solid var(--a-border);
  color: var(--a-ink-3);
  font-size: var(--a-text-xs);
`;

/** What was typed stands out in what was found. */
const Marked = ({ query, text }: { query: string; text: string }) =>
  splitByWords(text, query).map((part, index) =>
    index % 2 ? <b key={index}>{part}</b> : part,
  );

const Handle = ({
  network,
  query,
  value,
}: {
  network: "instagram" | "telegram";
  query: string;
  value: string;
}) =>
  isNetworkHandle(network, value) ? (
    <span>
      <NetworkIcon network={network} />@
      <Marked query={query} text={value} />
    </span>
  ) : null;

const toGroups = (
  { answers, people, purchases }: AdminSearchResults,
  query: string,
): Group[] => [
  {
    icon: <UserRound aria-hidden />,
    label: "Люди",
    options: people.map((person) => {
      const handle = person.instagram || person.telegram;
      return {
        aside: person.lastAtIso ? formatDate(person.lastAtIso) : undefined,
        id: person.key,
        line: (
          <>
            {person.email && (
              <span>
                <MailIcon />
                <Marked query={query} text={person.email} />
              </span>
            )}
            <Handle network="instagram" query={query} value={person.instagram} />
            <Handle network="telegram" query={query} value={person.telegram} />
          </>
        ),
        target: { key: person.key, kind: "person" },
        title: person.name || (handle ? `@${handle}` : person.email) || "Без имени",
      };
    }),
  },
  {
    icon: <ShoppingBag aria-hidden />,
    label: "Покупки",
    options: purchases.map((purchase) => ({
      aside: purchase.amountLabel,
      id: purchase.paymentIntentId,
      line: (
        <span>
          <Marked
            query={query}
            text={[
              purchase.customerName,
              formatDate(purchase.atIso),
              purchase.invoiceNumber,
            ]
              .filter(Boolean)
              .join(", ")}
          />
        </span>
      ),
      target: { kind: "purchase", paymentIntentId: purchase.paymentIntentId },
      title: purchase.title,
    })),
  },
  {
    icon: <ClipboardList aria-hidden />,
    label: "Анкеты",
    options: answers.map((answer) => ({
      aside: formatDate(answer.atIso),
      id: answer.answerId,
      line: (
        <span>
          <Marked query={query} text={answer.name} />,{" "}
          {answer.isPaid ? "оплачено" : "не оплачено"}
        </span>
      ),
      target: {
        kind: "answer",
        ref: { answerId: answer.answerId, formId: answer.formId },
      },
      title: `${answer.form}, набор «${answer.round}»`,
    })),
  },
  {
    icon: <LayoutGrid aria-hidden />,
    label: "Разделы",
    options: findSections(query).map((section) => ({
      id: section.id,
      target: { id: section.id, kind: "section" },
      title: section.label,
    })),
  },
];

const NOTHING: AdminSearchResults = { answers: [], people: [], purchases: [] };

export const AdminSearch = ({
  inputRef,
  mobileOpen,
  onPick,
  onUnauthorized,
}: {
  inputRef: RefObject<HTMLInputElement | null>;
  /** Phones: the field shows under the bar once its button is pressed. */
  mobileOpen: boolean;
  onPick: (target: SearchTarget) => void;
  onUnauthorized: () => void;
}) => {
  const id = useId();
  const list = useRef<HTMLDivElement>(null);
  const [typed, setTyped] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  // The last answer and the words it is for: it stays on screen until the next one.
  const [found, setFound] = useState<{
    error?: string;
    query: string;
    results: AdminSearchResults;
  } | null>(null);
  // Enter came before the answer: the first thing found opens as soon as it is here.
  const entered = useRef(false);
  const query = typed.trim();
  const longEnough = query.length >= SEARCH_LENGTH.min;
  const answered = found?.query === query;

  const pick = (option: Option) => {
    setOpen(false);
    setActive(0);
    inputRef.current?.blur();
    onPick(option.target);
  };

  useEffect(() => {
    entered.current = false;
    if (!open || query.length < SEARCH_LENGTH.min) return;
    const asking = new AbortController();
    const timer = setTimeout(async () => {
      const result = await requestAdminJson<AdminSearchResults>(
        ADMIN_API_ENDPOINTS.search,
        { body: { query }, method: "POST", signal: asking.signal },
      );
      if (asking.signal.aborted) return;
      if (result.unauthorized) onUnauthorized();
      const [first] = result.ok
        ? toGroups(result.data, query).flatMap((group) => group.options)
        : [];
      if (entered.current && first) pick(first);
      if (!answered) setActive(0);
      setFound(
        result.ok
          ? { query, results: result.data }
          : {
              error:
                result.errorCode === "rate_limited"
                  ? RATE_LIMITED_STATUS_TEXT
                  : "Не удалось выполнить поиск. Проверь связь и попробуй ещё раз.",
              query,
              results: NOTHING,
            },
      );
    }, TYPING_PAUSE_MS);
    return () => {
      clearTimeout(timer);
      asking.abort();
    };
    // New words ask, and so does coming back to the field: a found person may be gone.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, open]);

  const groups = toGroups(found?.results ?? NOTHING, query).filter(
    (group) => group.options.length > 0,
  );
  const options = groups.flatMap((group) => group.options);
  const shown = open && longEnough;
  const activeId = shown ? options[active]?.id : undefined;

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape" && shown) {
      event.preventDefault();
      setOpen(false);
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    if (!shown) {
      setOpen(true);
      return;
    }
    if (!options.length) return;
    const next =
      (active + (event.key === "ArrowDown" ? 1 : -1) + options.length) % options.length;
    setActive(next);
    list.current
      ?.querySelectorAll('[role="option"]')
      [next]?.scrollIntoView({ block: "nearest" });
  };

  const message = !longEnough
    ? ""
    : found?.error && answered
      ? found.error
      : !answered && options.length === 0
        ? "Ищу…"
        : options.length === 0
          ? "Ничего не нашлось. Попробуй почту, ник или номер инвойса."
          : "";

  return (
    <Form
      role="search"
      $mobileOpen={mobileOpen}
      onSubmit={(event) => {
        event.preventDefault();
        const option = options[active];
        // Enter goes by what is typed now, never by the list of the words before.
        if (!shown) setOpen(true);
        else if (!answered) entered.current = true;
        else if (option) pick(option);
      }}
    >
      <Search aria-hidden />
      <input
        ref={inputRef}
        type="text"
        role="combobox"
        aria-activedescendant={activeId && `${id}-${activeId}`}
        aria-autocomplete="list"
        aria-controls={`${id}-list`}
        aria-expanded={shown}
        aria-label="Поиск по админке"
        autoCapitalize="none"
        autoComplete="off"
        autoCorrect="off"
        enterKeyHint="search"
        maxLength={SEARCH_LENGTH.max}
        onBlur={() => setOpen(false)}
        onChange={(event) => {
          setTyped(event.target.value);
          setActive(0);
          setOpen(true);
        }}
        onClick={() => setOpen(true)}
        onFocus={() => setOpen(true)}
        onKeyDown={onKeyDown}
        placeholder="Найти человека, покупку или анкету"
        spellCheck={false}
        value={typed}
      />
      <kbd aria-hidden>/</kbd>
      {/* A press inside keeps the field focused: the list closes when the field is left. */}
      <Panel hidden={!shown} onMouseDown={(event) => event.preventDefault()}>
        <List ref={list} id={`${id}-list`} role="listbox" aria-label="Найдено">
          {groups.map((group) => (
            <div key={group.label} role="group" aria-label={group.label}>
              <GroupLabel aria-hidden>{group.label}</GroupLabel>
              {group.options.map((option) => (
                <OptionRow
                  key={option.id}
                  id={`${id}-${option.id}`}
                  role="option"
                  aria-selected={option.id === activeId}
                  onClick={() => pick(option)}
                  onMouseMove={() => setActive(options.indexOf(option))}
                >
                  {group.icon}
                  <span data-title>
                    <Marked query={query} text={option.title} />
                  </span>
                  {option.aside && <span data-aside>{option.aside}</span>}
                  {option.line && <span data-line>{option.line}</span>}
                </OptionRow>
              ))}
            </div>
          ))}
        </List>
        <div role="status">{message && <Message>{message}</Message>}</div>
        <Foot>Ищет по имени, почте, нику, покупке и номеру инвойса</Foot>
      </Panel>
    </Form>
  );
};
