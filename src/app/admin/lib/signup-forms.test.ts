import assert from "node:assert/strict";
import test from "node:test";

import {
  bindingFromValue,
  bindingLabel,
  bindingValue,
  MARK_TONES,
  markTone,
  PAID_TONE,
  phaseLabel,
  rowTone,
  seatsText,
} from "./signup-forms";

const marks = [
  { id: "contacted", position: 0 },
  { id: "in-chat", position: 1 },
];

test("a paid row is green whatever else is ticked", () => {
  const answer = {
    markIds: ["in-chat"],
    paidByHandAt: null,
    paidOffsiteAt: null,
    paidOnSiteAt: "2026-12-02T10:00:00Z",
  };
  assert.deepEqual(rowTone(answer, marks), PAID_TONE);
  assert.deepEqual(
    rowTone(
      { ...answer, paidByHandAt: "2026-12-01T10:00:00Z", paidOnSiteAt: null },
      marks,
    ),
    PAID_TONE,
  );
  assert.deepEqual(
    rowTone(
      { ...answer, paidOffsiteAt: "2026-12-01T10:00:00Z", paidOnSiteAt: null },
      marks,
    ),
    PAID_TONE,
  );
});

test("an unpaid row takes the tone of its first mark in the form's order", () => {
  const unpaid = { paidByHandAt: null, paidOffsiteAt: null, paidOnSiteAt: null };
  assert.equal(rowTone({ ...unpaid, markIds: [] }, marks), null);
  assert.deepEqual(
    rowTone({ ...unpaid, markIds: ["in-chat", "contacted"] }, marks),
    MARK_TONES[0],
  );
  assert.deepEqual(rowTone({ ...unpaid, markIds: ["in-chat"] }, marks), MARK_TONES[1]);
});

test("a mark's tone follows its position, so removing another mark repaints nothing", () => {
  assert.deepEqual(markTone({ position: 1 }), MARK_TONES[1]);
  assert.deepEqual(markTone({ position: MARK_TONES.length + 1 }), MARK_TONES[1]);
});

test("a binding round-trips through the select value", () => {
  const product = {
    kind: "product" as const,
    productCode: "online-group-anna-strok",
    productId: "p1",
    title: "Online Group",
  };
  assert.equal(bindingValue(product), "product:p1");
  assert.deepEqual(bindingFromValue("product:p1"), { kind: "product", productId: "p1" });
  assert.deepEqual(bindingFromValue("place:impro-room"), {
    kind: "place",
    place: "impro-room",
  });
  assert.deepEqual(bindingFromValue("place:studio"), { kind: "none" });
  assert.equal(bindingLabel(product), "На карточке «Online Group»");
  assert.equal(
    bindingLabel({ kind: "place", place: "offline-beginners" }),
    "На офлайн-карточке «Начинающая группа»",
  );
  assert.equal(bindingLabel({ kind: "none" }), "Только по ссылке");
});

test("states and seats read the way Anna says them", () => {
  assert.equal(phaseLabel("open", { closesAt: null }), "Открыта");
  // The admin's own day-and-time format, Warsaw time.
  assert.match(
    phaseLabel("open", { closesAt: "2026-12-20T22:59:00.000Z" }),
    /^Открыта до 20 декабря(,| в) 23:59$/u,
  );
  assert.equal(phaseLabel("full", null), "Все места оплачены");
  assert.equal(phaseLabel("draft", null), "Черновик");
  assert.equal(seatsText({ paid: 5, seatLimit: 20 }), "5 из 20");
  assert.equal(seatsText({ paid: 5, seatLimit: null }), "5");
});

test("the new-round note agrees its verb with the count", async () => {
  const { answersLeaveText } = await import("./signup-forms");
  assert.equal(
    answersLeaveText(1, "Май"),
    "1 ответ набора «Май» уйдёт в архив этой формы",
  );
  assert.equal(
    answersLeaveText(9, "Декабрь 2026"),
    "9 ответов набора «Декабрь 2026» уйдут в архив этой формы",
  );
});
