"use client";

import { useState } from "react";

import { useFieldErrorAnnouncement } from "@/components/common/Input/useFieldErrorAnnouncement";

import { ErrorReveal, ErrorText } from "./signup-form.styles";

/**
 * Read with its field (aria-describedby) and said aloud from here as it opens,
 * not by a live row: a send's errors open quietly (see announce.ts).
 */
export const ErrorLine = ({ id, message }: { id: string; message: string }) => {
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
