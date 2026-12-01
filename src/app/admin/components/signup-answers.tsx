import {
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
import {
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
  TableFrame,
} from "../styles/signup-forms.styles";
import { ConfirmDialog, SheetDialog } from "../ui/feedback";
import { Checkbox, Field, FormGrid, Input, Select } from "../ui/forms";
import {
  AdminButton,
  Callout,
  EmptyState,
  HandleLink,
  IconButton,
  Meta,
  SegmentedTabs,
  Skeleton,
  Stack,
} from "../ui/primitives";

/*
 * A round's answers (mockups AdminAnswers / AdminMobile, owner corrections
 * 2026-11-30): a ticked mark tints the whole row softly, «Оплачено» green; ticks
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
  checked,
  disabled = false,
  ink,
  label,
  onChange,
  showLabel,
}: {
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
      aria-label={typeof label === "string" ? label : undefined}
      onChange={(event) => onChange?.(event.target.checked)}
    />
    <span data-box aria-hidden>
      <Check strokeWidth={3} />
    </span>
    {showLabel ? <span data-label>{label}</span> : null}
  </MarkBox>
);

/** «Оплачено»: a site purchase is a fixed tick with its date; otherwise Anna's own tick. */
const PaidTick = ({
  answer,
  onToggle,
  showLabel,
}: {
  answer: SignupAnswer;
  onToggle: (paid: boolean) => void;
  showLabel: boolean;
}) => {
  if (answer.paidOnSiteAt) {
    return (
      <Tick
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
  const byHand = answer.paidByHandAt;
  return (
    <Tick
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
  useEffect(() => setValue(answer.note), [answer.note]);
  return (
    <NoteInput
      aria-label={`Заметка: ${answer.fullName}`}
      placeholder="Заметка"
      value={value}
      maxLength={2000}
      onChange={(event) => setValue(event.target.value)}
      onBlur={() => {
        if (value.trim() !== answer.note) onSave(value);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key === "Escape") {
          setValue(answer.note);
          event.currentTarget.blur();
        }
      }}
    />
  );
};

const personMeta = (answer: SignupAnswer) =>
  [
    answer.customerPurchases > 0
      ? `покупатель · ${answer.customerPurchases} ${plural(answer.customerPurchases, "покупка", "покупки", "покупок")}`
      : "",
    answer.source === "admin" ? "добавлено вручную" : "",
    answer.telegram ?? "",
    answer.country ?? "",
  ]
    .filter(Boolean)
    .join(" · ");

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
    done(`${values.fullName.trim()} — строка добавлена`);
    onAdded();
  };

  return (
    <SheetDialog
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
        Для тех, кто записался не через форму: в директе, по телефону. Нужно только имя;
        повтор по почте или Instagram в этом наборе не добавится.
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
        <Field htmlFor={`${ids}-instagram`} label="Instagram">
          <Input
            id={`${ids}-instagram`}
            value={values.instagram}
            placeholder="@ник или ссылка"
            autoCapitalize="off"
            onChange={(event) => set({ instagram: event.target.value })}
          />
        </Field>
        <Field htmlFor={`${ids}-telegram`} label="Telegram">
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
  formId,
  onBack,
  onUnauthorized,
}: {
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

  const load = useCallback(async () => {
    const result = await call<Partial<SignupAnswersData>>(
      `${signupFormEndpoint(formId, "answers")}${roundId ? `?round=${roundId}` : ""}`,
    );
    if (result.unauthorized) return;
    if (!result.ok || !result.data.round) {
      setFailed(true);
      return;
    }
    setFailed(false);
    setData(result.data as SignupAnswersData);
  }, [call, formId, roundId]);

  useEffect(() => {
    void load();
  }, [load]);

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

  /** Shows the change at once; a refusal brings the row back as the server has it. */
  const patch = async (
    answer: SignupAnswer,
    body: Record<string, unknown>,
    change: (answer: SignupAnswer) => SignupAnswer,
  ) => {
    replaceAnswer(answer.id, change);
    const result = await call(signupFormEndpoint(formId, "answers", answer.id), {
      body,
      method: "PATCH",
    });
    if (result.unauthorized) return;
    if (!result.ok) {
      fail(result.errorCode);
      void load();
    }
  };

  const togglePaid = (answer: SignupAnswer, paid: boolean) =>
    void patch(answer, { paid }, (current) => ({
      ...current,
      paidByHandAt: paid ? new Date().toISOString() : null,
    }));

  const toggleMark = (answer: SignupAnswer, mark: SignupMark, on: boolean) =>
    void patch(answer, { markId: mark.id, on }, (current) => ({
      ...current,
      markIds: on
        ? [...current.markIds, mark.id]
        : current.markIds.filter((id) => id !== mark.id),
    }));

  const saveNote = (answer: SignupAnswer, note: string) =>
    void patch(answer, { note }, (current) => ({ ...current, note: note.trim() }));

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
    const normalized = query.trim().toLowerCase();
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

  if (failed) {
    return (
      <Stack $gap={16}>
        <BackLink type="button" onClick={onBack}>
          <ChevronLeft aria-hidden />
          Назад
        </BackLink>
        <Callout tone="danger" title="Не удалось загрузить ответы">
          Проверь интернет и обнови страницу.
        </Callout>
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
  const tabs = data.rounds.map((tab) => ({
    id: tab.id,
    label: tab.archivedAt
      ? `Архив: ${tab.label} · ${tab.answers}`
      : `${tab.label} · сейчас · ${tab.answers}`,
  }));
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
      <BackLink type="button" onClick={onBack}>
        <ChevronLeft aria-hidden />
        {formTitle(data.form)}
      </BackLink>

      <Stack $gap={10}>
        <h1
          style={{
            margin: 0,
            fontSize: "var(--a-text-2xl)",
            fontWeight: 700,
            letterSpacing: "-0.02em",
          }}
        >
          Ответы
        </h1>
        {tabs.length > 1 ? (
          <SegmentedTabs
            items={tabs}
            label="Набор"
            onChange={setRoundId}
            value={round.id}
          />
        ) : null}
        <RoundLine>
          Набор «{round.label}»: оплачено <strong>{view.paid}</strong>
          {round.seatLimit !== null ? ` из ${round.seatLimit}` : ""} · записались{" "}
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
                  <th>Оплачено</th>
                  {marks.map((mark) => (
                    <th key={mark.id} data-center>
                      {mark.label}
                    </th>
                  ))}
                  <th>Заметка</th>
                  <th>Когда</th>
                  <th aria-label="Удалить строку" />
                </tr>
              </thead>
              <tbody>
                {view.shown.map((answer) => (
                  <tr key={answer.id} style={rowStyle(answer, marks)}>
                    <td>
                      <PersonCell>
                        <strong>{answer.fullName}</strong>
                        {answer.instagram ? (
                          <HandleLink handle={answer.instagram} network="instagram" />
                        ) : null}
                        {answer.email ? <span data-email>{answer.email}</span> : null}
                        {personMeta(answer) ? <small>{personMeta(answer)}</small> : null}
                      </PersonCell>
                    </td>
                    {view.showTariff ? <td>{answer.offerLabel ?? "—"}</td> : null}
                    {view.questions.map((question) => (
                      <td key={question.id} data-text>
                        {cell(answer, question.id, question)}
                      </td>
                    ))}
                    <td>
                      <PaidTick
                        answer={answer}
                        onToggle={(paid) => togglePaid(answer, paid)}
                        showLabel={false}
                      />
                    </td>
                    {marks.map((mark) => (
                      <td key={mark.id} data-center>
                        <Tick
                          checked={answer.markIds.includes(mark.id)}
                          ink={markTone(mark).ink}
                          label={`${mark.label}: ${answer.fullName}`}
                          onChange={(on) => toggleMark(answer, mark, on)}
                          showLabel={false}
                        />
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
              >
                <div data-head>
                  <PersonCell>
                    <strong>{answer.fullName}</strong>
                    {answer.instagram ? (
                      <HandleLink handle={answer.instagram} network="instagram" />
                    ) : null}
                    {personMeta(answer) ? <small>{personMeta(answer)}</small> : null}
                  </PersonCell>
                  <Meta style={{ whiteSpace: "nowrap" }}>
                    {formatDayMonth(answer.submittedAt)}
                  </Meta>
                </div>
                {answer.email || answer.offerLabel || view.questions.length ? (
                  <dl>
                    {answer.email ? (
                      <>
                        <dt>Email</dt>
                        <dd>{answer.email}</dd>
                      </>
                    ) : null}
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
