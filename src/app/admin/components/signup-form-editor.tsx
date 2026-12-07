import {
  ChevronLeft,
  Eye,
  Lock,
  LockOpen,
  Pencil,
  Plus,
  RotateCw,
  Table2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";

import { useSignupApi } from "../hooks/use-signup-api";
import {
  formatDateTimeInput,
  formatDayMonthTime,
  parseWarsawDateTimeInput,
  plural,
} from "../lib/admin.utils";
import {
  answersLeaveText,
  bindingFromValue,
  bindingValue,
  formTitle,
  isTakingAnswers,
  markTone,
  openSignupPreview,
  PAID_TONE,
  PHASE_WORDS,
  phaseLabel,
  phaseTone,
  QUESTION_KIND_LABELS,
  seatsText,
  SIGNUP_LANG_TABS,
  type SignupBindingChoices,
  signupErrorText,
  signupFormEndpoint,
  type SignupFormFull,
  type SignupLang,
  type SignupMark,
  type SignupQuestion,
} from "../lib/signup-forms";
import {
  BackLink,
  Chips,
  CountPill,
  DangerText,
  EditorGrid,
  EditorHeader,
  FieldChip,
  InlineRow,
  QuestionList,
  SlugField,
  StickySave,
  SwitchRow,
  ToneButton,
} from "../styles/signup-forms.styles";
import { CopyField } from "../ui/copy";
import { ConfirmDialog } from "../ui/feedback";
import {
  Fact,
  FactGrid,
  Field,
  FormGrid,
  Input,
  SegmentedChoice,
  Switch,
  Textarea,
} from "../ui/forms";
import {
  AdminButton,
  Badge,
  Callout,
  FieldNote,
  IconButton,
  Meta,
  Panel,
  Row,
  SegmentedTabs,
  Skeleton,
  Stack,
} from "../ui/primitives";
import { useSiteHost } from "../ui/use-site-host";
import { BindingSelect, useOpenRound } from "./signup-forms-shared";
import { SignupQuestionDialog } from "./signup-question-dialog";

/*
 * A form's card (mockup AdminEditor). Texts, address, binding, the round's name,
 * end and limit and the Telegram/country fields are saved together by
 * «Сохранить»; questions, marks and the round's open/close act at once. A round
 * action with unsaved edits saves them first, so what opens is what Anna sees.
 */

type Draft = {
  asksCountry: boolean;
  asksTelegram: boolean;
  binding: string;
  closesAt: string;
  descriptionEn: string;
  descriptionPl: string;
  descriptionRu: string;
  label: string;
  limited: boolean;
  seatLimit: string;
  slug: string;
  titleEn: string;
  titlePl: string;
  titleRu: string;
  untilDate: boolean;
};

const draftOf = (form: SignupFormFull): Draft => ({
  asksCountry: form.asksCountry,
  asksTelegram: form.asksTelegram,
  binding: bindingValue(form.binding),
  closesAt: form.round?.closesAt ? formatDateTimeInput(form.round.closesAt) : "",
  descriptionEn: form.descriptionEn,
  descriptionPl: form.descriptionPl ?? "",
  descriptionRu: form.descriptionRu ?? "",
  label: form.round?.label ?? "",
  limited: form.round?.seatLimit !== null && form.round?.seatLimit !== undefined,
  seatLimit: form.round?.seatLimit ? String(form.round.seatLimit) : "",
  slug: form.slug,
  titleEn: form.titleEn,
  titlePl: form.titlePl ?? "",
  titleRu: form.titleRu ?? "",
  untilDate: Boolean(form.round?.closesAt),
});

const TEXT_KEYS = {
  en: { description: "descriptionEn", title: "titleEn" },
  pl: { description: "descriptionPl", title: "titlePl" },
  ru: { description: "descriptionRu", title: "titleRu" },
} as const;

/** What the person sees under a question: its options, or the size of its field. */
const questionMeta = (question: SignupQuestion) =>
  question.kind === "single_choice" || question.kind === "multi_choice"
    ? `Варианты: ${(question.options ?? [])
        .map((option) => option.labels.ru || option.labels.en)
        .join(", ")}`
    : question.kind === "long_text"
      ? "Большое поле, до 1000 знаков"
      : "Одна строка";

type Loaded = {
  bindings: SignupBindingChoices;
  form: SignupFormFull;
};

export const SignupFormEditor = ({
  formId,
  onAnswers,
  onBack,
  onDeleted,
  onDirtyChange,
  onUnauthorized,
}: {
  formId: string;
  onAnswers: () => void;
  onBack: () => void;
  onDeleted: () => void;
  /** Tells the page there are unsaved edits, so the menu asks before leaving. */
  onDirtyChange: (dirty: boolean) => void;
  onUnauthorized: () => void;
}) => {
  const { call, done, fail } = useSignupApi(onUnauthorized);
  const ids = useId();
  const host = useSiteHost();
  const [data, setData] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [lang, setLang] = useState<SignupLang>("en");
  const [saving, setSaving] = useState(false);
  const [acting, setActing] = useState(false);
  /** The round button that is waiting, through its save-first step as well. */
  const [roundAction, setRoundAction] = useState<"close" | "open" | null>(null);
  const [question, setQuestion] = useState<{
    open: boolean;
    value: SignupQuestion | null;
  }>({
    open: false,
    value: null,
  });
  const [markLabel, setMarkLabel] = useState("");
  const [addingMark, setAddingMark] = useState(false);
  const [removingMark, setRemovingMark] = useState<SignupMark | null>(null);
  const [nextRound, setNextRound] = useState<string | null>(null);
  const [nextRoundError, setNextRoundError] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [leaving, setLeaving] = useState<(() => void) | null>(null);

  /**
   * Reads the form again. After a question or a mark, which save on their own,
   * the texts being edited stay as they are: only a save or a round action
   * brings the draft back to what is stored. `sent` is the draft a save sent:
   * whatever was typed while it was on its way stays (and shows as unsaved).
   */
  const everLoaded = useRef(false);
  const load = useCallback(
    async ({ keepDraft = false, sent }: { keepDraft?: boolean; sent?: Draft } = {}) => {
      const result = await call<Partial<Loaded>>(signupFormEndpoint(formId));
      if (result.unauthorized) return;
      if (!result.ok || !result.data.form || !result.data.bindings) {
        // A refresh after an action that fails keeps the editor and the draft.
        if (everLoaded.current) {
          fail(result.ok ? "signup_forms_unavailable" : result.errorCode);
        } else {
          setFailed(true);
        }
        return;
      }
      const loaded = result.data as Loaded;
      everLoaded.current = true;
      setFailed(false);
      setData(loaded);
      setDraft((current) =>
        current && (keepDraft || (sent && current !== sent))
          ? current
          : draftOf(loaded.form),
      );
    },
    [call, fail, formId],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const opener = useOpenRound({ formId, onOpened: () => void load(), onUnauthorized });

  const form = data?.form ?? null;
  const dirty = useMemo(
    () =>
      Boolean(form && draft && JSON.stringify(draftOf(form)) !== JSON.stringify(draft)),
    [draft, form],
  );

  useEffect(() => {
    onDirtyChange(dirty);
    if (!dirty) return;
    // Closing or reloading the tab with unsaved edits asks first.
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, onDirtyChange]);

  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);

  if (failed) {
    return (
      <Stack $gap={16}>
        <BackLink type="button" onClick={onBack}>
          <ChevronLeft aria-hidden />
          Формы записи
        </BackLink>
        <Callout tone="danger" title="Не удалось загрузить форму">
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
  if (!data || !form || !draft) {
    return (
      <Stack $gap={16}>
        <Skeleton $height={36} $width="40%" />
        <Skeleton $height={260} />
      </Stack>
    );
  }

  const round = form.round;
  const taking = isTakingAnswers(form.phase);
  const set = (patch: Partial<Draft>) =>
    setDraft((current) => (current ? { ...current, ...patch } : current));
  const leave = (next: () => void) => (dirty ? setLeaving(() => next) : next());

  /** Saves the draft; the error code comes back for the caller to show. */
  const persist = async (): Promise<string | null> => {
    const closesAt = draft.untilDate ? parseWarsawDateTimeInput(draft.closesAt) : null;
    if (draft.untilDate && !closesAt) {
      return draft.closesAt ? "closes_at_invalid" : "closes_at_required";
    }
    const seatLimit = draft.limited ? Number(draft.seatLimit) : null;
    if (seatLimit !== null && (!Number.isInteger(seatLimit) || seatLimit < 1)) {
      return "seat_limit_invalid";
    }
    setSaving(true);
    const sent = draft;
    const result = await call(signupFormEndpoint(formId), {
      body: {
        asksCountry: draft.asksCountry,
        asksTelegram: draft.asksTelegram,
        binding: bindingFromValue(draft.binding),
        descriptionEn: draft.descriptionEn,
        descriptionPl: draft.descriptionPl,
        descriptionRu: draft.descriptionRu,
        // The round as loaded: changed meanwhile in another tab, the save is refused.
        expectedRound: round
          ? {
              closesAt: round.closesAt,
              id: round.id,
              label: round.label,
              seatLimit: round.seatLimit,
            }
          : null,
        round: { closesAt, label: draft.label, seatLimit },
        slug: draft.slug,
        titleEn: draft.titleEn,
        titlePl: draft.titlePl,
        titleRu: draft.titleRu,
      },
      method: "PATCH",
    });
    setSaving(false);
    if (result.unauthorized) return "unauthorized";
    if (!result.ok) return result.errorCode;
    done("Сохранено");
    await load({ sent });
    return null;
  };

  const save = async () => {
    const error = await persist();
    if (error && error !== "unauthorized") fail(error);
    return error === null;
  };

  /** Round actions apply to the saved form: unsaved edits are saved first. */
  const savedFirst = async () => (dirty ? save() : true);

  const close = async () => {
    setRoundAction("close");
    if (await savedFirst()) {
      const result = await call(signupFormEndpoint(formId), {
        body: { action: "close" },
        method: "POST",
      });
      if (result.ok) {
        done("Запись закрыта");
        await load();
      } else if (!result.unauthorized) {
        fail(result.errorCode);
      }
    }
    setRoundAction(null);
  };

  const openRound = async () => {
    setRoundAction("open");
    if (await savedFirst()) await opener.open();
    setRoundAction(null);
  };

  /** Errors stay inside the dialog: a toast would sit under its backdrop. */
  const startNextRound = async () => {
    if (nextRound === null) return;
    setNextRoundError("");
    const saveError = dirty ? await persist() : null;
    if (saveError) {
      if (saveError !== "unauthorized") setNextRoundError(signupErrorText(saveError));
      return;
    }
    setActing(true);
    const result = await call(signupFormEndpoint(formId), {
      body: { action: "next-round", label: nextRound },
      method: "POST",
    });
    setActing(false);
    if (result.unauthorized) return;
    if (!result.ok) {
      setNextRoundError(signupErrorText(result.errorCode));
      return;
    }
    setNextRound(null);
    done(`Начат набор «${nextRound.trim()}». Запись пока закрыта`);
    await load();
  };

  const addMark = async () => {
    if (!markLabel.trim() || addingMark) return;
    setAddingMark(true);
    const result = await call(signupFormEndpoint(formId, "marks"), {
      body: { label: markLabel },
      method: "POST",
    });
    setAddingMark(false);
    if (result.unauthorized) return;
    if (!result.ok) {
      fail(result.errorCode);
      return;
    }
    setMarkLabel("");
    await load({ keepDraft: true });
  };

  const removeMark = async () => {
    if (!removingMark) return;
    setActing(true);
    const result = await call(signupFormEndpoint(formId, "marks", removingMark.id), {
      method: "DELETE",
    });
    setActing(false);
    if (result.unauthorized) return;
    if (!result.ok) fail(result.errorCode);
    else done(`Отметка «${removingMark.label}» убрана`);
    setRemovingMark(null);
    await load({ keepDraft: true });
  };

  const deleteForm = async () => {
    setActing(true);
    const result = await call(signupFormEndpoint(formId), { method: "DELETE" });
    setActing(false);
    if (result.unauthorized) return;
    if (!result.ok) {
      setDeleting(false);
      fail(result.errorCode);
      return;
    }
    done("Форма удалена");
    onDeleted();
  };

  const siteHost = host || "annastrok.com";
  const publicUrl = `https://${siteHost}/signup/${form.slug}`;
  const textKeys = TEXT_KEYS[lang];

  return (
    <Stack $gap={20}>
      <BackLink type="button" onClick={() => leave(onBack)}>
        <ChevronLeft aria-hidden />
        Формы записи
      </BackLink>

      <EditorHeader>
        <div>
          <h1>{formTitle(form)}</h1>
          <Badge $tone={phaseTone(form.phase)}>{phaseLabel(form.phase, round)}</Badge>
        </div>
        <Row>
          {form.publishedAt ? (
            <ToneButton
              $tone="accent"
              icon={<Table2 aria-hidden />}
              onClick={() => leave(onAnswers)}
            >
              Ответы
              {round?.answers ? <CountPill>{round.answers}</CountPill> : null}
            </ToneButton>
          ) : null}
          <AdminButton
            variant="primary"
            loading={saving}
            disabled={!dirty}
            onClick={() => void save()}
          >
            Сохранить
          </AdminButton>
        </Row>
      </EditorHeader>

      <EditorGrid>
        <Stack $gap={16} data-area="main">
          <Panel
            title="Тексты"
            description="Английский обязателен: он показывается вместо пустого перевода."
            actions={
              <SegmentedTabs
                items={SIGNUP_LANG_TABS}
                label="Язык текстов"
                onChange={setLang}
                value={lang}
              />
            }
          >
            <Stack $gap={14}>
              <Field htmlFor={`${ids}-title`} label="Название">
                <Input
                  id={`${ids}-title`}
                  value={draft[textKeys.title]}
                  maxLength={120}
                  placeholder={lang === "en" ? "" : draft.titleEn}
                  onChange={(event) => set({ [textKeys.title]: event.target.value })}
                />
              </Field>
              <Field
                htmlFor={`${ids}-description`}
                label="Описание"
                hint="Описание можно менять всегда, даже пока запись открыта."
              >
                <Textarea
                  id={`${ids}-description`}
                  rows={4}
                  value={draft[textKeys.description]}
                  maxLength={2000}
                  placeholder={lang === "en" ? "" : draft.descriptionEn}
                  onChange={(event) =>
                    set({ [textKeys.description]: event.target.value })
                  }
                />
              </Field>
            </Stack>
          </Panel>

          <Panel title="Адрес и где показывать">
            <FormGrid>
              <Field
                htmlFor={`${ids}-slug`}
                label="Адрес страницы"
                hint={
                  form.hasAnswers
                    ? "На форму уже ответили, адрес не меняется."
                    : form.publishedAt && draft.slug !== form.slug
                      ? "Ссылку уже могли разослать: по старому адресу форма перестанет открываться."
                      : "Латиница, цифры и дефис. После первого ответа адрес не меняется."
                }
              >
                <SlugField>
                  <span>{siteHost}/signup/</span>
                  <Input
                    id={`${ids}-slug`}
                    value={draft.slug}
                    maxLength={60}
                    disabled={form.hasAnswers}
                    autoCapitalize="off"
                    autoCorrect="off"
                    spellCheck={false}
                    onChange={(event) => set({ slug: event.target.value.toLowerCase() })}
                  />
                </SlugField>
              </Field>
              <Field
                htmlFor={`${ids}-binding`}
                label="Привязка"
                hint={
                  form.hasAnswers
                    ? "На форму уже ответили, привязка не меняется."
                    : "К какой карточке сайта относится форма. Без привязки форма открывается только по ссылке."
                }
              >
                <BindingSelect
                  bindings={data.bindings}
                  disabled={form.hasAnswers}
                  formId={form.id}
                  id={`${ids}-binding`}
                  onChange={(binding) => set({ binding })}
                  value={draft.binding}
                />
              </Field>
            </FormGrid>
          </Panel>

          <Panel title="Текущий набор">
            <Stack $gap={16}>
              <Field
                htmlFor={`${ids}-label`}
                label="Название набора"
                hint="Для Online Group это номер потока, для офлайн-групп месяц. Видно только в админке."
              >
                <Input
                  id={`${ids}-label`}
                  value={draft.label}
                  maxLength={40}
                  onChange={(event) => set({ label: event.target.value })}
                  style={{ maxWidth: 280 }}
                />
              </Field>
              <Field
                label="Приём ответов"
                hint="Время варшавское. «Бессрочно» значит до тех пор, пока не закроешь запись вручную."
              >
                <SegmentedChoice
                  label="Приём ответов"
                  name={`${ids}-until`}
                  onChange={(value) => set({ untilDate: value === "date" })}
                  options={[
                    { label: "Бессрочно", value: "open" },
                    { label: "До даты", value: "date" },
                  ]}
                  value={draft.untilDate ? "date" : "open"}
                />
                {draft.untilDate ? (
                  <InlineRow>
                    <Input
                      aria-label="Дата и время закрытия"
                      type="datetime-local"
                      value={draft.closesAt}
                      onChange={(event) => set({ closesAt: event.target.value })}
                    />
                  </InlineRow>
                ) : null}
              </Field>
              <Field
                label="Количество мест"
                hint={
                  draft.limited
                    ? "Место занимает оплата: галочка «Оплачено» в ответах или покупка на сайте. Когда оплачены все места, новые ответы не принимаются."
                    : "Ответы принимаются в любом количестве."
                }
              >
                <SegmentedChoice
                  label="Количество мест"
                  name={`${ids}-limit`}
                  onChange={(value) => set({ limited: value === "limit" })}
                  options={[
                    { label: "Без лимита", value: "none" },
                    { label: "Лимит", value: "limit" },
                  ]}
                  value={draft.limited ? "limit" : "none"}
                />
                {draft.limited ? (
                  <InlineRow>
                    <Input
                      aria-label="Лимит мест"
                      type="number"
                      inputMode="numeric"
                      min={1}
                      value={draft.seatLimit}
                      onChange={(event) => set({ seatLimit: event.target.value })}
                    />
                    <small>
                      {plural(Number(draft.seatLimit) || 0, "место", "места", "мест")},
                      оплачено {round?.paid ?? 0}
                    </small>
                  </InlineRow>
                ) : null}
              </Field>
            </Stack>
          </Panel>

          <Panel
            title="Поля формы"
            description={taking ? "Менять можно, пока запись закрыта." : undefined}
          >
            <Stack $gap={14}>
              <Chips aria-label="Всегда в анкете">
                <FieldChip>Имя</FieldChip>
                <FieldChip>Email</FieldChip>
                <FieldChip>Instagram</FieldChip>
                <FieldChip>Согласие с политикой</FieldChip>
                {form.binding.kind === "product" ? (
                  <FieldChip>Тариф из карточки</FieldChip>
                ) : null}
              </Chips>
              <div>
                <SwitchRow>
                  <span>
                    Ник в Telegram
                    <small>По желанию человека</small>
                  </span>
                  <Switch
                    checked={draft.asksTelegram}
                    disabled={taking}
                    label="Спрашивать ник в Telegram"
                    onChange={(asksTelegram) => set({ asksTelegram })}
                  />
                </SwitchRow>
                <SwitchRow>
                  <span>
                    Страна
                    <small>По желанию человека</small>
                  </span>
                  <Switch
                    checked={draft.asksCountry}
                    disabled={taking}
                    label="Спрашивать страну"
                    onChange={(asksCountry) => set({ asksCountry })}
                  />
                </SwitchRow>
              </div>

              <div>
                <Meta style={{ fontWeight: 600, color: "var(--a-ink)" }}>
                  Свои вопросы
                </Meta>
                {form.questions.length ? (
                  <QuestionList>
                    {form.questions.map((item) => (
                      <li key={item.id}>
                        <span data-kind>{QUESTION_KIND_LABELS[item.kind]}</span>
                        <span>
                          <strong>
                            {item.labelRu || item.labelEn}
                            {item.isRequired ? (
                              <Badge $tone="neutral">обязательный</Badge>
                            ) : null}
                          </strong>
                          <small>{questionMeta(item)}</small>
                        </span>
                        <IconButton
                          type="button"
                          aria-label={`Изменить вопрос «${item.labelRu || item.labelEn}»`}
                          disabled={taking}
                          onClick={() => setQuestion({ open: true, value: item })}
                        >
                          <Pencil aria-hidden />
                        </IconButton>
                      </li>
                    ))}
                  </QuestionList>
                ) : (
                  <FieldNote>Своих вопросов пока нет.</FieldNote>
                )}
              </div>
              <AdminButton
                icon={<Plus aria-hidden />}
                disabled={taking}
                onClick={() => setQuestion({ open: true, value: null })}
                style={{ justifySelf: "start" }}
              >
                Добавить вопрос
              </AdminButton>
            </Stack>
          </Panel>

          <Panel
            title="Отметки в таблице ответов"
            description="Только для таблицы: на сайте их не видно. Строка с отметкой подсвечивается её цветом. «Оплачено» есть всегда и ставится само, когда человек покупает на сайте."
          >
            <Stack $gap={12}>
              <Chips>
                <FieldChip $fill={PAID_TONE.fill} $ink={PAID_TONE.ink}>
                  Оплачено
                </FieldChip>
                {form.marks.map((mark) => (
                  <FieldChip
                    key={mark.id}
                    $fill={markTone(mark).fill}
                    $ink={markTone(mark).ink}
                  >
                    {mark.label}
                    <button
                      type="button"
                      aria-label={`Убрать отметку «${mark.label}»`}
                      onClick={() => setRemovingMark(mark)}
                    >
                      <X aria-hidden />
                    </button>
                  </FieldChip>
                ))}
              </Chips>
              <InlineRow>
                <Input
                  aria-label="Новая отметка"
                  placeholder="Например, «Связалась»"
                  value={markLabel}
                  maxLength={40}
                  onChange={(event) => setMarkLabel(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      void addMark();
                    }
                  }}
                />
                <AdminButton
                  icon={<Plus aria-hidden />}
                  loading={addingMark}
                  disabled={!markLabel.trim()}
                  onClick={() => void addMark()}
                >
                  Отметка
                </AdminButton>
              </InlineRow>
            </Stack>
          </Panel>
        </Stack>

        <Stack $gap={16} data-area="aside">
          <Panel title="Запись">
            <Stack $gap={14}>
              <FactGrid>
                <Fact label="Сейчас" value={PHASE_WORDS[form.phase]} />
                <Fact label="Оплачено" value={round ? seatsText(round) : "0"} />
                <Fact label="Записались" value={round?.answers ?? 0} />
                <Fact
                  label={
                    form.phase === "ended"
                      ? "Закрылась"
                      : taking
                        ? "Закроется"
                        : "Дата закрытия"
                  }
                  value={
                    round?.closesAt ? formatDayMonthTime(round.closesAt) : "бессрочно"
                  }
                />
              </FactGrid>
              {form.phase === "full" ? (
                <Callout tone="warning">
                  Все места оплачены: новые ответы не принимаются. Подними лимит в
                  «Текущем наборе», чтобы продолжить.
                </Callout>
              ) : form.phase === "ended" ? (
                <Callout tone="neutral">
                  Дата закрытия прошла: ответы не принимаются. Чтобы продолжить, поставь
                  новую дату в «Текущем наборе» и открой запись.
                </Callout>
              ) : null}
              {form.publishedAt ? <CopyField label="Ссылка" value={publicUrl} /> : null}
              <Row>
                {taking ? (
                  <ToneButton
                    $tone="warning"
                    icon={<Lock aria-hidden />}
                    loading={roundAction === "close"}
                    onClick={() => void close()}
                  >
                    Закрыть запись
                  </ToneButton>
                ) : (
                  <ToneButton
                    $tone="success"
                    icon={<LockOpen aria-hidden />}
                    loading={roundAction === "open" || opener.busy}
                    onClick={() => void openRound()}
                  >
                    Открыть запись
                  </ToneButton>
                )}
                <AdminButton
                  icon={<Eye aria-hidden />}
                  onClick={() => openSignupPreview(formId)}
                >
                  Предпросмотр
                </AdminButton>
              </Row>
              {/* Its place is kept, so the panel does not jump on the first keystroke. */}
              <FieldNote
                aria-hidden={!dirty}
                style={{ visibility: dirty ? "visible" : "hidden" }}
              >
                Есть несохранённые изменения: кнопка записи сначала сохранит их, а
                предпросмотр покажет сохранённую версию.
              </FieldNote>
            </Stack>
          </Panel>
        </Stack>

        {/* On a narrow screen these come after the settings, not above «Тексты». */}
        <Stack $gap={16} data-area="later">
          {form.publishedAt && round ? (
            <Panel title="Новый набор">
              <Stack $gap={12}>
                <Meta>
                  Адрес и вопросы остаются.{" "}
                  {round.answers
                    ? answersLeaveText(round.answers, round.label)
                    : `Набор «${round.label}» уйдёт в архив`}
                  , счёт мест и проверка повторов начнутся заново.{" "}
                  {taking ? "Текущая запись закроется, а новый" : "Новый"} набор начнётся
                  закрытым: поставь дату и открой запись.
                </Meta>
                <ToneButton
                  $tone="info"
                  icon={<RotateCw aria-hidden />}
                  onClick={() => {
                    setNextRoundError("");
                    setNextRound(form.nextRoundLabel);
                  }}
                  style={{ justifySelf: "start" }}
                >
                  Начать набор «{form.nextRoundLabel}»…
                </ToneButton>
              </Stack>
            </Panel>
          ) : null}

          {!form.hasAnswers ? (
            <DangerText type="button" onClick={() => setDeleting(true)}>
              Удалить форму
            </DangerText>
          ) : null}
        </Stack>
      </EditorGrid>

      {/* On a phone «Сохранить» in the header is far up: unsaved edits keep one here. */}
      {dirty ? (
        <StickySave>
          <span>Есть несохранённые изменения</span>
          <AdminButton variant="primary" loading={saving} onClick={() => void save()}>
            Сохранить
          </AdminButton>
        </StickySave>
      ) : null}

      <SignupQuestionDialog
        formId={formId}
        open={question.open}
        question={question.value}
        onClose={() => setQuestion({ open: false, value: question.value })}
        onSaved={() => {
          setQuestion({ open: false, value: null });
          void load({ keepDraft: true });
        }}
        onUnauthorized={onUnauthorized}
      />

      {opener.dialog}

      <ConfirmDialog
        busy={acting || saving}
        confirmDisabled={!nextRound?.trim()}
        confirmLabel="Начать набор"
        description={
          round
            ? `${taking ? "Запись сейчас открыта и закроется. " : ""}Ответы набора «${round.label}» уйдут в архив формы и останутся в «Ответах». Лимит мест сохранится, дату закрытия нужно будет поставить заново.`
            : undefined
        }
        onCancel={() => setNextRound(null)}
        onConfirm={() => void startNextRound()}
        open={nextRound !== null}
        title="Новый набор"
      >
        <Field htmlFor={`${ids}-next`} label="Название набора">
          <Input
            id={`${ids}-next`}
            value={nextRound ?? ""}
            maxLength={40}
            onChange={(event) => setNextRound(event.target.value)}
          />
        </Field>
        {nextRoundError ? <Callout tone="danger">{nextRoundError}</Callout> : null}
      </ConfirmDialog>

      <ConfirmDialog
        busy={acting}
        confirmLabel="Убрать"
        description="Галочки этой отметки пропадут во всех наборах, включая архив."
        onCancel={() => setRemovingMark(null)}
        onConfirm={() => void removeMark()}
        open={removingMark !== null}
        title={removingMark ? `Убрать отметку «${removingMark.label}»?` : ""}
        tone="danger"
      />

      <ConfirmDialog
        busy={acting}
        confirmLabel="Удалить"
        description="На форму ещё никто не ответил. Удаление нельзя отменить."
        onCancel={() => setDeleting(false)}
        onConfirm={() => void deleteForm()}
        open={deleting}
        title={`Удалить форму «${formTitle(form)}»?`}
        tone="danger"
      />

      <ConfirmDialog
        confirmLabel="Уйти без сохранения"
        description="Изменения на этой странице не сохранены."
        onCancel={() => setLeaving(null)}
        onConfirm={() => {
          const next = leaving;
          setLeaving(null);
          next?.();
        }}
        open={leaving !== null}
        title="Уйти без сохранения?"
        tone="danger"
      />
    </Stack>
  );
};
