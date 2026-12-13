import assert from "node:assert/strict";
import test from "node:test";

import {
  canonicalEmail,
  canonicalHandle,
  comparePeople,
  distinctPairKey,
  editDistance,
  findSimilarPairs,
  foldNameWord,
  type MatchPerson,
  sameName,
} from "./client-match";

/* Invented people only. */

const person = (id: string, fields: Partial<MatchPerson>): MatchPerson => ({
  emails: [],
  id,
  instagram: null,
  name: null,
  telegram: null,
  telegramUserId: null,
  ...fields,
});

test("one inbox in any spelling: case, Gmail dots, googlemail, a «+tag»", () => {
  assert.equal(canonicalEmail(" Ania.K+dance@GMAIL.com "), "aniak@gmail.com");
  assert.equal(canonicalEmail("ania.k@googlemail.com"), "aniak@gmail.com");
  assert.equal(canonicalEmail("ania+news@outlook.com"), "ania@outlook.com");
  // Dots matter outside Gmail, and an unknown provider keeps its «+».
  assert.equal(canonicalEmail("ania.k@wp.pl"), "ania.k@wp.pl");
  assert.equal(canonicalEmail("ania+k@studio.example"), "ania+k@studio.example");
});

test("a handle is the same with «@», as a profile link, in any case", () => {
  assert.equal(canonicalHandle("@Ania.K.Dance"), "ania.k.dance");
  assert.equal(
    canonicalHandle("https://www.instagram.com/ania.k.dance/?hl=pl"),
    "ania.k.dance",
  );
  assert.equal(canonicalHandle("t.me/Ania_KW"), "ania_kw");
  assert.equal(canonicalHandle("  "), null);
});

test("edit distance counts one swap as one typo", () => {
  assert.equal(editDistance("gmail", "gmial"), 1);
  assert.equal(editDistance("anna", "ana"), 1);
  assert.equal(editDistance("marta", "maria"), 1);
  assert.equal(editDistance("abc", "xyz9"), 4);
});

test("names fold across alphabets and spellings", () => {
  assert.equal(foldNameWord("Kowalska"), foldNameWord("Ковальская"));
  assert.equal(foldNameWord("Lewandowska"), foldNameWord("Левандовская"));
  assert.equal(foldNameWord("Zofia"), foldNameWord("Зофья"));
  assert.equal(foldNameWord("Jana"), foldNameWord("Яна"));
  assert.equal(foldNameWord("Novotná"), foldNameWord("Новотна"));
  assert.equal(foldNameWord("Wiśniewska"), foldNameWord("Вишневская"));
  assert.equal(foldNameWord("Łucja"), foldNameWord("Lucja"));
  assert.equal(foldNameWord("Szewczyk"), foldNameWord("Шевчик"));
  assert.equal(foldNameWord("Наталья"), foldNameWord("Natalia"));
});

test("the same name in any order, with a short form of the first name", () => {
  assert.equal(sameName("Ania Kowalska", "Анна Ковальская"), true);
  assert.equal(sameName("Kowalska Anna", "Anna Kowalska"), true);
  assert.equal(sameName("Zofia Lewandowska", "Зофья Левандовская"), true);
  assert.equal(sameName("Kasia Wiśniewska", "Katarzyna Wiśniewska"), true);
  // Typed without the Polish marks.
  assert.equal(sameName("Kasia Wiśniewska", "Katarzyna Wisniewska"), true);
  assert.equal(sameName("Małgorzata Żak", "Malgorzata Zak"), true);
  assert.equal(sameName("Olena Shevchenko", "Елена Шевченко"), true);
});

test("a different surname, a first name alone or an initial is not the same name", () => {
  assert.equal(sameName("Anna Kowalska", "Anna Nowak"), false);
  assert.equal(sameName("Anna", "Anna"), false);
  assert.equal(sameName("Marta N.", "Marta Nowak"), false);
  assert.equal(sameName("Anna Kowalska", "Maria Kowalska"), false);
  // Two short forms at once is a guess too far.
  assert.equal(sameName("Ania Kasia", "Anna Katarzyna"), false);
  assert.equal(sameName(null, "Anna Kowalska"), false);
});

test("the same Instagram or Telegram is «почти наверняка», and says so", () => {
  assert.deepEqual(
    comparePeople(
      person("a", { instagram: "ania.k.dance", name: "Ania Kowalska" }),
      person("b", { instagram: "@Ania.K.Dance", name: "Анна Ковальская" }),
    ),
    {
      a: "a",
      b: "b",
      level: "sure",
      reasons: [
        "Тот же Instagram @ania.k.dance",
        "Имя совпадает: Ania Kowalska и Анна Ковальская",
      ],
    },
  );
  assert.deepEqual(
    comparePeople(
      person("a", { telegramUserId: "700000001" }),
      person("b", { telegramUserId: "700000001" }),
    )?.reasons,
    ["Тот же аккаунт Telegram"],
  );
  assert.equal(
    comparePeople(
      person("a", { telegram: "@Lena_H" }),
      person("b", { telegram: "lena_h" }),
    )?.level,
    "sure",
  );
});

test("one inbox written two ways is «почти наверняка» even without a name", () => {
  assert.deepEqual(
    comparePeople(
      person("a", { emails: ["anna.kowalska@gmail.com"] }),
      person("b", { emails: ["annakowalska+dance@gmail.com"] }),
    )?.reasons,
    ["Один ящик: anna.kowalska@gmail.com и annakowalska+dance@gmail.com"],
  );
});

test("an email one typo apart counts only together with the same name", () => {
  const typo = comparePeople(
    person("a", { emails: ["marta.nowak@gmail.com"], name: "Marta Nowak" }),
    person("b", { emails: ["marta.nowak@gmial.com"], name: "Marta Nowak" }),
  );
  assert.equal(typo?.level, "sure");
  assert.equal(
    typo?.reasons[0],
    "Почта отличается одной буквой: marta.nowak@gmail.com и marta.nowak@gmial.com",
  );
  // Two different people with neighbouring addresses are left alone.
  assert.equal(
    comparePeople(
      person("a", { emails: ["anna1@wp.pl"], name: "Anna Nowak" }),
      person("b", { emails: ["anna2@wp.pl"], name: "Ewa Zielińska" }),
    ),
    null,
  );
});

test("only the name is «возможно»; nothing in common is no pair", () => {
  assert.deepEqual(
    comparePeople(
      person("a", { emails: ["zofia.lew@example.com"], name: "Zofia Lewandowska" }),
      person("b", { emails: ["z.lewandowska@example.com"], name: "Зофья Левандовская" }),
    ),
    {
      a: "a",
      b: "b",
      level: "maybe",
      reasons: ["Имя совпадает: Zofia Lewandowska и Зофья Левандовская"],
    },
  );
  assert.equal(
    comparePeople(
      person("a", { emails: ["a@example.com"], name: "Anna Kowalska" }),
      person("b", { emails: ["b@example.com"], name: "Marta Nowak" }),
    ),
    null,
  );
});

test("pairs come «почти наверняка» first and never a pair marked «разные люди»", () => {
  const people = [
    person("p1", { name: "Zofia Lewandowska" }),
    person("p2", { name: "Зофья Левандовская" }),
    person("p3", { instagram: "same.one" }),
    person("p4", { instagram: "same.one" }),
  ];
  assert.deepEqual(
    findSimilarPairs(people).map((pair) => [pair.a, pair.b, pair.level]),
    [
      ["p3", "p4", "sure"],
      ["p1", "p2", "maybe"],
    ],
  );
  assert.deepEqual(
    findSimilarPairs(people, new Set([distinctPairKey("p4", "p3")])).map(
      (pair) => pair.a,
    ),
    ["p1"],
  );
});
