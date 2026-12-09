"use client";

import type { Dispatch, RefObject, SetStateAction } from "react";

import Button from "@/components/common/Button";
import Checkbox from "@/components/common/Checkbox";
import { SUPPORT_TELEGRAM_URL } from "@/constants/links";

import { AgreementLink } from "../../payment/page.styles";
import { ErrorLine } from "./signup-error-line";
import type { SignupFormCopy, Status } from "./signup-form.helpers";
import { NoScriptNote, SubmitContact, SubmitRow, TrapField } from "./signup-form.styles";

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

/** The end of the form: the consent, the trap for bots and the send button. */
export const SignupSubmit = ({
  consent,
  consentText,
  copy,
  fieldMessage,
  hydrated,
  setConsent,
  status,
  submitContact,
  submitError,
  trapRef,
}: {
  consent: boolean;
  consentText: string;
  copy: SignupFormCopy;
  fieldMessage: (field: string) => string;
  hydrated: boolean;
  setConsent: Dispatch<SetStateAction<boolean>>;
  status: Status;
  submitContact: boolean;
  submitError: string;
  trapRef: RefObject<HTMLInputElement | null>;
}) => (
  <>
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
  </>
);
