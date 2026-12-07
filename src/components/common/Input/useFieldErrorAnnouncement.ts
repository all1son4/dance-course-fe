import { useEffect, useRef } from "react";

import { announce, areFieldErrorsQuiet, prepareAnnouncements } from "@/lib/announce";

/**
 * Says a field's error aloud as it opens or changes, as the row's own alert did
 * before, except while a send shows every error at once (quietFieldErrors): the
 * form then points at the first one. Put the returned ref on the error row.
 */
export const useFieldErrorAnnouncement = (errorMessage: string) => {
  const rowRef = useRef<HTMLParagraphElement>(null);
  const shownMessage = useRef(errorMessage);

  useEffect(prepareAnnouncements, []);

  useEffect(() => {
    // A row out of a screen reader's reach (a folded checkout step) stays
    // silent, as its alert did.
    const isReachable = !rowRef.current?.closest('[inert], [aria-hidden="true"]');
    if (
      errorMessage &&
      errorMessage !== shownMessage.current &&
      isReachable &&
      !areFieldErrorsQuiet()
    ) {
      announce(errorMessage);
    }
    shownMessage.current = errorMessage;
  }, [errorMessage]);

  return rowRef;
};
