import { unstable_cache } from "next/cache";
import { cache } from "react";

import { readPublishedSignupFormRounds, withSignupStates } from "@/db/signup-forms";
import { logSafeError } from "@/lib/safe-error-log";

import { type PublicSignupLinks, toPublicSignupLinks } from "./card-action";

/*
 * The site's cards ask which sign-up forms are open. One read is shared by every
 * visitor, like the catalogue's sales state: the admin expires the tag on every
 * change to a form, and 30 seconds is the safety net for a site payment filling
 * the last seat. The cache keeps the rounds, not their state: a passed closing
 * date is judged by the clock each time a card is drawn, so a stale entry served
 * after a quiet night never shows «Записаться» on a form that closed by date.
 * Errors escape the cached read so a database hiccup is never stored as «no
 * forms»; the caller turns them into «unavailable».
 */

export const SIGNUP_FORMS_CACHE_TAG = "signup-forms";

const readPublishedSignupFormRoundsCached = unstable_cache(
  () => readPublishedSignupFormRounds(),
  ["public-signup-forms-v2"],
  { revalidate: 30, tags: [SIGNUP_FORMS_CACHE_TAG] },
);

export const getPublicSignupLinks = cache(async (): Promise<PublicSignupLinks> => {
  try {
    return toPublicSignupLinks(
      withSignupStates(await readPublishedSignupFormRoundsCached(), new Date()),
    );
  } catch (error) {
    logSafeError("Failed to read the open sign-up forms", error);
    return { available: false, byPlace: {}, byProduct: {} };
  }
});
