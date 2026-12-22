/**
 * The words of an admin search as the data stores them: a pasted profile link or a
 * leading "@" becomes the bare handle, so "@anna.dance", "instagram.com/anna.dance"
 * and "t.me/anna_dance" find the person like their handle does. Every word must
 * match somewhere, in any order: "kowalska first touch" narrows instead of failing.
 * The slashes of an invoice number stay: "FV/2026/12/0015" is one word.
 */
export const toAdminSearchTokens = (query: string) =>
  query
    .toLowerCase()
    .split(/\s+/u)
    .map((word) =>
      word
        .replace(
          /^(?:https?:\/\/)?(?:www\.|m\.)?(?:instagram\.com|t\.me)\/([^/?#]*).*$/u,
          "$1",
        )
        .replace(/^@+/u, ""),
    )
    .filter(Boolean);

/** A word for LIKE: "%" and "_" typed by the admin are plain letters. */
export const escapeLikePattern = (value: string) => value.replaceAll(/([%_\\])/g, "\\$1");

/** From how many letters the search in the top bar looks, and how many it reads. */
export const SEARCH_LENGTH = { max: 120, min: 2 } as const;
