import assert from "node:assert/strict";
import test from "node:test";

import {
  type ClientFacts,
  filterOptionsOf,
  firstSeenOf,
  highlightOf,
  isBuyer,
  keptUntilOf,
  lastActivityOf,
  purchaseCountOf,
} from "./client-base";

const CHOREO_OFFER = "off_5DxR2mL8qJ4v";

const purchase = (
  at: string,
  overrides: Partial<ClientFacts["purchases"][number]> = {},
) => ({
  at: new Date(at),
  cohortId: null,
  cohortTitle: null,
  invitation: false,
  offerExternalId: CHOREO_OFFER,
  succeeded: true,
  title: "Choreo bundle",
  ...overrides,
});

const facts = (overrides: Partial<ClientFacts> = {}): ClientFacts => ({
  addedByHand: false,
  createdAt: new Date("2026-05-01T10:00:00Z"),
  forms: [],
  purchases: [],
  ...overrides,
});

test("the last own action is the newest purchase, attempt, form or hand entry", () => {
  assert.deepEqual(
    lastActivityOf(
      facts({
        forms: [
          {
            at: new Date("2026-09-01T10:00:00Z"),
            formId: "f",
            formTitle: "Импро",
            round: "Сентябрь",
          },
        ],
        purchases: [purchase("2026-08-01T10:00:00Z")],
      }),
    ),
    { at: new Date("2026-09-01T10:00:00Z"), what: "анкета Импро" },
  );
  assert.equal(
    lastActivityOf(
      facts({ purchases: [purchase("2026-08-01T10:00:00Z", { succeeded: false })] }),
    ).what,
    "попытка оплаты: Choreo bundle",
  );
  // The admin's own entry counts from the day the person was added, nothing later.
  assert.deepEqual(lastActivityOf(facts({ addedByHand: true })), {
    at: new Date("2026-05-01T10:00:00Z"),
    what: "добавлено вручную",
  });
});

test("a buyer has a succeeded purchase; a failed attempt alone does not make one", () => {
  assert.equal(isBuyer(facts({ purchases: [purchase("2026-08-01T10:00:00Z")] })), true);
  assert.equal(
    isBuyer(
      facts({ purchases: [purchase("2026-08-01T10:00:00Z", { succeeded: false })] }),
    ),
    false,
  );
  assert.equal(
    isBuyer(
      facts({ purchases: [purchase("2026-08-01T10:00:00Z", { invitation: true })] }),
    ),
    true,
  );
});

test("a client without purchases is kept 24 months, or longer when Anna kept them", () => {
  const activity = { at: new Date("2026-03-12T10:00:00Z"), what: "анкета Импро" };
  assert.equal(keptUntilOf(activity, null).toISOString(), "2028-03-12T10:00:00.000Z");
  assert.equal(
    keptUntilOf(activity, new Date("2029-03-01T00:00:00Z")).toISOString(),
    "2029-03-01T00:00:00.000Z",
  );
  assert.equal(
    keptUntilOf(activity, new Date("2027-01-01T00:00:00Z")).toISOString(),
    "2028-03-12T10:00:00.000Z",
  );
});

test("the list shows the last purchase, else an invitation, a form or the arrival", () => {
  assert.deepEqual(
    highlightOf(
      facts({
        purchases: [
          purchase("2026-05-27T10:00:00Z"),
          purchase("2026-11-24T10:00:00Z", { title: "Online Group · Plus" }),
          purchase("2026-12-01T10:00:00Z", { succeeded: false }),
        ],
      }),
    ),
    { atIso: "2026-11-24T10:00:00.000Z", kind: "purchase", title: "Online Group · Plus" },
  );
  assert.equal(
    purchaseCountOf(
      facts({
        purchases: [
          purchase("2026-05-27T10:00:00Z"),
          purchase("2026-06-01T10:00:00Z", { succeeded: false }),
        ],
      }),
    ),
    1,
  );
  assert.equal(
    highlightOf(
      facts({ purchases: [purchase("2026-08-05T10:00:00Z", { invitation: true })] }),
    ).kind,
    "invitation",
  );
  assert.deepEqual(
    highlightOf(
      facts({
        forms: [
          {
            at: new Date("2027-01-12T10:00:00Z"),
            formId: null,
            formTitle: "Impro Room",
            round: "Январь",
          },
        ],
      }),
    ),
    {
      atIso: "2027-01-12T10:00:00.000Z",
      form: "Impro Room",
      kind: "form",
      round: "Январь",
    },
  );
  assert.deepEqual(highlightOf(facts({ addedByHand: true })), {
    atIso: "2026-05-01T10:00:00.000Z",
    kind: "added",
  });
});

test("filters know each cycle, each other product and each form; a failed attempt adds none", () => {
  assert.deepEqual(
    filterOptionsOf(
      facts({
        forms: [
          {
            at: new Date("2027-01-12T10:00:00Z"),
            formId: "form-1",
            formTitle: "Impro Room",
            round: "Январь",
          },
        ],
        purchases: [
          purchase("2026-11-24T10:00:00Z", {
            cohortId: "c3",
            cohortTitle: "Online Group 3.0",
          }),
          purchase("2026-05-27T10:00:00Z"),
          purchase("2026-12-01T10:00:00Z", {
            cohortId: "c4",
            cohortTitle: "Online Group 4.0",
            succeeded: false,
          }),
        ],
      }),
    ),
    [
      { key: "cohort:c3", label: "Online Group 3.0" },
      {
        key: "product:prd_2QfH8nW5cK3y",
        label: filterOptionsOf(
          facts({ purchases: [purchase("2026-05-27T10:00:00Z")] }),
        )[0]!.label,
      },
      { key: "form:form-1", label: "Анкета Impro Room" },
    ],
  );
});

test("a person came into the base with their first record, or the day Anna added them", () => {
  assert.equal(
    firstSeenOf(
      facts({
        createdAt: new Date("2026-11-01T10:00:00Z"),
        purchases: [purchase("2026-05-27T10:00:00Z"), purchase("2026-08-01T10:00:00Z")],
      }),
    ).toISOString(),
    "2026-05-27T10:00:00.000Z",
  );
  assert.equal(
    firstSeenOf(
      facts({
        addedByHand: true,
        createdAt: new Date("2027-02-03T10:00:00Z"),
        purchases: [purchase("2026-05-27T10:00:00Z")],
      }),
    ).toISOString(),
    "2027-02-03T10:00:00.000Z",
  );
});

test("a paid invitation is one purchase: its payment adds no count and no cohort-less product", () => {
  const facts: ClientFacts = {
    addedByHand: false,
    createdAt: new Date("2026-11-01"),
    forms: [],
    purchases: [
      purchase("2026-11-02", {
        cohortId: "cohort-3",
        cohortTitle: "Online Group 3.0",
        invitation: true,
        offerExternalId: "off_R6vN2cH9sW4y",
        title: "Онлайн-группа · Standard",
      }),
      purchase("2026-12-12", {
        offerExternalId: "off_R6vN2cH9sW4y",
        paysInvitation: true,
        title: "Онлайн-группа · Standard",
      }),
    ],
  };

  assert.equal(purchaseCountOf(facts), 1);
  assert.equal(isBuyer(facts), true);
  assert.deepEqual(filterOptionsOf(facts), [
    { key: "cohort:cohort-3", label: "Online Group 3.0" },
  ]);
  assert.equal(
    lastActivityOf(facts).what,
    "оплата приглашения: Онлайн-группа · Standard",
  );
});
