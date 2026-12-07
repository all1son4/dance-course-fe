/*
 * A form's address on the site: lowercase Latin letters, digits and single
 * hyphens. Shared by the admin (as a suggestion while Anna types the title) and
 * the server (as the rule), with nothing else imported so the browser bundle
 * stays small.
 */

export const SIGNUP_SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/u;
export const SIGNUP_SLUG_MAX = 60;

/*
 * The suggestion reads like an address a person would write (owner, 2026-12-07:
 * «не жёсткая транслитерация»): words the site uses become English, small words
 * drop out, «4.0» is «4», and only what is left is spelled in Latin letters.
 */

/** Stems in Russian and Polish (Polish without its diacritics) → the English word. */
const KNOWN_WORDS: Array<[RegExp, string]> = [
  // Months in any case form: «январь», «января», «в январе»; «styczeń», «stycznia».
  // Polish forms are listed whole, so a name like «Marcin» stays a name.
  [/^(январ|styczen$|styczni)/u, "january"],
  [/^(феврал|luty$|lutego$|lutym$)/u, "february"],
  [/^(март|marzec$|marca$|marcu$)/u, "march"],
  [/^(апрел|kwiecien$|kwietni)/u, "april"],
  [/^(ма[йяе]$|maj$|maja$|maju$)/u, "may"],
  [/^(июн|czerwiec$|czerwc)/u, "june"],
  [/^(июл|lipiec$|lipc)/u, "july"],
  [/^(август|sierpien$|sierpni)/u, "august"],
  [/^(сентябр|wrzesien$|wrzesni)/u, "september"],
  [/^(октябр|pazdziernik)/u, "october"],
  [/^(ноябр|listopad)/u, "november"],
  [/^(декабр|grudzien$|grudni)/u, "december"],
  // The site's own words. «Продолжающие» is «Advanced» in English (fixed branding).
  [/^(начинающ|poczatkuj)/u, "beginners"],
  [/^(продолжающ|zaawansowan)/u, "advanced"],
  [/^(воркшоп|warsztat)/u, "workshop"],
  [/^мастеркласс/u, "masterclass"],
  [/^(интенсив|intensyw)/u, "intensive"],
  [/^(групп|grup[aeiy]?$|grupie$)/u, "group"],
  [/^онлайн/u, "online"],
  [/^офф?лайн/u, "offline"],
  [/^импро/u, "impro"],
  [/^хореограф/u, "choreography"],
  [/^техник/u, "technique"],
  [/^(занят|zajec)/u, "class"],
  [/^(урок|lekcj)/u, "lesson"],
  [/^(курс|kurs)/u, "course"],
  [/^(пробн|probn)/u, "trial"],
  [/^(открыт|otwart)/u, "open"],
  [/^поток/u, "stream"],
  [/^марафон/u, "marathon"],
  [/^челлендж/u, "challenge"],
  [/^(индивидуальн|частн|indywidualn|prywatn)/u, "private"],
  // Her name in any case: «с Анной» must not come out as «annoy».
  [/^анн(а|ы|е|у|ой|ою)$/u, "anna"],
];

/** Small words that say nothing in an address. */
const DROPPED_WORDS = new Set([
  // Russian
  "а",
  "в",
  "во",
  "для",
  "до",
  "за",
  "запись",
  "и",
  "или",
  "из",
  "к",
  "на",
  "набор",
  "о",
  "об",
  "от",
  "по",
  "при",
  "с",
  "со",
  "у",
  // Polish
  "dla",
  "lub",
  "na",
  "o",
  "od",
  "oraz",
  "w",
  "we",
  "z",
  "ze",
  "zapisy",
  // English
  "a",
  "an",
  "and",
  "at",
  "by",
  "for",
  "in",
  "of",
  "on",
  "the",
  "to",
  "with",
]);

const CYRILLIC_TO_LATIN: Record<string, string> = {
  а: "a",
  б: "b",
  в: "v",
  г: "g",
  д: "d",
  е: "e",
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
  х: "kh",
  ц: "ts",
  ч: "ch",
  ш: "sh",
  щ: "shch",
  ъ: "",
  ы: "y",
  ь: "",
  э: "e",
  ю: "yu",
  я: "ya",
};

/** «Летний» reads as «letny», not «letniy»; the rest letter by letter. */
const transliterate = (word: string) =>
  word
    .replace(/[иы]й$/u, "y")
    .replace(/[а-я]/gu, (letter) => CYRILLIC_TO_LATIN[letter] ?? "");

/**
 * Latin letters without their accents («ł» has no decomposition of its own).
 * Only marks after a Latin letter go: «й» decomposes too and must stay «й».
 */
const plainLatin = (word: string) =>
  word
    .replace(/ł/gu, "l")
    .normalize("NFKD")
    .replace(/([a-z])[\u0300-\u036f]+/gu, "$1")
    .normalize("NFC");

const toAddressWord = (word: string) => {
  const plain = plainLatin(word);
  const known = KNOWN_WORDS.find(([stem]) => stem.test(plain));
  if (known) return known[1];
  return transliterate(plain).replace(/[^a-z0-9]/gu, "");
};

/**
 * «Online Group 4.0» → «online-group-4», «Воркшоп в январе» → «workshop-january»,
 * «Начинающие — январь» → «beginners-january»: a suggestion Anna can change.
 */
export const slugFromTitle = (title: string) => {
  const words = title
    .toLowerCase()
    .replace(/ё/gu, "е")
    .replace(/мастер-класс/gu, "мастеркласс")
    // A cohort number: «4.0» is «4», «4.5» is «4-5».
    .replace(/(\d+)\.0(?!\d)/gu, "$1")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word && !DROPPED_WORDS.has(word))
    .map(toAddressWord)
    .filter((word, index, all) => word && word !== all[index - 1]);

  // Whole words only, within the address's length.
  let slug = "";
  for (const word of words) {
    const next = slug ? `${slug}-${word}` : word;
    if (next.length > SIGNUP_SLUG_MAX) break;
    slug = next;
  }
  return slug || words[0]?.slice(0, SIGNUP_SLUG_MAX) || "";
};
