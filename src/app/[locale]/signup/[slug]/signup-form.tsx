"use client";

import { useRouter } from "next/navigation";
import {
  type ChangeEvent,
  type ComponentProps,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import Button from "@/components/common/Button";
import Checkbox from "@/components/common/Checkbox";
import EmailSuggestion from "@/components/common/EmailSuggestion";
import Input from "@/components/common/Input";
import type { InputOption } from "@/components/common/Input/Input.types";
import { useFieldErrorAnnouncement } from "@/components/common/Input/useFieldErrorAnnouncement";
import { SUPPORT_TELEGRAM_URL } from "@/constants/links";
import { announce, quietFieldErrors } from "@/lib/announce";
import { getEmailSuggestion } from "@/lib/email-suggestion";
import { trackAnalyticsEvent } from "@/lib/mixpanel-analytics";
import type { SignupLocale, SignupQuestionView } from "@/lib/signup-forms/form-state";
import {
  normalizeSignupInstagram,
  normalizeSignupTelegram,
  SIGNUP_FULL_NAME_MAX,
  SIGNUP_LONG_TEXT_MAX,
  SIGNUP_SHORT_TEXT_MAX,
  type SignupFieldError,
  type SignupFormRules,
  validateSignupAnswer,
} from "@/lib/signup-forms/submission";

import { AgreementLink } from "../../payment/page.styles";
import { FormCard, FormCardTitle, PreviewNote } from "./page.styles";
import {
  ChoiceFrame,
  ChoiceInput,
  ChoiceMark,
  ChoiceRow,
  ErrorReveal,
  ErrorText,
  FieldBlock,
  FieldPair,
  FormFields,
  GroupLabel,
  Hint,
  NoScriptNote,
  QuietMark,
  ResultActions,
  ResultBox,
  ResultIcon,
  ResultLink,
  ResultText,
  ResultTitle,
  RingDot,
  SubmitContact,
  SubmitRow,
  TextAreaField,
  TrapField,
} from "./signup-form.styles";

export type SignupFormCopy = {
  cardTitle: string;
  optional: string;
  severalOptions: string;
  fields: {
    country: { label: string; placeholder: string };
    email: { hint: string; label: string; placeholder: string; suggestion: string };
    fullName: { label: string; placeholder: string };
    instagram: { label: string; placeholder: string };
    tariff: { label: string };
    telegram: { label: string; placeholder: string };
    textPlaceholder: string;
  };
  errors: Record<
    | "choiceRequired"
    | "consent"
    | "countryInvalid"
    | "emailInvalid"
    | "emailRequired"
    | "formChanged"
    | "fullNameRequired"
    | "instagramInvalid"
    | "instagramRequired"
    | "network"
    | "rateLimited"
    | "server"
    | "telegramInvalid"
    | "textRequired"
    | "tooLong",
    string
  >;
  submit: string;
  sending: string;
  noScript: string;
  accepted: {
    title: string;
    text: string;
    fixHandle: string;
    contact: string;
    back: string;
  };
  duplicate: { title: string; text: string; contact: string; back: string };
  closed: { title: string; text: string; back: string };
  full: { title: string; text: string; back: string };
};

type Values = {
  answers: Record<string, string | string[]>;
  country: string;
  email: string;
  fullName: string;
  instagram: string;
  offerId: string;
  telegram: string;
};

type Status = "accepted" | "closed" | "duplicate" | "full" | "idle" | "sending";

const DRAFT_VERSION = "v1";
const subscribeNever = () => () => {};
/** False in the server's HTML and while it hydrates, true once the form runs. */
const useHydrated = () =>
  useSyncExternalStore(
    subscribeNever,
    () => true,
    () => false,
  );
/** Longer than the database's slowest wake (20 s to connect) plus the write. */
const SUBMIT_TIMEOUT_MS = 35_000;
const FIELD_ORDER = ["offerId", "fullName", "email", "instagram", "telegram", "country"];

const emptyValues = (presetOfferId: string | null): Values => ({
  answers: {},
  country: "",
  email: "",
  fullName: "",
  instagram: "",
  offerId: presetOfferId ?? "",
  telegram: "",
});

const CheckIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M5 12.5 10 17 19 7.5"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const ListIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <rect
      x="5"
      y="4"
      width="14"
      height="16"
      rx="2.5"
      stroke="currentColor"
      strokeWidth="1.6"
    />
    <path
      d="M8.5 12 11 14.5 15.5 9.5"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const LockIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <rect
      x="5"
      y="10.5"
      width="14"
      height="9.5"
      rx="2.5"
      stroke="currentColor"
      strokeWidth="1.6"
    />
    <path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" stroke="currentColor" strokeWidth="1.6" />
  </svg>
);

/** The «запись закрыта» or «места закончились» card, also rendered by the page. */
const SignupClosedCard = ({
  backPath,
  copy,
  titleRef,
}: {
  backPath: string;
  copy: SignupFormCopy["closed" | "full"];
  /** Given when the card replaces a sent form: the result then takes the focus. */
  titleRef?: RefObject<HTMLHeadingElement | null>;
}) => (
  <FormCard data-signup-result>
    <ResultBox>
      <ResultIcon $tone="muted">
        <LockIcon />
      </ResultIcon>
      <ResultTitle ref={titleRef} tabIndex={titleRef ? -1 : undefined}>
        {copy.title}
      </ResultTitle>
      <ResultText>{copy.text}</ResultText>
      <ResultActions>
        <Button buttonText={copy.back} href={backPath} variant="secondary" size="sm" />
      </ResultActions>
    </ResultBox>
  </FormCard>
);

/** A large field that fits its text, a draft brought back after a reload included. */
const GrowingTextArea = (props: ComponentProps<typeof TextAreaField>) => {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${element.scrollHeight + 2}px`;
  }, [props.value]);
  return <TextAreaField ref={ref} {...props} />;
};

/** Option codes the question still has: a draft may carry one since removed. */
const knownCodes = (question: SignupQuestionView, codes: string[]) =>
  codes.filter((code) => question.options.some((option) => option.code === code));

/*
 * Enter walks to the next field, as in the checkout: a phone's «Далее» must not
 * send the whole form and paint every empty field red. A choice question is one
 * stop (its chosen option, else its first), Enter on an option moves on rather
 * than changing the answer, the consent box is the last stop, and Enter there
 * sends the form.
 */
const moveToNextField = (event: KeyboardEvent<HTMLFormElement>) => {
  const target = event.target;
  if (
    event.key !== "Enter" ||
    event.nativeEvent.isComposing ||
    !(target instanceof HTMLInputElement)
  ) {
    return;
  }
  const isChoice = (element: Element) =>
    element instanceof HTMLInputElement &&
    (element.type === "checkbox" || element.type === "radio");
  const stopOf = (element: HTMLElement) => {
    const group = isChoice(element)
      ? element.closest('[role="group"], [role="radiogroup"]')
      : null;
    return group
      ? (group.querySelector<HTMLElement>("input:checked") ??
          group.querySelector<HTMLElement>("input") ??
          element)
      : element;
  };
  const stops = [
    ...new Set(
      [...event.currentTarget.querySelectorAll<HTMLElement>("input, select, textarea")]
        .filter((element) => element.tabIndex >= 0)
        .map(stopOf),
    ),
  ];
  const next = stops[stops.indexOf(stopOf(target)) + 1];
  if (next) {
    event.preventDefault();
    next.focus();
  } else if (isChoice(target)) {
    // A text field sends the form by itself; a checkbox does not.
    event.preventDefault();
    event.currentTarget.requestSubmit();
  }
};

/**
 * Read with its field (aria-describedby) and said aloud from here as it opens,
 * not by a live row: a send's errors open quietly (see announce.ts).
 */
const ErrorLine = ({ id, message }: { id: string; message: string }) => {
  const rowRef = useFieldErrorAnnouncement(message);
  const [shown, setShown] = useState(message);
  if (message && shown !== message) setShown(message);
  return (
    <ErrorReveal $isOpen={Boolean(message)}>
      <div>
        <ErrorText
          ref={rowRef}
          id={id}
          aria-hidden={message ? undefined : true}
          $isVisible={Boolean(message)}
        >
          {message || shown}
        </ErrorText>
      </div>
    </ErrorReveal>
  );
};

/** "Question (optional)": the note is quiet, in brackets, never set off by dots. */
const withNote = (text: string, notes: Array<string | undefined>) => {
  const note = notes.filter(Boolean).join(", ");
  return note ? `${text} (${note})` : text;
};

const groupLabel = (text: string, notes: Array<string | undefined>) => {
  const note = notes.filter(Boolean).join(", ");
  return (
    <>
      {text}
      {note ? <QuietMark>{`\u00a0(${note})`}</QuietMark> : null}
    </>
  );
};

/** The checkout's own privacy line, its link opening the policy without ticking the box. */
const ConsentText = ({ text }: { text: string }) => {
  const parts = /^([^]*?)<link>([^]*?)<\/link>([^]*)$/u.exec(text);
  if (!parts) return <>{text}</>;
  return (
    <>
      {parts[1]}
      <AgreementLink
        href="/privacy-policy"
        target="_blank"
        rel="noopener noreferrer"
        onClick={(event) => event.stopPropagation()}
        onMouseDown={(event) => event.stopPropagation()}
      >
        {parts[2]}
      </AgreementLink>
      {parts[3]}
    </>
  );
};

export default function SignupForm({
  backPath,
  closedAs = null,
  consentText,
  copy,
  countryOptions,
  formTitle,
  locale,
  presetOfferId,
  previewNote = "",
  productCode,
  rules,
  slug,
  tariffs,
}: {
  backPath: string;
  /**
   * The page found sign-up closed or full. The form itself shows that card, so a
   * refresh after a refused send changes its props instead of swapping in a new
   * card: no second entrance, and the focus stays on the result.
   */
  closedAs?: "closed" | "full" | null;
  /** "… <link>privacy policy</link>." as the checkout words it. */
  consentText: string;
  copy: SignupFormCopy;
  countryOptions: InputOption[];
  formTitle: string;
  locale: SignupLocale;
  presetOfferId: string | null;
  /** The admin's preview: the form works, nothing is sent and nothing is counted. */
  previewNote?: string;
  productCode: string | null;
  rules: SignupFormRules;
  slug: string;
  /** Shown as a question only when the link did not bring the tariff. */
  tariffs: Array<{ id: string; label: string }>;
}) {
  const router = useRouter();
  const [values, setValues] = useState<Values>(() => emptyValues(presetOfferId));
  const [consent, setConsent] = useState(false);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [submitted, setSubmitted] = useState(false);
  const [focusedField, setFocusedField] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>(closedAs ?? "idle");
  // The page closing under an open form (a refresh after a refused send).
  const [seenClosedAs, setSeenClosedAs] = useState(closedAs);
  if (closedAs !== seenClosedAs) {
    setSeenClosedAs(closedAs);
    if (closedAs && (status === "idle" || status === "sending")) setStatus(closedAs);
  }
  /** Arrived on a closed form: the page does not jump or move the focus. */
  const arrivedClosed = useRef(closedAs !== null);
  const [submitError, setSubmitError] = useState("");
  const submissionKey = useRef<string | null>(null);
  /** The values the key was sent with: changed after a failed try, they get a new key. */
  const sentValues = useRef<string | null>(null);
  const [submitContact, setSubmitContact] = useState(false);
  const resultTitleRef = useRef<HTMLHeadingElement>(null);
  const trapRef = useRef<HTMLInputElement>(null);
  const draftKey = `signup-form-draft:${DRAFT_VERSION}:${slug}`;
  const asksTariff = tariffs.length > 1 && !presetOfferId;
  const hydrated = useHydrated();

  useEffect(() => {
    if (!previewNote && !arrivedClosed.current) {
      void trackAnalyticsEvent("signup_form_viewed", {
        form_slug: slug,
        offer_id: presetOfferId ?? undefined,
        product_code: productCode ?? undefined,
      });
    }
    // The draft lives for this tab only: what the person typed, back after a reload
    // or a trip out of Instagram's browser. It needs no consent: nothing leaves the tab.
    try {
      const saved = sessionStorage.getItem(draftKey);
      if (saved) {
        const draft = JSON.parse(saved) as {
          key?: string;
          sent?: string;
          values?: Partial<Values>;
        };
        const answers = { ...draft.values?.answers };
        for (const question of rules.questions) {
          const value = answers[question.id];
          if (Array.isArray(value)) answers[question.id] = knownCodes(question, value);
        }
        setValues((current) => ({
          ...current,
          ...draft.values,
          answers,
          offerId: presetOfferId ?? draft.values?.offerId ?? current.offerId,
        }));
        submissionKey.current = draft.key ?? null;
        sentValues.current = draft.sent ?? null;
      }
    } catch {
      // Storage can be blocked; the form simply starts empty.
    }
    // Typed before the page's scripts ran (a slow phone): the letters are in the
    // fields but not in the form's state, which would call them empty on send.
    // What is already in a field wins over an older draft.
    const typed = (id: string) =>
      (document.getElementById(id) as HTMLInputElement | HTMLTextAreaElement | null)
        ?.value ?? "";
    const typedText = Object.fromEntries(
      rules.questions
        .filter(
          (question) => question.kind === "short_text" || question.kind === "long_text",
        )
        .map((question) => [question.id, typed(`signup-${question.id}`)])
        .filter(([, value]) => value),
    );
    const typedFields = Object.fromEntries(
      (["fullName", "email", "instagram", "telegram"] as const)
        .map((field) => [field, typed(`signup-${field}`)])
        .filter(([, value]) => value),
    );
    if (Object.keys(typedFields).length || Object.keys(typedText).length) {
      setValues((current) => ({
        ...current,
        ...typedFields,
        answers: { ...current.answers, ...typedText },
      }));
    }
    // Only on arrival: a refresh that brings new questions keeps what is typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftKey, presetOfferId, previewNote, productCode, slug]);

  useEffect(() => {
    if (status !== "idle") return;
    const timer = window.setTimeout(() => {
      try {
        sessionStorage.setItem(
          draftKey,
          JSON.stringify({
            key: submissionKey.current,
            sent: sentValues.current,
            values,
          }),
        );
      } catch {
        // Not saving a draft is harmless.
      }
    }, 300);
    return () => window.clearTimeout(timer);
  }, [draftKey, status, values]);

  // A result replaces the form while the page is scrolled down to the button:
  // back to the top, where the whole result fits one phone screen, and the
  // result's title takes the focus so a screen reader says it.
  useEffect(() => {
    if (status === "idle" || status === "sending") return;
    if (arrivedClosed.current) {
      arrivedClosed.current = false;
      return;
    }
    window.scrollTo({ top: 0 });
    resultTitleRef.current?.focus({ preventScroll: true });
  }, [status]);

  const validation = validateSignupAnswer(values, rules);
  const errors: Record<string, SignupFieldError> = validation.ok ? {} : validation.errors;
  if (!consent) errors.consent = "required";
  const isShown = (field: string) =>
    Boolean((touched[field] || submitted) && errors[field]);

  const questionMessage = (question: SignupQuestionView, error: SignupFieldError) =>
    error === "too_long"
      ? copy.errors.tooLong
      : question.kind === "single_choice" || question.kind === "multi_choice"
        ? copy.errors.choiceRequired
        : copy.errors.textRequired;

  /** The words for a field's error, whether it is on screen yet or not. */
  const errorText = (field: string): string => {
    const error = errors[field];
    switch (field) {
      case "fullName":
        return error === "too_long" ? copy.errors.tooLong : copy.errors.fullNameRequired;
      case "email":
        return error === "required"
          ? copy.errors.emailRequired
          : copy.errors.emailInvalid;
      case "instagram":
        return error === "required"
          ? copy.errors.instagramRequired
          : copy.errors.instagramInvalid;
      case "telegram":
        return copy.errors.telegramInvalid;
      case "country":
        return copy.errors.countryInvalid;
      case "offerId":
        return copy.errors.choiceRequired;
      case "consent":
        return copy.errors.consent;
      default: {
        const question = rules.questions.find((candidate) => candidate.id === field);
        return question ? questionMessage(question, error) : "";
      }
    }
  };
  const fieldMessage = (field: string) => (isShown(field) ? errorText(field) : "");

  const isComplete = (field: keyof Omit<Values, "answers">) =>
    Boolean(touched[field] && values[field].trim() && !errors[field]);

  const setField =
    (field: keyof Omit<Values, "answers">) =>
    (event: ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      setValues((current) => ({ ...current, [field]: event.target.value }));

  // Like the checkout, a handle settles into its canonical form when the field is
  // left: a pasted profile link becomes the nickname the person will see sent.
  const blur = (field: string) => () => {
    setFocusedField(null);
    setTouched((current) => ({ ...current, [field]: true }));
    const settle =
      field === "instagram"
        ? normalizeSignupInstagram
        : field === "telegram"
          ? normalizeSignupTelegram
          : null;
    if (!settle) return;
    setValues((current) => {
      const raw = current[field as "instagram" | "telegram"];
      const settled = raw.trim() ? settle(raw) : raw;
      return settled === raw ? current : { ...current, [field]: settled };
    });
  };

  const setAnswer = (questionId: string, value: string | string[]) =>
    setValues((current) => ({
      ...current,
      answers: { ...current.answers, [questionId]: value },
    }));

  const toggleOption = (question: SignupQuestionView, code: string) => {
    if (question.kind === "single_choice") {
      setAnswer(question.id, [code]);
      return;
    }
    const chosen = Array.isArray(values.answers[question.id])
      ? knownCodes(question, values.answers[question.id] as string[])
      : [];
    setAnswer(
      question.id,
      chosen.includes(code) ? chosen.filter((item) => item !== code) : [...chosen, code],
    );
  };

  const focusFirstError = () => {
    const order = [
      ...FIELD_ORDER,
      ...rules.questions.map((question) => question.id),
      "consent",
    ];
    const first = order.find((field) => errors[field]);
    if (!first) return;
    const message = errorText(first);
    // Every error opens at once; only the first is pointed at.
    quietFieldErrors();
    window.setTimeout(() => {
      const element = document.getElementById(`signup-${first}`);
      // A choice question is a block: its chosen or first option takes the focus.
      const target =
        element && !element.matches("input, select, textarea")
          ? (element.querySelector<HTMLElement>("input:checked") ??
            element.querySelector<HTMLElement>("input") ??
            element)
          : element;
      element?.scrollIntoView({ behavior: "smooth", block: "center" });
      // The focus is read with the field's message. Already there (Enter on the
      // consent box), it cannot move, so the message is said instead.
      if (element?.contains(document.activeElement)) announce(message);
      target?.focus({ preventScroll: true });
    }, 30);
  };

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (status === "sending") return;
    if (!validation.ok || !consent) {
      setSubmitted(true);
      focusFirstError();
      return;
    }
    if (previewNote) {
      setSubmitError(previewNote);
      return;
    }

    // The same answers sent again keep their key, so a retry after a lost reply
    // is the same answer; answers changed after a failed try are a new one.
    const payload = JSON.stringify(values);
    if (submissionKey.current && sentValues.current !== payload) {
      submissionKey.current = null;
    }
    submissionKey.current ??= crypto.randomUUID();
    sentValues.current = payload;
    // Saved before the request, not after: a reload while it is on its way
    // (a slow database start, Instagram's browser closing) keeps the key.
    try {
      sessionStorage.setItem(
        draftKey,
        JSON.stringify({ key: submissionKey.current, sent: payload, values }),
      );
    } catch {
      // Without storage a reload simply starts over.
    }
    setStatus("sending");
    setSubmitError("");
    setSubmitContact(false);
    let result: "accepted" | "closed" | "duplicate" | "error" | "full" | "invalid" =
      "error";
    try {
      const response = await fetch(`/api/signup/${encodeURIComponent(slug)}`, {
        body: JSON.stringify({
          ...values,
          consentAccepted: consent,
          locale,
          submissionKey: submissionKey.current,
          website: trapRef.current?.value ?? "",
        }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
        // A request that hangs ends as a network error; the kept key makes the
        // retry the same answer if the first one did arrive.
        signal:
          typeof AbortSignal.timeout === "function"
            ? AbortSignal.timeout(SUBMIT_TIMEOUT_MS)
            : undefined,
      });
      const body = (await response.json().catch(() => ({}))) as { status?: string };
      if (response.ok && (body.status === "accepted" || body.status === "duplicate")) {
        result = body.status;
      } else if (response.status === 404 || response.status === 409) {
        // Closed, unpublished or gone since the page opened: the person sees that
        // sign-up is closed. A closed round also refreshes the page around the
        // card, so the plate no longer says it is open.
        result = body.status === "full" ? "full" : "closed";
        if (response.status === 409) router.refresh();
      } else if (response.status === 422) {
        result = "invalid";
      } else if (response.status === 429) {
        setSubmitError(copy.errors.rateLimited);
      } else {
        // The site answered, but not with a result: a failure on our side, not
        // the person's connection, so the way to reach Anna is offered too.
        setSubmitError(copy.errors.server);
        setSubmitContact(true);
      }
    } catch {
      setSubmitError(copy.errors.network);
    }

    void trackAnalyticsEvent("signup_form_result", { form_slug: slug, result });
    if (
      result === "accepted" ||
      result === "duplicate" ||
      result === "closed" ||
      result === "full"
    ) {
      try {
        sessionStorage.removeItem(draftKey);
      } catch {
        // Nothing to clean up.
      }
      setStatus(result);
      return;
    }
    setStatus("idle");
    if (result === "invalid") {
      setSubmitted(true);
      // The server's rules differ from the ones on the page only when Anna
      // changed the form meanwhile: the page reloads them and says so.
      if (validation.ok && consent) {
        setSubmitError(copy.errors.formChanged);
        router.refresh();
      } else {
        focusFirstError();
      }
    }
  };

  if (status === "closed" || status === "full")
    return (
      <SignupClosedCard
        backPath={backPath}
        copy={status === "full" ? copy.full : copy.closed}
        titleRef={resultTitleRef}
      />
    );

  if (status === "accepted" || status === "duplicate") {
    const firstName = values.fullName.trim().split(/\s+/u)[0] ?? "";
    const instagramShown = `@${normalizeSignupInstagram(values.instagram)}`;
    const isAccepted = status === "accepted";
    return (
      <FormCard data-signup-result>
        <ResultBox>
          <ResultIcon $tone={isAccepted ? "success" : "info"}>
            {isAccepted ? <CheckIcon /> : <ListIcon />}
          </ResultIcon>
          <ResultTitle ref={resultTitleRef} tabIndex={-1}>
            {isAccepted ? copy.accepted.title : copy.duplicate.title}
          </ResultTitle>
          <ResultText>
            {/* Replacer functions: a «$» in a name is not a pattern. */}
            {(isAccepted ? copy.accepted.text : copy.duplicate.text)
              .replace("{name}", () => firstName)
              .replace("{form}", () => formTitle)
              .replace("{instagram}", () => instagramShown)}
            {isAccepted ? (
              <>
                {" "}
                {/* The handle Anna will write to, with a way out for a typo. */}
                {copy.accepted.fixHandle}{" "}
                <ResultLink
                  href={SUPPORT_TELEGRAM_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {copy.accepted.contact}
                </ResultLink>
              </>
            ) : null}
          </ResultText>
          <ResultActions>
            {isAccepted ? null : (
              <Button
                buttonText={copy.duplicate.contact}
                href={SUPPORT_TELEGRAM_URL}
                target="_blank"
                rel="noopener noreferrer"
                variant="secondary"
                size="sm"
              />
            )}
            <Button
              buttonText={isAccepted ? copy.accepted.back : copy.duplicate.back}
              href={backPath}
              variant="secondary"
              size="sm"
            />
          </ResultActions>
        </ResultBox>
      </FormCard>
    );
  }

  const emailSuggestion =
    !isShown("email") &&
    getEmailSuggestion(values.email, { isTyping: focusedField === "email" });
  const choiceColumns = (count: number) => (count === 2 || count === 4 ? 2 : 1);

  const renderChoices = (
    id: string,
    label: ReactNode,
    options: Array<{ code: string; label: string }>,
    multiple: boolean,
    chosen: string[],
    onPick: (code: string) => void,
  ) => {
    const message = fieldMessage(id);
    return (
      <FieldBlock id={`signup-${id}`} tabIndex={-1} key={id}>
        <GroupLabel id={`signup-${id}-label`}>{label}</GroupLabel>
        <ChoiceFrame
          role={multiple ? "group" : "radiogroup"}
          aria-labelledby={`signup-${id}-label`}
          aria-describedby={message ? `signup-${id}-error` : undefined}
          $hasError={Boolean(message)}
          $isAnswered={chosen.length > 0}
          $columns={choiceColumns(options.length)}
        >
          {options.map((option) => (
            <ChoiceRow key={option.code} $columns={choiceColumns(options.length)}>
              <ChoiceInput
                type={multiple ? "checkbox" : "radio"}
                name={`signup-${id}`}
                value={option.code}
                checked={chosen.includes(option.code)}
                onChange={() => onPick(option.code)}
                onBlur={blur(id)}
              />
              <span>{option.label}</span>
              <ChoiceMark $shape={multiple ? "square" : "ring"} aria-hidden="true">
                {multiple ? (
                  <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                    <path
                      d="M2.5 6.2 5 8.6 9.6 3.6"
                      stroke="#fff"
                      strokeWidth="1.7"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                ) : (
                  <RingDot />
                )}
              </ChoiceMark>
            </ChoiceRow>
          ))}
        </ChoiceFrame>
        <ErrorLine id={`signup-${id}-error`} message={message} />
      </FieldBlock>
    );
  };

  const renderQuestion = (question: SignupQuestionView) => {
    const mark = question.isRequired ? undefined : copy.optional;
    if (question.kind === "single_choice" || question.kind === "multi_choice") {
      const multiple = question.kind === "multi_choice";
      const raw = values.answers[question.id];
      return renderChoices(
        question.id,
        groupLabel(question.label, [multiple ? copy.severalOptions : undefined, mark]),
        question.options,
        multiple,
        Array.isArray(raw) ? raw : [],
        (code) => toggleOption(question, code),
      );
    }

    const value =
      typeof values.answers[question.id] === "string"
        ? (values.answers[question.id] as string)
        : "";
    const message = fieldMessage(question.id);
    if (question.kind === "short_text") {
      return (
        <Input
          key={question.id}
          id={`signup-${question.id}`}
          name={`signup-${question.id}`}
          label={withNote(question.label, [mark])}
          placeholder={copy.fields.textPlaceholder}
          value={value}
          maxLength={SIGNUP_SHORT_TEXT_MAX}
          errorMessage={message}
          enterKeyHint="next"
          onChange={(event) => setAnswer(question.id, event.target.value)}
          onBlur={blur(question.id)}
        />
      );
    }

    return (
      <FieldBlock key={question.id}>
        <GroupLabel as="label" htmlFor={`signup-${question.id}`}>
          {groupLabel(question.label, [mark])}
        </GroupLabel>
        <GrowingTextArea
          id={`signup-${question.id}`}
          name={`signup-${question.id}`}
          rows={4}
          maxLength={SIGNUP_LONG_TEXT_MAX}
          placeholder={copy.fields.textPlaceholder}
          value={value}
          aria-invalid={message ? true : undefined}
          aria-describedby={message ? `signup-${question.id}-error` : undefined}
          onChange={(event) => setAnswer(question.id, event.target.value)}
          onBlur={blur(question.id)}
          $hasError={Boolean(message)}
          $variant="primary"
        />
        {value.length >= SIGNUP_LONG_TEXT_MAX * 0.8 && !message ? (
          <Hint>
            {value.length} / {SIGNUP_LONG_TEXT_MAX}
          </Hint>
        ) : null}
        <ErrorLine id={`signup-${question.id}-error`} message={message} />
      </FieldBlock>
    );
  };

  return (
    <FormCard>
      <FormCardTitle>{copy.cardTitle}</FormCardTitle>
      {previewNote ? <PreviewNote>{previewNote}</PreviewNote> : null}
      <FormFields
        method="post"
        noValidate
        onKeyDown={moveToNextField}
        onSubmit={onSubmit}
      >
        {asksTariff
          ? renderChoices(
              "offerId",
              copy.fields.tariff.label,
              tariffs.map((tariff) => ({ code: tariff.id, label: tariff.label })),
              false,
              values.offerId ? [values.offerId] : [],
              (code) => setValues((current) => ({ ...current, offerId: code })),
            )
          : null}

        <Input
          id="signup-fullName"
          name="fullName"
          label={copy.fields.fullName.label}
          placeholder={copy.fields.fullName.placeholder}
          value={values.fullName}
          autoComplete="name"
          autoCapitalize="words"
          maxLength={SIGNUP_FULL_NAME_MAX}
          enterKeyHint="next"
          errorMessage={fieldMessage("fullName")}
          isComplete={isComplete("fullName")}
          onChange={setField("fullName")}
          onBlur={blur("fullName")}
        />

        <FieldPair>
          <Input
            id="signup-email"
            name="email"
            type="email"
            label={copy.fields.email.label}
            placeholder={copy.fields.email.placeholder}
            value={values.email}
            autoComplete="email"
            inputMode="email"
            enterKeyHint="next"
            errorMessage={fieldMessage("email")}
            isComplete={isComplete("email")}
            hint={
              emailSuggestion ? (
                <EmailSuggestion
                  label={copy.fields.email.suggestion}
                  onApply={(suggested) =>
                    setValues((current) => ({ ...current, email: suggested }))
                  }
                  suggestion={emailSuggestion}
                />
              ) : (
                copy.fields.email.hint
              )
            }
            onChange={setField("email")}
            onFocus={() => setFocusedField("email")}
            onBlur={blur("email")}
          />
          <Input
            id="signup-instagram"
            name="instagram"
            label={copy.fields.instagram.label}
            placeholder={copy.fields.instagram.placeholder}
            prefix="@"
            value={values.instagram.replace(/^@+/u, "")}
            autoComplete="off"
            isHandle
            enterKeyHint="next"
            errorMessage={fieldMessage("instagram")}
            isComplete={isComplete("instagram")}
            onChange={setField("instagram")}
            onBlur={blur("instagram")}
          />
          {rules.asksTelegram ? (
            <Input
              id="signup-telegram"
              name="telegram"
              label={withNote(copy.fields.telegram.label, [copy.optional])}
              placeholder={copy.fields.telegram.placeholder}
              prefix="@"
              value={values.telegram.replace(/^@+/u, "")}
              autoComplete="off"
              isHandle
              enterKeyHint="next"
              errorMessage={fieldMessage("telegram")}
              isComplete={isComplete("telegram")}
              onChange={setField("telegram")}
              onBlur={blur("telegram")}
            />
          ) : null}
          {rules.asksCountry ? (
            <Input
              id="signup-country"
              name="country"
              label={withNote(copy.fields.country.label, [copy.optional])}
              placeholder={copy.fields.country.placeholder}
              value={values.country}
              autoComplete="country"
              selectOptions={countryOptions}
              errorMessage={fieldMessage("country")}
              isComplete={Boolean(values.country)}
              onChange={setField("country")}
              onBlur={blur("country")}
            />
          ) : null}
        </FieldPair>

        {rules.questions.map(renderQuestion)}

        <Checkbox
          name="signup-consent"
          checked={consent}
          onChange={(event) => setConsent(event.target.checked)}
          errorMessage={fieldMessage("consent")}
          placeholder={<ConsentText text={consentText} />}
        />

        {/* A name and label no autofill or password manager fills on its own:
            a real person who tripped the trap would never be signed up. */}
        <TrapField aria-hidden="true">
          <label htmlFor="signup-extra-field">Leave this empty</label>
          <input
            id="signup-extra-field"
            ref={trapRef}
            name="signup-extra-field"
            tabIndex={-1}
            autoComplete="off"
            data-1p-ignore
            data-lpignore="true"
          />
        </TrapField>

        {/* Without the page's scripts a send would post the answers nowhere and
            reload an empty form: before they run the button does not send (and
            with no submit button Enter in a field does not either). */}
        <noscript>
          <NoScriptNote>{copy.noScript}</NoScriptNote>
        </noscript>
        <SubmitRow>
          <Button
            type={hydrated ? "submit" : "button"}
            buttonText={copy.submit}
            isLoading={status === "sending"}
            loadingText={copy.sending}
          />
          <ErrorLine id="signup-submit-error" message={submitError} />
          {submitContact ? (
            <SubmitContact
              href={SUPPORT_TELEGRAM_URL}
              target="_blank"
              rel="noopener noreferrer"
            >
              {copy.duplicate.contact}
            </SubmitContact>
          ) : null}
        </SubmitRow>
      </FormFields>
    </FormCard>
  );
}
