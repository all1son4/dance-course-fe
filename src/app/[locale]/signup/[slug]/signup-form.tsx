"use client";

import { useRouter } from "next/navigation";
import {
  type ChangeEvent,
  type FormEvent,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { announce, quietFieldErrors } from "@/lib/announce";
import { trackAnalyticsEvent } from "@/lib/mixpanel-analytics";
import type { SignupQuestionView } from "@/lib/signup-forms/form-state";
import {
  normalizeSignupInstagram,
  normalizeSignupTelegram,
  type SignupFieldError,
  validateSignupAnswer,
} from "@/lib/signup-forms/submission";

import { FormCard, FormCardTitle, PreviewNote } from "./page.styles";
import { SignupContactFields } from "./signup-contact-fields";
import {
  DRAFT_VERSION,
  emptyValues,
  FIELD_ORDER,
  knownCodes,
  moveToNextField,
  type SignupFormProps,
  type Status,
  SUBMIT_TIMEOUT_MS,
  type Values,
} from "./signup-form.helpers";
import { FormFields } from "./signup-form.styles";
import { SignupChoices, SignupQuestion } from "./signup-questions";
import { SignupClosedCard, SignupResult } from "./signup-result";
import { SignupSubmit } from "./signup-submit";
import { useSignupDraft } from "./use-signup-draft";

export type { SignupFormCopy } from "./signup-form.helpers";

const subscribeNever = () => () => {};
/** False in the server's HTML and while it hydrates, true once the form runs. */
const useHydrated = () =>
  useSyncExternalStore(
    subscribeNever,
    () => true,
    () => false,
  );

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
}: SignupFormProps) {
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

  useSignupDraft({
    arrivedClosedRef: arrivedClosed,
    draftKey,
    presetOfferId,
    previewNote,
    productCode,
    rules,
    sentValuesRef: sentValues,
    setValues,
    slug,
    status,
    submissionKeyRef: submissionKey,
    values,
  });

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

  const questionMessage = (
    question: SignupQuestionView,
    error: SignupFieldError | undefined,
  ) =>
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
        // The site answered, but not with a result: a failure on our side, not the
        // person's connection, so the way to reach the admin is offered too.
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
      // The server's rules differ from the ones on the page only when the admin changed
      // the form meanwhile: the page reloads them and says so.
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

  // The result goes into the form's own card: the card stays on the page and
  // only what is inside it changes.
  if (status === "accepted" || status === "duplicate")
    return (
      <FormCard data-signup-result>
        <SignupResult
          backPath={backPath}
          copy={copy}
          formTitle={formTitle}
          status={status}
          titleRef={resultTitleRef}
          values={values}
        />
      </FormCard>
    );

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
        {asksTariff ? (
          <SignupChoices
            id="offerId"
            label={copy.fields.tariff.label}
            options={tariffs.map((tariff) => ({ code: tariff.id, label: tariff.label }))}
            multiple={false}
            chosen={values.offerId ? [values.offerId] : []}
            onPick={(code) => setValues((current) => ({ ...current, offerId: code }))}
            blur={blur}
            fieldMessage={fieldMessage}
          />
        ) : null}

        <SignupContactFields
          blur={blur}
          copy={copy}
          countryOptions={countryOptions}
          fieldMessage={fieldMessage}
          focusedField={focusedField}
          isComplete={isComplete}
          isShown={isShown}
          rules={rules}
          setField={setField}
          setFocusedField={setFocusedField}
          setValues={setValues}
          values={values}
        />

        {rules.questions.map((question) => (
          <SignupQuestion
            key={question.id}
            blur={blur}
            copy={copy}
            fieldMessage={fieldMessage}
            question={question}
            setAnswer={setAnswer}
            toggleOption={toggleOption}
            values={values}
          />
        ))}

        <SignupSubmit
          consent={consent}
          consentText={consentText}
          copy={copy}
          fieldMessage={fieldMessage}
          hydrated={hydrated}
          setConsent={setConsent}
          status={status}
          submitContact={submitContact}
          submitError={submitError}
          trapRef={trapRef}
        />
      </FormFields>
    </FormCard>
  );
}
