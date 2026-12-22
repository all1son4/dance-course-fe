import {
  Archive,
  Check,
  ChevronLeft,
  Download,
  Plus,
  Search,
  Table2,
  Trash2,
  WalletCards,
} from "lucide-react";
import {
  type CSSProperties,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";

import { getLocalizedCountryOptions } from "@/constants/countries";
import {
  answersTableQuestions,
  answerText,
  questionTitle,
} from "@/lib/signup-forms/answers-table";

import { useSignupApi } from "../hooks/use-signup-api";
import { formatDayMonth, plural } from "../lib/admin.utils";
import { signupAnswerHref } from "../lib/admin-deep-link";
import {
  answersCountText,
  formTitle,
  isAnswerPaid,
  markTone,
  PAID_TONE,
  rowTone,
  shortDateTime,
  type SignupAnswer,
  type SignupAnswersData,
  signupErrorText,
  signupFormEndpoint,
  type SignupMark,
} from "../lib/signup-forms";
import {
  AnswerCards,
  AnswersTable,
  AnswersToolbar,
  BackLink,
  DangerText,
  DashedToggle,
  LangTag,
  MarkBox,
  NoteInput,
  PersonCell,
  RoundLine,
  TabCount,
  TableFrame,
} from "../styles/signup-forms.styles";
import { ConfirmDialog, SheetDialog } from "../ui/feedback";
import { Checkbox, Field, FormGrid, Input, Select } from "../ui/forms";
import {
  AdminButton,
  Callout,
  EmptyState,
  IconButton,
  Meta,
  NetworkIcon,
  PageHeader,
  SegmentedTabs,
  Skeleton,
  Stack,
} from "../ui/primitives";
import { PersonContacts } from "./client-contact";
import { PersonLink } from "./person-link";

/*
 * A round's answers: a ticked mark tints the whole row softly, «Оплачено» green; ticks
 * are small boxes in their mark's own colour. Seats are counted by payments, so
 * the line above the table says «оплачено N из лимита», then the sign-ups.
 * Ticks and notes save at once and show the change before the answer arrives.
 */

/** «1 декабря 2027» in Warsaw time. */
const fullDate = (value: string) =>
  new Intl.DateTimeFormat("ru-RU", {
    day: "numeric",
    month: "long",
    timeZone: "Europe/Warsaw",
    year: "numeric",
  }).format(new Date(value));

const rowStyle = (answer: SignupAnswer, marks: SignupMark[]) =>
  ({ "--row-fill": rowTone(answer, marks)?.fill ?? "transparent" }) as CSSProperties;

const Tick = ({
  ariaLabel,
  checked,
  disabled = false,
  ink,
  label,
  onChange,
  showLabel,
}: {
  /** What a screen reader hears: the mark and whose row it is. */
  ariaLabel: string;
  checked: boolean;
  disabled?: boolean;
  ink: string;
  label: ReactNode;
  onChange?: (checked: boolean) => void;
  /** In the table the column names the mark; on a card the tick carries its word. */
  showLabel: boolean;
}) => (
  <MarkBox $ink={ink}>
    <input
      type="checkbox"
      checked={checked}
      disabled={disabled}
      aria-label={ariaLabel}
      onChange={(event) => onChange?.(event.target.checked)}
    />
    <span data-box aria-hidden>
      <Check strokeWidth={3} />
    </span>
    {showLabel ? <span data-label>{label}</span> : null}
  </MarkBox>
);

/**
 * «Оплачено»: a site purchase, or an invitation marked «Оплачено вне сайта», is a fixed
 * tick; otherwise the admin's own tick.
 */
const PaidTick = ({
  answer,
  onToggle,
  showLabel,
}: {
  answer: SignupAnswer;
  onToggle: (paid: boolean) => void;
  showLabel: boolean;
}) => {
  const ariaLabel = `Оплачено: ${answer.fullName}`;
  if (answer.paidOnSiteAt) {
    return (
      <Tick
        ariaLabel={ariaLabel}
        checked
        disabled
        ink={PAID_TONE.ink}
        showLabel
        label={
          <>
            {showLabel ? "Оплачено на сайте" : "на сайте"}
            <small>{formatDayMonth(answer.paidOnSiteAt)}</small>
          </>
        }
      />
    );
  }
  if (answer.paidOffsiteAt) {
    return (
      <Tick
        ariaLabel={ariaLabel}
        checked
        disabled
        ink={PAID_TONE.ink}
        showLabel
        label={
          <>
            {showLabel ? "Оплачено вне сайта" : "вне сайта"}
            <small>в приглашении</small>
          </>
        }
      />
    );
  }
  const byHand = answer.paidByHandAt;
  return (
    <Tick
      ariaLabel={ariaLabel}
      checked={Boolean(byHand)}
      ink={PAID_TONE.ink}
      onChange={onToggle}
      showLabel={showLabel || Boolean(byHand)}
      label={
        byHand ? (
          <>
            {showLabel ? "Оплачено вручную" : "вручную"}
            <small>{formatDayMonth(byHand)}</small>
          </>
        ) : (
          "Оплачено"
        )
      }
    />
  );
};

/** The note saves when the field is left, only if it changed. */
const NoteField = ({
  answer,
  onSave,
}: {
  answer: SignupAnswer;
  onSave: (note: string) => void;
}) => {
  const [value, setValue] = useState(answer.note);
  // Escape leaves the field too: the blur it causes must not save what it undid.
  const cancelled = useRef(false);
  useEffect(() => setValue(answer.note), [answer.note]);
  return (
    <NoteInput
      aria-label={`Заметка: ${answer.fullName}`}
      placeholder="Заметка"
      value={value}
      maxLength={2000}
      onChange={(event) => setValue(event.target.value)}
      onBlur={() => {
        if (cancelled.current) cancelled.current = false;
        else if (value.trim() !== answer.note) onSave(value);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key === "Escape") {
          cancelled.current = true;
          setValue(answer.note);
          event.currentTarget.blur();
        }
      }}
    />
  );
};

const COUNTRY_NAMES = new Map(
  getLocalizedCountryOptions("ru").map((country) => [country.value, country.label]),
);

/*
 * What else is known about the person, one line each (no
 * «a · b · c» strings): the country by name, a buyer's
 * purchases on the site, a row added by hand.
 */
const PersonMeta = ({ answer }: { answer: SignupAnswer }) => (
  <>
    {answer.country ? (
      <small>{COUNTRY_NAMES.get(answer.country) ?? answer.country}</small>
    ) : null}
    {answer.customerPurchases > 0 ? (
      <small>
        {answer.customerPurchases}{" "}
        {plural(answer.customerPurchases, "покупка", "покупки", "покупок")} на сайте
      </small>
    ) : null}
    {answer.source === "admin" ? <small>Добавлено вручную</small> : null}
  </>
);

/** An address wraps before its «@» when it must, never in the middle of a name. */
/** A handle copied from the table keeps its «@»; the stored one has none. */
const matches = (answer: SignupAnswer, query: string) =>
  !query ||
  [answer.fullName, answer.email, answer.instagram, answer.telegram, answer.note]
    .filter(Boolean)
    .some((value) => value!.toLowerCase().includes(query));

/* ---------- Adding a row by hand ---------- */

const EMPTY_ROW = {
  country: "",
  email: "",
  fullName: "",
  instagram: "",
  note: "",
  offerId: "",
  paid: false,
  telegram: "",
};

const ManualRowDialog = ({
  formId,
  onAdded,
  onClose,
  onUnauthorized,
  open,
  roundId,
  tariffs,
}: {
  formId: string;
  onAdded: () => void;
  onClose: () => void;
  onUnauthorized: () => void;
  open: boolean;
  roundId: string;
  tariffs: Array<{ id: string; label: string }>;
}) => {
  const { call, done } = useSignupApi(onUnauthorized);
  const ids = useId();
  const countries = useMemo(() => getLocalizedCountryOptions("ru"), []);
  const [values, setValues] = useState(EMPTY_ROW);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setValues(EMPTY_ROW);
    setError("");
  }, [open]);

  const set = (patch: Partial<typeof EMPTY_ROW>) =>
    setValues((current) => ({ ...current, ...patch }));

  const submit = async () => {
    setBusy(true);
    setError("");
    const result = await call(signupFormEndpoint(formId, "answers"), {
      body: { ...values, roundId },
      method: "POST",
    });
    setBusy(false);
    if (result.unauthorized) return;
    if (!result.ok) {
      setError(signupErrorText(result.errorCode));
      return;
    }
    done(`Строка «${values.fullName.trim()}» добавлена`);
    onAdded();
  };

  return (
    <SheetDialog
      busy={busy}
      dirty={Object.entries(values).some(
        ([key, value]) => value !== EMPTY_ROW[key as keyof typeof EMPTY_ROW],
      )}
      open={open}
      onClose={onClose}
      title="Добавить строку"
      footer={
        <AdminButton
          variant="primary"
          loading={busy}
          disabled={!values.fullName.trim()}
          onClick={() => void submit()}
        >
          Добавить
        </AdminButton>
      }
    >
      <Meta>
        Для записей не через форму: в директе, по телефону. Нужно только имя; повтор по
        почте или Instagram в этом наборе не добавится.
      </Meta>
      <FormGrid>
        <Field htmlFor={`${ids}-name`} label="Имя">
          <Input
            id={`${ids}-name`}
            value={values.fullName}
            maxLength={120}
            onChange={(event) => set({ fullName: event.target.value })}
          />
        </Field>
        <Field htmlFor={`${ids}-email`} label="Email">
          <Input
            id={`${ids}-email`}
            type="email"
            inputMode="email"
            value={values.email}
            onChange={(event) => set({ email: event.target.value })}
          />
        </Field>
        <Field
          htmlFor={`${ids}-instagram`}
          label={
            <>
              <NetworkIcon network="instagram" />
              Ник
            </>
          }
        >
          <Input
            id={`${ids}-instagram`}
            value={values.instagram}
            placeholder="@ник или ссылка"
            autoCapitalize="off"
            onChange={(event) => set({ instagram: event.target.value })}
          />
        </Field>
        <Field
          htmlFor={`${ids}-telegram`}
          label={
            <>
              <NetworkIcon network="telegram" />
              Ник
            </>
          }
        >
          <Input
            id={`${ids}-telegram`}
            value={values.telegram}
            placeholder="@ник"
            autoCapitalize="off"
            onChange={(event) => set({ telegram: event.target.value })}
          />
        </Field>
        <Field htmlFor={`${ids}-country`} label="Страна">
          <Select
            id={`${ids}-country`}
            value={values.country}
            onChange={(event) => set({ country: event.target.value })}
          >
            <option value="">Не указана</option>
            {countries.map((country) => (
              <option key={country.value} value={country.value}>
                {country.label}
              </option>
            ))}
          </Select>
        </Field>
        {tariffs.length ? (
          <Field htmlFor={`${ids}-tariff`} label="Тариф">
            <Select
              id={`${ids}-tariff`}
              value={values.offerId}
              onChange={(event) => set({ offerId: event.target.value })}
            >
              <option value="">Не указан</option>
              {tariffs.map((tariff) => (
                <option key={tariff.id} value={tariff.id}>
                  {tariff.label}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
      </FormGrid>
      <Field htmlFor={`${ids}-note`} label="Заметка">
        <Input
          id={`${ids}-note`}
          value={values.note}
          maxLength={2000}
          onChange={(event) => set({ note: event.target.value })}
        />
      </Field>
      <Checkbox
        checked={values.paid}
        label="Уже оплачено"
        onChange={(paid) => set({ paid })}
      />
      {error ? <Callout tone="danger">{error}</Callout> : null}
    </SheetDialog>
  );
};

/* ---------- The answers ---------- */

export const SignupAnswersView = ({
  askedId,
  backTo,
  formId,
  onBack,
  onUnauthorized,
}: {
  /** The answer a link asked for: its round opens, its row is marked and in view. */
  askedId?: string;
  /** Where «назад» leads: the list of forms or this form's settings. */
  backTo: "editor" | "list";
  formId: string;
  onBack: () => void;
  onUnauthorized: () => void;
}) => {
  const { call, done, fail } = useSignupApi(onUnauthorized);
  const [roundId, setRoundId] = useState<string | null>(null);
  const [data, setData] = useState<SignupAnswersData | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [onlyUnpaid, setOnlyUnpaid] = useState(false);
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState<SignupAnswer | null>(null);
  const [busy, setBusy] = useState(false);
  const [downloading, setDownloading] = useState(false);

  /** The same file the server builds, saved without leaving the page; a failure is a toast. */
  const downloadCsv = async (url: string, fileName: string) => {
    setDownloading(true);
    try {
      const response = await fetch(url, { cache: "no-store" });
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      if (!response.ok) {
        fail("download_failed", "Не удалось скачать файл. Попробуй ещё раз.");
        return;
      }
      const objectUrl = URL.createObjectURL(await response.blob());
      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = fileName;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    } catch {
      fail("network_error");
    } finally {
      setDownloading(false);
    }
  };

  // Only the latest read lands: a slow answer for a tab left behind is dropped.
  const latestLoad = useRef(0);
  const loaded = useRef(false);
  const load = useCallback(async () => {
    const ticket = (latestLoad.current += 1);
    const result = await call<Partial<SignupAnswersData>>(
      `${signupFormEndpoint(formId, "answers")}${roundId ? `?round=${roundId}` : askedId ? `?answer=${askedId}` : ""}`,
    );
    if (ticket !== latestLoad.current || result.unauthorized) return;
    if (!result.ok || !result.data.round) {
      // A refresh that fails keeps the table on screen; only a first read that
      // fails has nothing to show.
      if (loaded.current) fail(result.ok ? "signup_forms_unavailable" : result.errorCode);
      else setFailed(true);
      return;
    }
    loaded.current = true;
    setFailed(false);
    setData(result.data as SignupAnswersData);
  }, [askedId, call, fail, formId, roundId]);

  useEffect(() => {
    void load();
  }, [load]);

  const isLoaded = data !== null;
  useEffect(() => {
    if (!isLoaded || !askedId) return;
    // The table row or the narrow card, whichever shows.
    [...document.querySelectorAll("[data-asked]")]
      .find((row) => row.getClientRects().length > 0)
      ?.scrollIntoView({ block: "center" });
  }, [askedId, isLoaded]);

  const replaceAnswer = (
    answerId: string,
    change: (answer: SignupAnswer) => SignupAnswer,
  ) =>
    setData((current) =>
      current
        ? {
            ...current,
            answers: current.answers.map((answer) =>
              answer.id === answerId ? change(answer) : answer,
            ),
          }
        : current,
    );

  /*
   * Shows the change at once; a refusal brings the row back as the server has it.
   * One field of a row has one request at a time: a second press while the first
   * is on its way is ignored, so two quick ticks cannot land in the wrong order.
   */
  const inFlight = useRef(new Set<string>());
  const patch = async (
    answer: SignupAnswer,
    field: string,
    body: Record<string, unknown>,
    change: (answer: SignupAnswer) => SignupAnswer,
    { optimistic = true }: { optimistic?: boolean } = {},
  ) => {
    const key = `${answer.id}:${field}`;
    if (inFlight.current.has(key)) return;
    inFlight.current.add(key);
    if (optimistic) replaceAnswer(answer.id, change);
    const result = await call(signupFormEndpoint(formId, "answers", answer.id), {
      body,
      method: "PATCH",
    });
    inFlight.current.delete(key);
    if (result.unauthorized) return;
    if (!result.ok) {
      fail(result.errorCode);
      void load();
    } else if (!optimistic) {
      replaceAnswer(answer.id, change);
    }
  };

  const togglePaid = (answer: SignupAnswer, paid: boolean) =>
    void patch(answer, "paid", { paid }, (current) => ({
      ...current,
      paidByHandAt: paid ? new Date().toISOString() : null,
    }));

  const toggleMark = (answer: SignupAnswer, mark: SignupMark, on: boolean) =>
    void patch(answer, mark.id, { markId: mark.id, on }, (current) => ({
      ...current,
      markIds: on
        ? [...current.markIds, mark.id]
        : current.markIds.filter((id) => id !== mark.id),
    }));

  // A note is applied once it is stored: a failed save leaves what she typed in
  // the field (the stored note stays as it was), so leaving it again retries.
  const saveNote = (answer: SignupAnswer, note: string) =>
    void patch(
      answer,
      "note",
      { note },
      (current) => ({ ...current, note: note.trim() }),
      { optimistic: false },
    );

  const remove = async () => {
    if (!deleting) return;
    setBusy(true);
    const result = await call(signupFormEndpoint(formId, "answers", deleting.id), {
      method: "DELETE",
    });
    setBusy(false);
    if (result.unauthorized) return;
    if (!result.ok) fail(result.errorCode);
    else done(`Строка «${deleting.fullName}» удалена`);
    setDeleting(null);
    void load();
  };

  const view = useMemo(() => {
    if (!data) return null;
    const normalized = query.trim().toLowerCase().replace(/^@+/u, "");
    const shown = data.answers.filter(
      (answer) => matches(answer, normalized) && (!onlyUnpaid || !isAnswerPaid(answer)),
    );
    return {
      paid: data.answers.filter(isAnswerPaid).length,
      questions: answersTableQuestions(data.questions, data.answers),
      shown,
      showTariff:
        data.tariffs.length > 0 || data.answers.some((answer) => answer.offerLabel),
    };
  }, [data, onlyUnpaid, query]);

  const backLabel =
    backTo === "list" ? "Формы записи" : data ? formTitle(data.form) : "Назад";
  const backLink = (
    <BackLink type="button" onClick={onBack}>
      <ChevronLeft aria-hidden />
      {backLabel}
    </BackLink>
  );

  if (failed) {
    return (
      <Stack $gap={16}>
        {backLink}
        <Callout tone="danger" title="Не удалось загрузить ответы">
          Сайт или интернет не ответил вовремя.
        </Callout>
        <AdminButton
          style={{ justifySelf: "start" }}
          onClick={() => {
            setFailed(false);
            void load();
          }}
        >
          Повторить
        </AdminButton>
      </Stack>
    );
  }
  if (!data || !view) {
    return (
      <Stack $gap={16}>
        <Skeleton $height={36} $width="30%" />
        <Skeleton $height={320} />
      </Stack>
    );
  }

  const { round, marks } = data;
  const isCurrent = !round.archivedAt;
  const csvUrl = `${signupFormEndpoint(formId, "answers")}?round=${round.id}&format=csv`;
  // The current round comes first; an archived one carries the archive mark.
  const tabs = data.rounds.map((tab) => ({
    id: tab.id,
    label: (
      <>
        {tab.archivedAt ? <Archive aria-label="Архив" role="img" size={14} /> : null}
        {tab.label}
        <TabCount aria-label={answersCountText(tab.answers)}>{tab.answers}</TabCount>
      </>
    ),
  }));
  const name = (answer: SignupAnswer) => (
    <PersonLink
      backTo={signupAnswerHref({ answerId: answer.id, formId })}
      customerId={answer.customerId}
    >
      {answer.fullName}
    </PersonLink>
  );
  const textLang = (answer: SignupAnswer) =>
    answer.locale ? <LangTag>{answer.locale.toUpperCase()}</LangTag> : null;
  const cell = (
    answer: SignupAnswer,
    questionId: string,
    options: Parameters<typeof answerText>[0],
  ) => {
    const value = answer.values.find((candidate) => candidate.questionId === questionId);
    const text = answerText(options, value);
    if (!text) return "—";
    return (
      <>
        {text}
        {value?.textValue !== null && value?.textValue !== undefined
          ? textLang(answer)
          : null}
      </>
    );
  };

  return (
    <Stack $gap={18}>
      {backLink}

      <Stack $gap={10}>
        <PageHeader
          title="Ответы"
          description={backTo === "list" ? formTitle(data.form) : undefined}
        />
        {tabs.length > 1 ? (
          <SegmentedTabs
            items={tabs}
            label="Набор"
            onChange={setRoundId}
            value={round.id}
          />
        ) : null}
        <RoundLine>
          {isCurrent ? "Набор" : "Архивный набор"} «{round.label}»: оплачено{" "}
          <strong>{view.paid}</strong>
          {round.seatLimit !== null ? ` из ${round.seatLimit}` : ""}, записались{" "}
          <strong>{data.answers.length}</strong>
        </RoundLine>
      </Stack>

      <AnswersToolbar>
        <div data-search>
          <Search aria-hidden />
          <Input
            type="search"
            aria-label="Поиск по имени, почте, нику или заметке"
            placeholder="Имя, почта, ник или заметка"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <DashedToggle
          type="button"
          aria-pressed={onlyUnpaid}
          onClick={() => setOnlyUnpaid(!onlyUnpaid)}
        >
          <WalletCards aria-hidden />
          Только без оплаты
        </DashedToggle>
        {isCurrent ? (
          <AdminButton icon={<Plus aria-hidden />} onClick={() => setAdding(true)}>
            Строка
          </AdminButton>
        ) : null}
        <AdminButton
          icon={<Download aria-hidden />}
          disabled={data.answers.length === 0}
          loading={downloading}
          onClick={() => void downloadCsv(csvUrl, `${data.form.slug}-${round.label}.csv`)}
        >
          CSV
        </AdminButton>
      </AnswersToolbar>

      {data.answers.length === 0 ? (
        <EmptyState
          icon={<Table2 aria-hidden />}
          title="Ответов пока нет"
          text={
            isCurrent
              ? "Когда кто-нибудь заполнит форму, строка появится здесь."
              : undefined
          }
        />
      ) : view.shown.length === 0 ? (
        <EmptyState
          icon={<Search aria-hidden />}
          title="Никого не нашлось"
          text="Поменяй поиск или сними фильтр."
        />
      ) : (
        <>
          <TableFrame>
            <AnswersTable>
              <thead>
                <tr>
                  <th>Человек</th>
                  {/* The admin's own columns come first: with many questions the ticks
                     would otherwise sit past the right edge. */}
                  <th data-paid>Оплачено</th>
                  {marks.map((mark) => (
                    <th key={mark.id} data-center>
                      {mark.label}
                    </th>
                  ))}
                  {view.showTariff ? <th>Тариф</th> : null}
                  {view.questions.map((question) => (
                    <th
                      key={question.id}
                      title={question.retiredAt ? "Вопрос убран из анкеты" : undefined}
                    >
                      {questionTitle(question)}
                      {question.retiredAt ? " (убран)" : ""}
                    </th>
                  ))}
                  <th>Заметка</th>
                  <th>Когда</th>
                  <th aria-label="Удалить строку" />
                </tr>
              </thead>
              <tbody>
                {view.shown.map((answer) => (
                  <tr
                    key={answer.id}
                    style={rowStyle(answer, marks)}
                    data-asked={answer.id === askedId || undefined}
                  >
                    <td>
                      <PersonCell>
                        <strong>{name(answer)}</strong>
                        <PersonContacts
                          email={answer.email}
                          instagram={answer.instagram}
                          telegram={answer.telegram}
                        />
                        <PersonMeta answer={answer} />
                      </PersonCell>
                    </td>
                    <td data-paid>
                      <PaidTick
                        answer={answer}
                        onToggle={(paid) => togglePaid(answer, paid)}
                        showLabel={false}
                      />
                    </td>
                    {marks.map((mark) => (
                      <td key={mark.id} data-center>
                        <Tick
                          ariaLabel={`${mark.label}: ${answer.fullName}`}
                          checked={answer.markIds.includes(mark.id)}
                          ink={markTone(mark).ink}
                          label={mark.label}
                          onChange={(on) => toggleMark(answer, mark, on)}
                          showLabel={false}
                        />
                      </td>
                    ))}
                    {view.showTariff ? <td>{answer.offerLabel ?? "—"}</td> : null}
                    {view.questions.map((question) => (
                      <td key={question.id} data-text>
                        {cell(answer, question.id, question)}
                      </td>
                    ))}
                    <td>
                      <NoteField
                        answer={answer}
                        onSave={(note) => saveNote(answer, note)}
                      />
                    </td>
                    <td data-when>{shortDateTime(answer.submittedAt)}</td>
                    <td>
                      <IconButton
                        type="button"
                        aria-label={`Удалить строку «${answer.fullName}»`}
                        onClick={() => setDeleting(answer)}
                      >
                        <Trash2 aria-hidden />
                      </IconButton>
                    </td>
                  </tr>
                ))}
              </tbody>
            </AnswersTable>
          </TableFrame>

          <AnswerCards>
            {view.shown.map((answer) => (
              <article
                key={answer.id}
                style={rowStyle(answer, marks)}
                aria-label={answer.fullName}
                data-asked={answer.id === askedId || undefined}
              >
                <div data-head>
                  <PersonCell>
                    <strong>{name(answer)}</strong>
                    <PersonContacts
                      email={answer.email}
                      instagram={answer.instagram}
                      telegram={answer.telegram}
                    />
                    <PersonMeta answer={answer} />
                  </PersonCell>
                  <Meta style={{ whiteSpace: "nowrap" }}>
                    {formatDayMonth(answer.submittedAt)}
                  </Meta>
                </div>
                {answer.offerLabel || view.questions.length ? (
                  <dl>
                    {answer.offerLabel ? (
                      <>
                        <dt>Тариф</dt>
                        <dd>{answer.offerLabel}</dd>
                      </>
                    ) : null}
                    {view.questions.map((question) => (
                      <div key={question.id} style={{ display: "contents" }}>
                        <dt>{questionTitle(question)}</dt>
                        <dd>{cell(answer, question.id, question)}</dd>
                      </div>
                    ))}
                  </dl>
                ) : null}
                <div data-ticks>
                  <PaidTick
                    answer={answer}
                    onToggle={(paid) => togglePaid(answer, paid)}
                    showLabel
                  />
                  {marks.map((mark) => (
                    <Tick
                      key={mark.id}
                      ariaLabel={`${mark.label}: ${answer.fullName}`}
                      checked={answer.markIds.includes(mark.id)}
                      ink={markTone(mark).ink}
                      label={mark.label}
                      onChange={(on) => toggleMark(answer, mark, on)}
                      showLabel
                    />
                  ))}
                </div>
                <NoteField answer={answer} onSave={(note) => saveNote(answer, note)} />
                <DangerText type="button" onClick={() => setDeleting(answer)}>
                  Удалить строку
                </DangerText>
              </article>
            ))}
          </AnswerCards>

          {view.shown.length !== data.answers.length ? (
            <Meta>
              Показано {view.shown.length} из {data.answers.length}
            </Meta>
          ) : null}
        </>
      )}

      <Callout tone="neutral">
        «Оплачено» ставится само, когда человек с той же почтой или Instagram покупает
        продукт формы на сайте после открытия набора. За оплату вне сайта ставь галочку
        вручную. Место в лимите занимает только оплата.{" "}
        {round.eraseAfter
          ? `Ответы этого набора хранятся до ${fullDate(round.eraseAfter)} (12 месяцев после закрытия набора), потом удаляются сами.`
          : "Ответы хранятся 12 месяцев после закрытия набора, потом удаляются сами."}
      </Callout>

      {isCurrent ? (
        <ManualRowDialog
          formId={formId}
          open={adding}
          roundId={round.id}
          tariffs={data.tariffs}
          onAdded={() => {
            setAdding(false);
            void load();
          }}
          onClose={() => setAdding(false)}
          onUnauthorized={onUnauthorized}
        />
      ) : null}

      <ConfirmDialog
        busy={busy}
        confirmLabel="Удалить"
        description="Ответы и отметки этой строки пропадут. Отменить нельзя."
        onCancel={() => setDeleting(null)}
        onConfirm={() => void remove()}
        open={deleting !== null}
        title={deleting ? `Удалить строку «${deleting.fullName}»?` : ""}
        tone="danger"
      />
    </Stack>
  );
};
