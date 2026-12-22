import { expect, type Page, test } from "@playwright/test";

/*
 * «Клиенты» against a stand-in API: invented people, no database and no password, so it
 * runs on every deployment. It guards the browser's side of the client card: its history
 * entry and address, the list's place and memory, and the question about an unsaved note.
 */

const PEOPLE = 60;
const NAMES = ["Ола", "Каса", "Мила", "Ника", "Лена", "Вера", "Ира", "Тая", "Зоя", "Ева"];
const idOf = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const keyOf = (n: number) => `customer:${idOf(n)}`;
const nameOf = (n: number) => `${NAMES[n % 10]} Проба ${n}`;
// Person 1 was here last: «Были недавно» lists them as 1, 2, 3…
const seenAt = (n: number) =>
  new Date(Date.UTC(2026, 11, 1, 12) - n * 3_600_000).toISOString();

const row = (n: number) => ({
  buyer: false,
  country: "PL",
  deletesOnIso: null,
  email: `person${n}@example.com`,
  filters: [],
  highlight: { atIso: seenAt(n), kind: "added" },
  instagram: `dancer_${n}`,
  keptReason: null,
  key: keyOf(n),
  lastActivityIso: seenAt(n),
  lastContact: null,
  markIds: [],
  name: nameOf(n),
  otherEmails: [],
  purchases: 0,
  sinceIso: seenAt(n),
  soon: false,
  telegram: null,
});

type Entry = { channel: string; day: string; text: string };

const card = (n: number, note: string | null, entries: Entry[] = []) => ({
  marks: [],
  person: {
    accesses: [],
    answers: [],
    client: {
      addedByHand: true,
      choices: [],
      contacts: {
        country: "PL",
        email: `person${n}@example.com`,
        fullName: nameOf(n),
        instagram: `dancer_${n}`,
        telegram: null,
      },
      country: "PL",
      id: idOf(n),
      keptReason: null,
      keptUntilIso: null,
      lastActivity: { atIso: seenAt(n), what: "добавлено вручную" },
      linked: [],
      markIds: [],
      note,
      since: { atIso: seenAt(n), how: "добавлено вручную" },
      telegramOnly: false,
    },
    emails: [`person${n}@example.com`],
    forms: [],
    history: entries
      .map((entry, index) => ({
        ...entry,
        createdAtIso: `2026-12-01T12:00:${String(index).padStart(2, "0")}.000Z`,
        id: `${idOf(n).slice(0, -4)}${String(index).padStart(4, "0")}`,
        kind: "entry",
      }))
      .reverse(),
    instagram: [`dancer_${n}`],
    key: keyOf(n),
    mailings: 0,
    names: [nameOf(n)],
    purchases: [],
    recentPaymentUntil: null,
    sameTelegram: [],
    telegram: [],
    unsubscribed: false,
  },
});

const MARKS = [
  { id: idOf(901), label: "Написать", position: 0 },
  { id: idOf(902), label: "Ждёт офлайн", position: 1 },
];

/**
 * A signed-in admin and a clients API that remembers the notes, entries and marks saved
 * to it. `marked` are the people who start with marks; without it the base has none.
 */
const standIn = async (page: Page, marked?: Map<string, string[]>) => {
  let marks = marked ? MARKS : [];
  const notes = new Map<string, string>();
  const entries = new Map<string, Entry[]>();
  await page.route("**/admin/api/**", (route) =>
    route.fulfill({ contentType: "application/json", body: '{"items":[]}' }),
  );
  await page.route("**/admin/auth", (route) =>
    route.fulfill({ contentType: "application/json", body: '{"authorized":true}' }),
  );
  await page.route("**/admin/api/clients", (route) => {
    const body = route.request().postDataJSON() as {
      action: string;
      entry?: Entry;
      id?: string;
      key?: string;
      markId?: string;
      note?: string;
      on?: boolean;
    };
    const answer = (data: unknown) =>
      route.fulfill({ contentType: "application/json", body: JSON.stringify(data) });
    const key = body.key ?? "";
    if (body.action === "list") {
      return answer({
        clients: Array.from({ length: PEOPLE }, (_, index) => ({
          ...row(index + 1),
          markIds: marked?.get(keyOf(index + 1)) ?? [],
        })),
        filters: [],
        marks,
      });
    }
    if (body.action === "similar") return answer({ dismissed: [], pairs: [] });
    if (body.action === "read" && Number(key.slice(-12)) > PEOPLE) {
      return route.fulfill({
        body: '{"errorCode":"not_found"}',
        contentType: "application/json",
        status: 404,
      });
    }
    if (body.action === "read") {
      const { person } = card(
        Number(key.slice(-12)),
        notes.get(key) ?? null,
        entries.get(key) ?? [],
      );
      const client = { ...person.client, markIds: marked?.get(key) ?? [] };
      return answer({ marks, person: { ...person, client } });
    }
    if (body.action === "mark" && marked && body.markId) {
      const others = (marked.get(key) ?? []).filter((id) => id !== body.markId);
      marked.set(key, body.on ? [...others, body.markId] : others);
    }
    if (body.action === "marks" && marked && body.id) {
      marks = marks.filter((mark) => mark.id !== body.id);
      for (const [person, ids] of marked)
        marked.set(
          person,
          ids.filter((id) => id !== body.id),
        );
    }
    if (body.action === "note") notes.set(key, body.note ?? "");
    if (body.action === "history-add" && body.entry) {
      const kept = [...(entries.get(key) ?? []), body.entry];
      entries.set(key, kept);
      return answer({
        entry: {
          ...body.entry,
          createdAtIso: new Date().toISOString(),
          id: `${idOf(Number(key.slice(-12))).slice(0, -4)}${String(kept.length - 1).padStart(4, "0")}`,
          kind: "entry",
        },
        ok: true,
      });
    }
    return answer({});
  });
};

const openClients = async (page: Page) => {
  await standIn(page);
  await page.goto("/admin?view=clients");
  await expect(page.locator("[data-client-key]").first()).toBeAttached();
};

/** Whatever scrolls the section: the content block on desktop, the page on phones. */
const scrollContent = (page: Page, top: number) =>
  page.evaluate((y) => {
    const box = document.querySelector("[data-admin-scroll]");
    const scroller =
      box && getComputedStyle(box).overflowY === "auto" ? box : document.scrollingElement;
    if (scroller) scroller.scrollTop = y;
  }, top);
const contentOffset = (page: Page) =>
  page.evaluate(() => {
    const box = document.querySelector("[data-admin-scroll]");
    const scroller =
      box && getComputedStyle(box).overflowY === "auto" ? box : document.scrollingElement;
    return scroller?.scrollTop ?? -1;
  });

/** The first row on screen below the top bar: its person and where it stands. */
const rowOnScreen = (page: Page) =>
  page.evaluate(() => {
    const found = [...document.querySelectorAll("[data-client-key]")]
      .filter((element) => element.getClientRects().length > 0)
      .find((element) => element.getBoundingClientRect().top > 160);
    if (!found) throw new Error("No row on screen");
    return {
      key: found.getAttribute("data-client-key") ?? "",
      top: found.getBoundingClientRect().top,
    };
  });
const rowTop = (page: Page, key: string) =>
  page.evaluate((personKey) => {
    const found = [...document.querySelectorAll(`[data-client-key="${personKey}"]`)].find(
      (element) => element.getClientRects().length > 0,
    );
    return found ? found.getBoundingClientRect().top : Number.NaN;
  }, key);
const shownRow = (page: Page, key: string) =>
  page.locator(`[data-client-key="${key}"]`).filter({ visible: true });
const nameLink = (page: Page, key: string) =>
  shownRow(page, key).getByRole("link", {
    name: nameOf(Number(key.slice(-12))),
    exact: true,
  });
const counter = (page: Page) => page.locator('[aria-label="Соседи по списку"]:visible');
const toList = (page: Page) => page.getByRole("button", { name: "К списку" });

const expectInPlace = async (page: Page, key: string, top: number) =>
  expect
    .poll(async () => Math.abs((await rowTop(page, key)) - top))
    .toBeLessThanOrEqual(2);

test("[BEH-CLIENTS-01] a card opens at its top, and «К списку» puts that person back where they stood", async ({
  page,
}) => {
  await openClients(page);
  await scrollContent(page, 1500);
  const clicked = await rowOnScreen(page);

  await nameLink(page, clicked.key).click();
  await expect(toList(page)).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`client=${clicked.key}`));
  await expect.poll(() => contentOffset(page)).toBe(0);

  await toList(page).click();
  await expect(page).not.toHaveURL(/client=/u);
  await expectInPlace(page, clicked.key, clicked.top);
  await expect(shownRow(page, clicked.key)).toHaveAttribute("data-last-seen");
  await expect(nameLink(page, clicked.key)).toBeFocused();
});

test("[BEH-CLIENTS-02] the arrows step through the list, and the way back lands on the last person seen", async ({
  page,
}) => {
  await openClients(page);
  await scrollContent(page, 800);
  const clicked = await rowOnScreen(page);
  const n = Number(clicked.key.slice(-12));

  await nameLink(page, clicked.key).click();
  await expect(counter(page)).toHaveText(`${n} из ${PEOPLE}`);
  await page.getByRole("button", { name: "Следующий человек" }).click();
  await expect(counter(page)).toHaveText(`${n + 1} из ${PEOPLE}`);
  await expect(page.locator('span[role="status"]')).toHaveText(
    `${nameOf(n + 1)}, ${n + 1} из ${PEOPLE}`,
  );
  await page.getByRole("button", { name: "Следующий человек" }).click();
  await expect(counter(page)).toHaveText(`${n + 2} из ${PEOPLE}`);
  await page.getByRole("button", { name: "Предыдущий человек" }).click();
  await expect(counter(page)).toHaveText(`${n + 1} из ${PEOPLE}`);
  await expect(page).toHaveURL(new RegExp(`client=${keyOf(n + 1)}`));

  await toList(page).click();
  await expectInPlace(page, keyOf(n + 1), clicked.top);
  await expect(shownRow(page, keyOf(n + 1))).toHaveAttribute("data-last-seen");
  await expect(page.locator("[data-last-seen]:visible")).toHaveCount(1);
});

test("[BEH-CLIENTS-03] the browser's back closes the card in place, forward opens it again, a reload keeps it", async ({
  page,
}) => {
  await openClients(page);
  await scrollContent(page, 1200);
  const clicked = await rowOnScreen(page);

  await nameLink(page, clicked.key).click();
  await expect(toList(page)).toBeVisible();
  await page.goBack();
  await expect(toList(page)).toBeHidden();
  await expectInPlace(page, clicked.key, clicked.top);

  await page.goForward();
  await expect(toList(page)).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`client=${clicked.key}`));

  await page.reload();
  await expect(toList(page)).toBeEnabled();
  await expect(
    page.getByRole("heading", { name: nameOf(Number(clicked.key.slice(-12))) }),
  ).toBeVisible();
});

test("[BEH-CLIENTS-04] a typed note that is not saved asks before the card is left", async ({
  page,
}) => {
  await openClients(page);
  const first = await rowOnScreen(page);
  const question = page.getByRole("dialog", { name: "Сохранить заметку?" });
  const note = page.getByLabel("Для себя");

  await nameLink(page, first.key).click();
  await note.fill("Позвонить про весеннюю группу");
  await toList(page).click();
  await expect(question).toBeVisible();
  await question.getByRole("button", { name: "Остаться" }).click();
  await expect(note).toHaveValue("Позвонить про весеннюю группу");

  await page.getByRole("button", { name: "Следующий человек" }).click();
  await question.getByRole("button", { name: "Не сохранять" }).click();
  const second = keyOf(Number(first.key.slice(-12)) + 1);
  await expect(page).toHaveURL(new RegExp(`client=${second}`));
  await expect(note).toHaveValue("");

  await note.fill("Ждёт офлайн-группу");
  await page.goBack();
  await expect(question).toBeVisible();
  await question.getByRole("button", { name: "Остаться" }).click();
  await expect(page).toHaveURL(new RegExp(`client=${second}`));
  await expect(note).toHaveValue("Ждёт офлайн-группу");

  await toList(page).click();
  await question.getByRole("button", { name: "Сохранить" }).click();
  await expect(toList(page)).toBeHidden();
  await nameLink(page, second).click();
  await expect(note).toHaveValue("Ждёт офлайн-группу");
});

test("[BEH-CLIENTS-05] the list keeps its search and place across a reload", async ({
  page,
}) => {
  await openClients(page);
  await page.getByLabel("Поиск по клиентам").fill("проба");
  await scrollContent(page, 1200);
  await expect.poll(() => contentOffset(page)).toBe(1200);
  // The place is kept a moment after the scroll stops.
  await page.waitForTimeout(400);

  await page.reload();
  await expect(page.getByLabel("Поиск по клиентам")).toHaveValue("проба");
  await expect.poll(() => contentOffset(page)).toBe(1200);
});

test("[BEH-CLIENTS-07] a link to a person who is gone opens the list and says so", async ({
  page,
}) => {
  await standIn(page);
  await page.goto(`/admin?view=clients&client=${keyOf(PEOPLE + 1)}`);
  await expect(
    page.getByText("Сайт больше ничего не хранит об этом человеке."),
  ).toBeVisible();
  await expect(page.locator("[data-client-key]").first()).toBeAttached();
  await expect(page).not.toHaveURL(/client=/u);
  await expect(toList(page)).toBeHidden();
});

test("[BEH-CLIENTS-08] an entry written in the card joins its history", async ({
  page,
}) => {
  await openClients(page);
  const first = await rowOnScreen(page);
  await nameLink(page, first.key).click();

  await page.getByRole("radio", { name: "Telegram" }).check();
  await page.getByRole("textbox", { name: "Что было" }).fill("Позвала на поток 4.0");
  await page.getByRole("button", { name: "Записать", exact: true }).click();

  await expect(page.getByText("Записано", { exact: true })).toBeVisible();
  const thread = page.getByRole("list", { name: "История, сначала новые" });
  await expect(thread.getByText("Позвала на поток 4.0")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Что было" })).toHaveValue("");
});

test("[BEH-CLIENTS-09] the next person offers the same entry once, in one press", async ({
  page,
}) => {
  await openClients(page);
  const first = await rowOnScreen(page);
  await nameLink(page, first.key).click();
  await page.getByRole("textbox", { name: "Что было" }).fill("Позвала на поток 4.0");
  await page.getByRole("button", { name: "Записать", exact: true }).click();
  await expect(page.getByText("Записано", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Следующий человек" }).click();
  const same = page.getByRole("button", { name: "Записать то же" });
  await expect(same).toBeVisible();
  await same.click();
  const thread = page.getByRole("list", { name: "История, сначала новые" });
  await expect(thread.getByText("Позвала на поток 4.0")).toBeVisible();
  await expect(same).toBeHidden();
});

test("[BEH-CLIENTS-10] a typed entry that is not saved asks before the card is left", async ({
  page,
}) => {
  await openClients(page);
  const first = await rowOnScreen(page);
  await nameLink(page, first.key).click();
  await page.getByRole("textbox", { name: "Что было" }).fill("Ответила в директ");

  await page.getByRole("button", { name: "Следующий человек" }).click();
  const question = page.getByRole("dialog", { name: "Сохранить запись?" });
  await expect(question).toBeVisible();
  await question.getByRole("button", { name: "Записать" }).click();
  await expect(page).toHaveURL(
    new RegExp(`client=${keyOf(Number(first.key.slice(-12)) + 1)}`),
  );
  await page.getByRole("button", { name: "Предыдущий человек" }).click();
  const thread = page.getByRole("list", { name: "История, сначала новые" });
  await expect(thread.getByText("Ответила в директ")).toBeVisible();
});

/* ---------- links from and to the other sections ---------- */

const FORM_ID = "00000000-0000-4000-8000-0000000f0001";
const answerIdOf = (n: number) =>
  `00000000-0000-4000-8000-1${String(n).padStart(11, "0")}`;

/** Forty purchases, the first forty people's; and a form with an answer from each. */
const standInSections = async (page: Page) => {
  const json = (data: unknown) => ({
    body: JSON.stringify(data),
    contentType: "application/json",
  });
  const people = Array.from({ length: 40 }, (_, index) => index + 1);
  await page.route("**/admin/api/purchases*", (route) =>
    route.fulfill(
      json({
        months: [{ label: "Декабрь 2026", value: "2026-12" }],
        previousSummary: null,
        products: [],
        purchases: people.map((n) => ({
          amountLabel: "100,00 zł",
          customerEmail: `person${n}@example.com`,
          customerId: n === 40 ? "" : idOf(n),
          customerInstagram: `dancer_${n}`,
          customerName: nameOf(n),
          customerTelegram: "",
          invitationNote: "",
          invoiceNumber: "",
          isPolish: false,
          outcome: "succeeded",
          paymentIntentId: `pi_${n}`,
          purchaseItem: "Inspiration Hub",
          soldAtIso: seenAt(n),
          terminalRecordedAtIso: "",
        })),
        summary: null,
      }),
    ),
  );
  const round = {
    answers: 40,
    archivedAt: null,
    closesAt: null,
    eraseAfter: null,
    id: idOf(900),
    isOpen: true,
    label: "Зима",
    openedAt: seenAt(1),
    paid: 0,
    seatLimit: null,
  };
  await page.route(`**/admin/api/signup-forms/${FORM_ID}/answers*`, (route) =>
    route.fulfill(
      json({
        answers: people.map((n) => ({
          country: null,
          customerId: idOf(n),
          customerPurchases: 0,
          email: `person${n}@example.com`,
          fullName: nameOf(n),
          id: answerIdOf(n),
          instagram: `dancer_${n}`,
          locale: "ru",
          markIds: [],
          note: "",
          offerLabel: null,
          paidByHandAt: null,
          paidOffsiteAt: null,
          paidOnSiteAt: null,
          source: "site",
          submittedAt: seenAt(n),
          telegram: null,
          values: [],
        })),
        form: { slug: "proba", titleEn: "Trial", titleRu: "Проба" },
        marks: [],
        questions: [],
        round,
        rounds: [round],
        tariffs: [],
      }),
    ),
  );
};
const askedAnswer = (page: Page) => page.locator("[data-asked]:visible");
const personName = (page: Page, n: number) =>
  page.getByRole("link", { name: nameOf(n), exact: true });

test("[BEH-CLIENTS-11] a buyer's name in «Покупки» opens their card, and back returns to the same place", async ({
  page,
}) => {
  await standIn(page);
  await standInSections(page);
  await page.goto("/admin?view=purchases");
  // Without a client record the name is plain text.
  await expect(page.getByText(nameOf(40), { exact: true })).toBeVisible();
  await expect(personName(page, 40)).toHaveCount(0);

  await personName(page, 20).scrollIntoViewIfNeeded();
  const offset = await contentOffset(page);
  expect(offset).toBeGreaterThan(0);
  await personName(page, 20).click();
  await expect(page).toHaveURL(new RegExp(`view=clients&client=${keyOf(20)}`));
  await expect(page.getByRole("heading", { name: nameOf(20) })).toBeVisible();
  await expect.poll(() => contentOffset(page)).toBe(0);

  await page.goBack();
  await expect(page).toHaveURL(/view=purchases/u);
  await expect(personName(page, 20)).toBeVisible();
  await expect.poll(() => contentOffset(page)).toBe(offset);

  await page.goForward();
  await expect(page.getByRole("heading", { name: nameOf(20) })).toBeVisible();
  await toList(page).click();
  await expect(shownRow(page, keyOf(20))).toHaveAttribute("data-last-seen");
});

test("[BEH-CLIENTS-12] a link to an answer shows its row, whose name leads to the card and back", async ({
  page,
}) => {
  await standIn(page);
  await standInSections(page);
  const asked = `view=signup-forms&form=${FORM_ID}&answer=${answerIdOf(30)}`;
  await page.goto(`/admin?${asked}`);
  await expect(askedAnswer(page)).toContainText(nameOf(30));
  await expect(askedAnswer(page)).toBeInViewport();

  await personName(page, 25).click();
  await expect(page.getByRole("heading", { name: nameOf(25) })).toBeVisible();

  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`answer=${answerIdOf(25)}`));
  await expect(askedAnswer(page)).toContainText(nameOf(25));
  await expect(askedAnswer(page)).toBeInViewport();
});

test("[BEH-CLIENTS-13] back to another section asks about a typed note first", async ({
  page,
}) => {
  await standIn(page);
  await standInSections(page);
  await page.goto("/admin?view=purchases");
  await personName(page, 3).click();
  const note = page.getByLabel("Для себя");
  const question = page.getByRole("dialog", { name: "Сохранить заметку?" });
  await note.fill("Ждёт весну");

  await page.goBack();
  await expect(question).toBeVisible();
  await question.getByRole("button", { name: "Остаться" }).click();
  await expect(page).toHaveURL(new RegExp(`client=${keyOf(3)}`));
  await expect(note).toHaveValue("Ждёт весну");

  await page.goBack();
  await question.getByRole("button", { name: "Не сохранять" }).click();
  await expect(personName(page, 3)).toBeVisible();
  await expect(page).toHaveURL(/view=purchases/u);
});

test("[BEH-CLIENTS-14] an answer opened from the card's history leads back to that card", async ({
  page,
}) => {
  await standIn(page);
  await standInSections(page);
  await page.route("**/admin/api/clients", async (route) => {
    const body = route.request().postDataJSON() as { action: string; key?: string };
    if (body.action !== "read") return route.fallback();
    const data = card(Number((body.key ?? "").slice(-12)), null);
    return route.fulfill({
      body: JSON.stringify({
        ...data,
        person: {
          ...data.person,
          history: [
            {
              answerRef: { answerId: answerIdOf(5), formId: FORM_ID },
              day: "2026-12-01",
              id: "form:5",
              kind: "event",
              title: "Проба, набор «Зима»",
              type: "form",
            },
          ],
        },
      }),
      contentType: "application/json",
    });
  });
  await page.goto(`/admin?view=clients&client=${keyOf(5)}`);
  await page.getByRole("button", { name: /Проба, набор «Зима»/u }).click();
  await expect(askedAnswer(page)).toContainText(nameOf(5));

  await page.goBack();
  await expect(page.getByRole("heading", { name: nameOf(5) })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`client=${keyOf(5)}`));
});

/** The top bar's search over the same people: it answers by the number that was typed. */
const standInSearch = (page: Page) =>
  page.route("**/admin/api/search", (route) => {
    const { query } = route.request().postDataJSON() as { query: string };
    const n = Number(query.replace(/\D/gu, ""));
    const found = n > 0 && n <= 40;
    return route.fulfill({
      body: JSON.stringify({
        answers: found
          ? [
              {
                answerId: answerIdOf(n),
                atIso: seenAt(n),
                form: "Проба",
                formId: FORM_ID,
                isPaid: false,
                name: nameOf(n),
                round: "Зима",
              },
            ]
          : [],
        people: found
          ? [
              {
                email: `person${n}@example.com`,
                hasAnswer: true,
                hasPurchase: true,
                instagram: `dancer_${n}`,
                key: keyOf(n),
                lastAtIso: seenAt(n),
                name: nameOf(n),
                telegram: "",
              },
            ]
          : [],
        purchases: found
          ? [
              {
                amountLabel: "100,00 zł",
                atIso: seenAt(n),
                customerName: nameOf(n),
                invoiceNumber: "",
                paymentIntentId: `pi_${n}`,
                title: "Inspiration Hub",
              },
            ]
          : [],
      }),
      contentType: "application/json",
    });
  });
const searchField = (page: Page) =>
  page.getByRole("combobox", { name: "Поиск по админке" });

test("[BEH-CLIENTS-15] the top bar finds a person, a purchase, an answer and a section by the keyboard", async ({
  page,
}) => {
  await standIn(page);
  await standInSections(page);
  await standInSearch(page);
  await page.goto("/admin?view=sales");
  await expect(searchField(page)).toBeVisible();
  await page.keyboard.press("/");
  await expect(searchField(page)).toBeFocused();
  await page.keyboard.type("person5");
  const options = page.getByRole("listbox", { name: "Найдено" }).getByRole("option");
  await expect(options).toHaveCount(3);
  await expect(options.first()).toHaveAttribute("aria-selected", "true");
  // What was typed never gets into the address.
  await expect(page).toHaveURL(/\/admin\?view=sales$/u);

  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: nameOf(5) })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`view=clients&client=${keyOf(5)}`));
  await expect(options).toHaveCount(0);

  // The words are still there, selected: the next ones replace them.
  await page.keyboard.press("/");
  await expect(options).toHaveCount(3);
  await page.keyboard.press("Escape");
  await expect(options).toHaveCount(0);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\?view=purchases$/u);

  await page.keyboard.press("/");
  await page.keyboard.press("ArrowUp");
  await expect(options.last()).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  await expect(askedAnswer(page)).toContainText(nameOf(5));

  await page.keyboard.press("/");
  // Enter does not wait for the list: what is found first opens.
  await page.keyboard.type("катал");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\?view=sales$/u);

  await page.keyboard.press("/");
  await page.keyboard.type("никого");
  await expect(page.getByText("Ничего не нашлось.", { exact: false })).toBeVisible();
});

test("[BEH-CLIENTS-16] a search from an open card opens the other card, asks about a typed note, and back returns", async ({
  page,
}) => {
  await standIn(page);
  await standInSections(page);
  await standInSearch(page);
  await page.goto(`/admin?view=clients&client=${keyOf(7)}`);
  const note = page.getByLabel("Для себя");
  await note.fill("Ждёт весну");

  await searchField(page).fill("person8");
  await page
    .getByRole("option", { name: nameOf(8) })
    .first()
    .click();
  const question = page.getByRole("dialog", { name: "Сохранить заметку?" });
  await question.getByRole("button", { name: "Остаться" }).click();
  await expect(note).toHaveValue("Ждёт весну");

  await searchField(page).click();
  await page
    .getByRole("option", { name: nameOf(8) })
    .first()
    .click();
  await question.getByRole("button", { name: "Не сохранять" }).click();
  await expect(page.getByRole("heading", { name: nameOf(8) })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`client=${keyOf(8)}`));

  await page.goBack();
  await expect(page.getByRole("heading", { name: nameOf(7) })).toBeVisible();

  // The section chosen again is its list.
  await page.getByRole("button", { name: "Клиенты", exact: true }).click();
  await expect(shownRow(page, keyOf(1))).toBeVisible();
  await expect(page).toHaveURL(/\?view=clients$/u);
});

test("[BEH-CLIENTS-18] a mark filters the list, and taking it off in the card keeps the arrows and the place", async ({
  page,
}) => {
  const [write, offline] = MARKS.map((mark) => mark.id) as [string, string];
  await standIn(
    page,
    new Map([
      [keyOf(5), [write, offline]],
      [keyOf(20), [write]],
      [keyOf(40), [write]],
      [keyOf(50), [offline]],
    ]),
  );
  await page.goto("/admin?view=clients");
  const filter = page.getByRole("combobox", { name: "Метка" });
  await expect(filter.getByRole("option")).toHaveText([
    "Любая метка",
    "Ждёт офлайн (2)",
    "Написать (3)",
    "Без меток (56)",
  ]);
  await filter.selectOption({ label: "Без меток (56)" });
  await expect(page.getByText("Нашлось 56 из 60")).toBeVisible();
  await filter.selectOption({ label: "Написать (3)" });
  await expect(page.getByText("Нашлось 3 из 60")).toBeVisible();
  await page.reload();
  await expect(filter).toHaveValue(write);
  await expect(page.getByText("Нашлось 3 из 60")).toBeVisible();

  // Working through the list: the mark comes off, the next person is still one press away.
  const takeOff = async () => {
    await page.getByRole("button", { name: "Метки", exact: true }).click();
    const tick = page.getByRole("checkbox", { name: "Написать" });
    await tick.uncheck();
    await expect(tick).toBeEnabled();
    await page.keyboard.press("Escape");
  };
  await nameLink(page, keyOf(20)).click();
  await expect(counter(page)).toHaveText("2 из 3");
  await takeOff();
  await expect(counter(page)).toHaveText("2 из 3");
  await page.getByRole("button", { name: "Следующий человек" }).click();
  await expect(page.getByRole("heading", { name: nameOf(40) })).toBeVisible();
  await expect(counter(page)).toHaveText("2 из 2");
  await takeOff();
  await toList(page).click();
  await expect(page.getByText("Нашлось 1 из 60")).toBeVisible();
  await expect(shownRow(page, keyOf(40))).toHaveCount(0);
  await expect(nameLink(page, keyOf(5))).toBeFocused();

  // The chosen mark is deleted: the list is whole again, not empty.
  await page.getByRole("button", { name: "Метки", exact: true }).click();
  const settings = page.getByRole("dialog", { name: "Метки клиентов" });
  await settings.getByRole("button", { name: "Удалить" }).first().click();
  await page
    .getByRole("dialog", { name: "Удалить метку «Написать»?" })
    .getByRole("button", { name: "Удалить" })
    .click();
  await expect(filter).toHaveValue("");
  await expect(page.getByText("60 человек")).toBeVisible();
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 375, height: 760 } });

  test("[BEH-CLIENTS-17] the search opens under the bar over the whole width and closes on a pick", async ({
    page,
  }) => {
    await standIn(page);
    await standInSections(page);
    await standInSearch(page);
    await page.goto("/admin?view=purchases");
    await page.getByRole("button", { name: "Открыть поиск" }).click();
    await expect(searchField(page)).toBeFocused();
    await page.keyboard.type("person9");
    const option = page.getByRole("option", { name: nameOf(9) }).first();
    await expect(option).toBeVisible();
    const box = (await page.getByRole("listbox").boundingBox())!;
    expect(box.width).toBeGreaterThan(340);
    expect(box.x + box.width).toBeLessThanOrEqual(375);

    await option.click();
    await expect(page.getByRole("heading", { name: nameOf(9) })).toBeVisible();
    await expect(searchField(page)).toBeHidden();
  });

  test("[BEH-CLIENTS-06] the arrows stay at the bottom of the screen", async ({
    page,
  }) => {
    await openClients(page);
    const first = await rowOnScreen(page);

    await nameLink(page, first.key).click();
    await expect(counter(page)).toBeVisible();
    await scrollContent(page, 300);
    const bar = await counter(page).evaluate((element) => ({
      gap: window.innerHeight - element.getBoundingClientRect().bottom,
      position: getComputedStyle(element).position,
    }));
    expect(bar.position).toBe("sticky");
    expect(bar.gap).toBeGreaterThanOrEqual(8);
    expect(bar.gap).toBeLessThanOrEqual(40);

    await page.getByRole("button", { name: "Следующий человек" }).click();
    await expect(page).toHaveURL(
      new RegExp(`client=${keyOf(Number(first.key.slice(-12)) + 1)}`),
    );
  });
});
