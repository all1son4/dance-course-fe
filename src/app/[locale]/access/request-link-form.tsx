"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";

import Button from "@/components/common/Button";
import EmailSuggestion from "@/components/common/EmailSuggestion";
import Input from "@/components/common/Input";
import { getEmailSuggestion } from "@/lib/email-suggestion";
import { EMAIL_PATTERN } from "@/lib/email-suggestion";
import { trackAnalyticsEvent } from "@/lib/mixpanel-analytics";

import {
  RequestForm,
  RequestMessage,
  RequestRow,
  RequestSent,
} from "./access-aside.styles";
import { QuietButton } from "./access-cards.styles";

type RequestLinkFormProps = {
  locale: string;
  texts: {
    emailLabel: string;
    emailSuggestion: string;
    error: string;
    invalid: string;
    otherEmail: string;
    rateLimited: string;
    sent: string;
    submit: string;
  };
};

/**
 * «Прислать ссылку» (HUB-D30): one field, one answer for every address, so the page
 * never tells whether someone bought anything.
 */
export default function RequestLinkForm({ locale, texts }: RequestLinkFormProps) {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error" | "limited">(
    "idle",
  );
  // «Указать другой email» brings the field back with the cursor in it.
  const refocusField = useRef(false);
  const [invalid, setInvalid] = useState(false);
  const [isTyping, setIsTyping] = useState(false);
  const suggestion = getEmailSuggestion(email, { isTyping });

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = email.trim();

    if (!EMAIL_PATTERN.test(value)) {
      setInvalid(true);
      void trackAnalyticsEvent("my_access_link_request_result", {
        result: "invalid_email",
      });
      return;
    }

    setInvalid(false);
    setState("sending");
    void trackAnalyticsEvent("my_access_link_requested", {});

    try {
      const response = await fetch("/api/access/link", {
        body: JSON.stringify({ email: value, locale }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      setState(response.ok ? "sent" : response.status === 429 ? "limited" : "error");
      void trackAnalyticsEvent("my_access_link_request_result", {
        result: response.ok
          ? "accepted"
          : response.status === 429
            ? "rate_limited"
            : "error",
      });
    } catch {
      setState("error");
      void trackAnalyticsEvent("my_access_link_request_result", { result: "error" });
    }
  };

  useEffect(() => {
    if (state !== "idle" || !refocusField.current) return;
    refocusField.current = false;
    document.getElementById("email")?.focus();
  }, [state]);

  if (state === "sent") {
    return (
      <RequestSent>
        <RequestMessage $tone="info" role="status">
          {texts.sent}
        </RequestMessage>
        <QuietButton
          type="button"
          onClick={() => {
            refocusField.current = true;
            setState("idle");
          }}
        >
          {texts.otherEmail}
        </QuietButton>
      </RequestSent>
    );
  }

  return (
    <RequestForm onSubmit={handleSubmit} noValidate>
      <RequestRow>
        <Input
          name="email"
          type="email"
          label={texts.emailLabel}
          value={email}
          autoComplete="email"
          inputMode="email"
          enterKeyHint="send"
          errorMessage={invalid ? texts.invalid : ""}
          hint={
            suggestion ? (
              <EmailSuggestion
                label={texts.emailSuggestion}
                onApply={(suggestedEmail) => {
                  setEmail(suggestedEmail);
                  setInvalid(false);
                }}
                suggestion={suggestion}
              />
            ) : undefined
          }
          onFocus={() => setIsTyping(true)}
          onBlur={() => setIsTyping(false)}
          onChange={(event) => {
            setEmail(event.target.value);
            if (invalid) setInvalid(false);
          }}
        />
        <Button
          buttonText={texts.submit}
          type="submit"
          isLoading={state === "sending"}
          width="260px"
        />
      </RequestRow>
      {(state === "error" || state === "limited") && (
        <RequestMessage $tone="error" role="alert">
          {state === "limited" ? texts.rateLimited : texts.error}
        </RequestMessage>
      )}
    </RequestForm>
  );
}
