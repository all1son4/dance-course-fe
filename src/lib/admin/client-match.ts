/*
 * Which records may be one person (owner, 2026-12-12: «только если аккуратное, с
 * очень качественным алгоритмом распознания одинаковости людей»). Two labelled
 * levels, and every pair says what matched; nothing is ever joined here.
 *
 * «Почти наверняка»: the same Instagram, the same Telegram account or handle, one
 * inbox written two ways (Gmail dots, a «+tag»), or an email one typo apart with
 * the same name. «Возможно»: only the name matches — in any order, Latin or
 * Cyrillic, with Polish letters or without, by a common short form of the first
 * name. A first name alone never counts.
 */

export type MatchPerson = {
  emails: string[];
  id: string;
  instagram: string | null;
  name: string | null;
  telegram: string | null;
  telegramUserId: string | null;
};

export type MatchLevel = "sure" | "maybe";
export type MatchPair = { a: string; b: string; level: MatchLevel; reasons: string[] };

/* ---------- Emails ---------- */

const PLUS_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "icloud.com",
  "me.com",
  "proton.me",
  "protonmail.com",
  "fastmail.com",
]);

/**
 * One inbox, one form: lower case; «+tag» dropped where the provider ignores it;
 * Gmail's dots dropped and googlemail.com read as gmail.com.
 */
export const canonicalEmail = (value: string) => {
  const email = value.trim().toLowerCase();
  const at = email.lastIndexOf("@");
  if (at <= 0) return email;
  let local = email.slice(0, at);
  let domain = email.slice(at + 1);
  if (domain === "googlemail.com") domain = "gmail.com";
  if (PLUS_DOMAINS.has(domain)) local = local.replace(/\+.*$/u, "");
  if (domain === "gmail.com") local = local.replaceAll(".", "");
  return `${local}@${domain}`;
};

/** Optimal string alignment distance (adjacent swaps count as one), capped. */
export const editDistance = (a: string, b: string, cap = 3) => {
  if (Math.abs(a.length - b.length) > cap) return cap + 1;
  const rows: number[][] = [];
  for (let i = 0; i <= a.length; i += 1) rows.push([i]);
  for (let j = 1; j <= b.length; j += 1) rows[0]![j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let best = Math.min(
        rows[i - 1]![j]! + 1,
        rows[i]![j - 1]! + 1,
        rows[i - 1]![j - 1]! + cost,
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        best = Math.min(best, rows[i - 2]![j - 2]! + 1);
      }
      rows[i]![j] = best;
    }
  }
  return rows[a.length]![b.length]!;
};

/** Two addresses one typo apart (a letter added, dropped, changed or swapped). */
const emailsOneTypoApart = (a: string, b: string) =>
  a !== b && editDistance(a, b, 1) <= 1;

/* ---------- Handles ---------- */

/** «@Name», a profile link or a bare name: the handle, lower case. */
export const canonicalHandle = (value: string | null) => {
  if (!value) return null;
  const handle = value
    .trim()
    .replace(/^(?:https?:\/\/)?(?:www\.)?(?:instagram\.com|t\.me|telegram\.me)\//iu, "")
    .replace(/[/?#].*$/u, "")
    .replace(/^@+/u, "")
    .toLowerCase();
  return handle || null;
};

/* ---------- Names ---------- */

const CYRILLIC: Record<string, string> = {
  а: "a",
  б: "b",
  в: "v",
  г: "g",
  ґ: "g",
  д: "d",
  е: "e",
  ё: "e",
  є: "e",
  ж: "zh",
  з: "z",
  и: "i",
  і: "i",
  ї: "i",
  й: "i",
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
  ў: "u",
  ф: "f",
  х: "h",
  ц: "c",
  ч: "ch",
  ш: "sh",
  щ: "sh",
  ъ: "",
  ы: "i",
  ь: "",
  э: "e",
  ю: "iu",
  я: "ia",
};

/**
 * A spelling-free form of one name word: Cyrillic written out, accents gone, then
 * the spellings Polish, German and English use for one sound brought together
 * (sz/sh, cz/ch, rz/zh, w/v, j/y/i, kh/h, ts/c), double letters single.
 */
export const foldNameWord = (value: string, plain = false) => {
  // Polish soft letters sound as Cyrillic writes them: ś ш, ć ч, ź/ż ж. The plain
  // reading drops the marks instead, as when a Polish name is typed without them.
  let word = (plain ? value.normalize("NFKD").replace(/\p{M}/gu, "") : value)
    .toLowerCase()
    .replaceAll("ł", "l")
    .replaceAll("ś", "sh")
    .replaceAll("ć", "ch")
    .replace(/[źż]/gu, "zh");
  word = [...word].map((letter) => CYRILLIC[letter] ?? letter).join("");
  word = word.normalize("NFKD").replace(/\p{M}/gu, "");
  word = word
    .replace(/[^a-z]/gu, "")
    .replaceAll("sch", "sh")
    .replaceAll("sz", "sh")
    .replaceAll("cz", "ch")
    .replaceAll("rz", "zh")
    .replaceAll("kh", "h")
    .replaceAll("ts", "c")
    .replaceAll("tz", "c")
    .replaceAll("ph", "f")
    .replaceAll("x", "ks")
    .replaceAll("w", "v")
    .replace(/[jy]/gu, "i")
    // A soft consonant before «e» (Polish «nie», «pie»): the «i» is not a sound.
    .replace(/([bcdfghklmnprstvz])ie/gu, "$1e")
    .replace(/(.)\1+/gu, "$1");
  // A Russian surname's long ending and its Polish one: -skaia/-ska, -ckaia/-cka.
  return word.replace(/(sk|ck|c)aia$/u, "$1a").replace(/(sk|ck)ii$/u, "$1i");
};

/** Common short and full forms of first names, folded, each group read as one name. */
const FIRST_NAME_GROUPS = [
  ["anna", "ania", "ana", "anka", "anechka", "aniuta", "hanna", "hania"],
  ["maria", "maria", "marisia", "masha", "marisa", "mariana"],
  ["ekaterina", "katarina", "katarzina", "kasia", "katia", "katerina", "kate", "katie"],
  ["aleksandra", "alexandra", "sasha", "sania", "ola", "olesia"],
  ["olga", "olia", "olenka"],
  ["elena", "helena", "ielena", "lena", "alena", "olena"],
  ["natalia", "natalia", "natasha", "nata", "tala"],
  ["zofia", "sofia", "sofiia", "zosia", "sonia", "sofi"],
  ["malgozhata", "gosia", "malgosia"],
  ["agnieshka", "agnesha", "aga"],
  ["ioana", "asia", "joana"],
  ["magdalena", "magda"],
  ["iulia", "iulka", "iulia", "julia"],
  ["viktoria", "vika", "vikusia"],
  ["daria", "dasha", "darka"],
  ["anastasia", "nastia", "nastasia", "asia"],
  ["tatiana", "tania"],
  ["svetlana", "sveta"],
  ["irina", "ira"],
  ["iana", "jana", "ianka"],
  ["veronika", "nika"],
  ["kristina", "krista"],
  ["dorota", "dorotka"],
].map((group) => new Set(group.map((name) => foldNameWord(name))));

const sameFirstName = (a: string, b: string) =>
  a === b || FIRST_NAME_GROUPS.some((group) => group.has(a) && group.has(b));

const nameWords = (name: string | null, plain: boolean) =>
  (name ?? "")
    .split(/[\s,.-]+/u)
    .map((word) => foldNameWord(word, plain))
    .filter((word) => word.length > 1);

/**
 * The same person's name: the same words in any order, one of them allowed to be
 * a short form of the other's first name. At least two words on each side.
 */
export const sameName = (a: string | null, b: string | null) =>
  sameWords(nameWords(a, false), nameWords(b, false)) ||
  sameWords(nameWords(a, true), nameWords(b, true));

const sameWords = (left: string[], right: string[]) => {
  if (left.length < 2 || right.length < 2 || left.length !== right.length) return false;
  const rest = [...right];
  let shortForms = 0;
  for (const word of left) {
    const exact = rest.indexOf(word);
    if (exact >= 0) {
      rest.splice(exact, 1);
      continue;
    }
    const short = rest.findIndex((other) => sameFirstName(word, other));
    if (short < 0) return false;
    rest.splice(short, 1);
    shortForms += 1;
  }
  return shortForms <= 1;
};

/* ---------- Pairs ---------- */

const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/** Why two people may be one, strongest reasons first; null when nothing matches. */
export const comparePeople = (a: MatchPerson, b: MatchPerson): MatchPair | null => {
  const sure: string[] = [];
  const instagramA = canonicalHandle(a.instagram);
  if (instagramA && instagramA === canonicalHandle(b.instagram)) {
    sure.push(`Тот же Instagram @${instagramA}`);
  }
  if (a.telegramUserId && a.telegramUserId === b.telegramUserId) {
    sure.push("Тот же аккаунт Telegram");
  } else {
    const telegramA = canonicalHandle(a.telegram);
    if (telegramA && telegramA === canonicalHandle(b.telegram)) {
      sure.push(`Тот же Telegram @${telegramA}`);
    }
  }
  const names = sameName(a.name, b.name);
  for (const left of a.emails) {
    for (const right of b.emails) {
      const one = left.trim().toLowerCase();
      const two = right.trim().toLowerCase();
      if (one === two) continue;
      if (canonicalEmail(one) === canonicalEmail(two)) {
        sure.push(`Один ящик: ${one} и ${two}`);
      } else if (
        names &&
        (emailsOneTypoApart(one, two) ||
          emailsOneTypoApart(canonicalEmail(one), canonicalEmail(two)))
      ) {
        sure.push(`Почта отличается одной буквой: ${one} и ${two}`);
      }
    }
  }
  const nameReason = names
    ? `Имя совпадает: ${a.name?.trim()} и ${b.name?.trim()}`
    : null;
  if (sure.length) {
    return {
      a: a.id,
      b: b.id,
      level: "sure",
      reasons: nameReason ? [...sure, nameReason] : sure,
    };
  }
  return nameReason ? { a: a.id, b: b.id, level: "maybe", reasons: [nameReason] } : null;
};

/**
 * Every pair worth a look, «почти наверняка» first. `distinct` holds the pairs
 * Anna marked «это разные люди» (keys `a|b`, ordered) and never come back.
 */
export const findSimilarPairs = (
  people: MatchPerson[],
  distinct: Set<string> = new Set(),
): MatchPair[] => {
  const pairs: MatchPair[] = [];
  for (let i = 0; i < people.length; i += 1) {
    for (let j = i + 1; j < people.length; j += 1) {
      const a = people[i]!;
      const b = people[j]!;
      if (distinct.has(pairKey(a.id, b.id))) continue;
      const pair = comparePeople(a, b);
      if (pair) pairs.push(pair);
    }
  }
  return pairs.sort((x, y) => (x.level === y.level ? 0 : x.level === "sure" ? -1 : 1));
};

export const distinctPairKey = pairKey;
