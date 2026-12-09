import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

/*
 * The three catalogues must stay in step: the same keys, and each text taking
 * the same ICU arguments. A key forgotten in one language would show the raw
 * key on the site; a renamed argument would leave "{date}" in the text.
 */

const LOCALES = ["ru", "pl", "en"] as const;
const MESSAGES_DIR = path.join(process.cwd(), "src/messages");

type Catalogue = { [key: string]: string | string[] | Catalogue };

const flatten = (node: Catalogue, prefix = ""): Map<string, string> => {
  const entries = new Map<string, string>();
  for (const [key, value] of Object.entries(node)) {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") entries.set(fullKey, value);
    // A pool of variants (the «Мой доступ» greetings): its length may differ by
    // language, so it counts as one text carrying the arguments of all of them.
    else if (Array.isArray(value)) entries.set(fullKey, value.join("\n"));
    else for (const entry of flatten(value, fullKey)) entries.set(...entry);
  }
  return entries;
};

/** Argument names of an ICU message, walking into plural and select branches. */
const icuArguments = (message: string): string[] => {
  const names = new Set<string>();
  let index = 0;

  const readMessage = (): void => {
    while (index < message.length && message[index] !== "}") {
      if (message[index] === "{") readArgument();
      else index += 1;
    }
  };

  const readArgument = (): void => {
    index += 1;
    const header = /^\s*([^\s,{}]+)\s*(?:,\s*(\w+)\s*)?/u.exec(message.slice(index))!;
    names.add(header[1]!);
    index += header[0].length;
    if (
      header[2] === "plural" ||
      header[2] === "select" ||
      header[2] === "selectordinal"
    ) {
      index += 1; // the comma before the branches
      while (index < message.length && message[index] !== "}") {
        if (message[index] === "{") {
          index += 1;
          readMessage();
        }
        index += 1;
      }
    } else {
      while (index < message.length && message[index] !== "}") index += 1;
    }
    index += 1;
  };

  readMessage();
  return [...names].sort();
};

const catalogues = Object.fromEntries(
  LOCALES.map((locale) => [
    locale,
    flatten(
      JSON.parse(
        readFileSync(path.join(MESSAGES_DIR, `${locale}.json`), "utf8"),
      ) as Catalogue,
    ),
  ]),
) as Record<(typeof LOCALES)[number], Map<string, string>>;

test("ru, pl and en hold the same keys", () => {
  const [first, ...rest] = LOCALES;
  const reference = [...catalogues[first].keys()].sort();
  assert.ok(reference.length > 500, "catalogue looks truncated");

  for (const locale of rest) {
    const keys = new Set(catalogues[locale].keys());
    const missing = reference.filter((key) => !keys.has(key));
    const extra = [...keys].filter((key) => !catalogues[first].has(key));
    assert.deepEqual({ locale, missing, extra }, { locale, missing: [], extra: [] });
  }
});

test("every text takes the same ICU arguments in ru, pl and en", () => {
  const mismatches: string[] = [];

  for (const [key, ruText] of catalogues.ru) {
    const expected = icuArguments(ruText).join(",");
    for (const locale of ["pl", "en"] as const) {
      const text = catalogues[locale].get(key);
      if (text === undefined) continue; // reported by the key test
      const actual = icuArguments(text).join(",");
      if (actual !== expected)
        mismatches.push(`${locale} ${key}: {${actual}} vs ru {${expected}}`);
    }
  }

  assert.deepEqual(mismatches, []);
});

test("the argument reader sees through plural branches", () => {
  assert.deepEqual(icuArguments("Start {date}"), ["date"]);
  assert.deepEqual(
    icuArguments("{weeks, plural, one {# week} other {# weeks}} from {date}"),
    ["date", "weeks"],
  );
  assert.deepEqual(
    icuArguments("{count, plural, one {{name} has # lesson} other {# lessons}}"),
    ["count", "name"],
  );
  assert.deepEqual(icuArguments("No arguments"), []);
});
