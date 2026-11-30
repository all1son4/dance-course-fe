/*
 * A form's address on the site: lowercase Latin letters, digits and single
 * hyphens. Shared by the admin (as a suggestion while Anna types the title) and
 * the server (as the rule), with nothing else imported so the browser bundle
 * stays small.
 */

export const SIGNUP_SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/u;
export const SIGNUP_SLUG_MAX = 60;

const CYRILLIC_TO_LATIN: Record<string, string> = {
  а: "a",
  б: "b",
  в: "v",
  г: "g",
  д: "d",
  е: "e",
  ё: "e",
  ж: "zh",
  з: "z",
  и: "i",
  й: "y",
  к: "k",
  л: "l",
  м: "m",
  н: "n",
  о: "o",
  п: "p",
  р: "r",
  с: "s",
  т: "t",
  у: "u",
  ф: "f",
  х: "h",
  ц: "ts",
  ч: "ch",
  ш: "sh",
  щ: "sch",
  ъ: "",
  ы: "y",
  ь: "",
  э: "e",
  ю: "yu",
  я: "ya",
};

/** «Online Group 4.0» → «online-group-4-0», «Начинающие» → «nachinayuschie»: a suggestion Anna can change. */
export const slugFromTitle = (title: string) =>
  title
    .toLowerCase()
    .replace(/[а-яё]/gu, (letter) => CYRILLIC_TO_LATIN[letter] ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/gu, "")
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-+|-+$/gu, "")
    .slice(0, SIGNUP_SLUG_MAX)
    .replace(/-+$/u, "");
