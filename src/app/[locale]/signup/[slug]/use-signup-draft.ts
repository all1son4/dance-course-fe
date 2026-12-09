"use client";

import { type Dispatch, type RefObject, type SetStateAction, useEffect } from "react";

import { trackAnalyticsEvent } from "@/lib/mixpanel-analytics";
import type { SignupFormRules } from "@/lib/signup-forms/submission";

import { knownCodes, type Status, type Values } from "./signup-form.helpers";

/**
 * The form's draft in sessionStorage. On arrival: the view is counted, the draft
 * comes back, and what was typed before the scripts ran is taken in. While the
 * form is open: the draft is saved as it changes.
 */
export const useSignupDraft = ({
  arrivedClosedRef,
  draftKey,
  presetOfferId,
  previewNote,
  productCode,
  rules,
  sentValuesRef,
  setValues,
  slug,
  status,
  submissionKeyRef,
  values,
}: {
  arrivedClosedRef: RefObject<boolean>;
  draftKey: string;
  presetOfferId: string | null;
  previewNote: string;
  productCode: string | null;
  rules: SignupFormRules;
  sentValuesRef: RefObject<string | null>;
  setValues: Dispatch<SetStateAction<Values>>;
  slug: string;
  status: Status;
  submissionKeyRef: RefObject<string | null>;
  values: Values;
}) => {
  useEffect(() => {
    if (!previewNote && !arrivedClosedRef.current) {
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
        submissionKeyRef.current = draft.key ?? null;
        sentValuesRef.current = draft.sent ?? null;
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
            key: submissionKeyRef.current,
            sent: sentValuesRef.current,
            values,
          }),
        );
      } catch {
        // Not saving a draft is harmless.
      }
    }, 300);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the refs are the form's own, the same on every render
  }, [draftKey, status, values]);
};
