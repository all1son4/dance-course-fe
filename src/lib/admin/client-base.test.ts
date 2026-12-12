import assert from "node:assert/strict";
import test from "node:test";

import {
  type ClientFacts,
  filterOptionsOf,
  isBuyer,
  keptUntilOf,
  lastActivityOf,
  summaryOf,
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
  // Anna's own entry counts from the day she added the person, nothing later.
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

test("the line says purchases first, then an invitation, a form or the hand entry", () => {
  assert.equal(
    summaryOf(
      facts({
        purchases: [
          purchase("2026-05-27T10:00:00Z"),
          purchase("2026-11-24T10:00:00Z", { title: "Online Group · Plus" }),
          purchase("2026-12-01T10:00:00Z", { succeeded: false }),
        ],
      }),
    ),
    "2 покупки, последняя 24 ноября 2026 г.: Online Group · Plus",
  );
  assert.equal(
    summaryOf(
      facts({ purchases: [purchase("2026-08-05T10:00:00Z", { invitation: true })] }),
    ),
    "Приглашение 5 августа 2026 г.: Choreo bundle",
  );
  assert.equal(
    summaryOf(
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
    "Анкета Impro Room, набор «Январь»",
  );
  assert.equal(
    summaryOf(facts({ addedByHand: true })),
    "Добавлено вручную 1 мая 2026 г.",
  );
  assert.equal(
    summaryOf(
      facts({
        purchases: Array.from({ length: 11 }, () => purchase("2026-05-27T10:00:00Z")),
      }),
    ),
    "11 покупок, последняя 27 мая 2026 г.: Choreo bundle",
  );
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
