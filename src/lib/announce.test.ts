import assert from "node:assert/strict";
import test from "node:test";

import { announce, areFieldErrorsQuiet, quietFieldErrors } from "@/lib/announce";

/** Just enough of a page for the live region: nodes that hold children and text. */
type FakeNode = {
  append: (child: FakeNode) => void;
  children: FakeNode[];
  isConnected: boolean;
  parent: FakeNode | null;
  remove: () => void;
  setAttribute: (name: string, value: string) => void;
  style: { cssText: string };
  textContent: string;
};

const createNode = (): FakeNode => {
  const node: FakeNode = {
    append: (child) => {
      child.parent = node;
      child.isConnected = node.isConnected;
      node.children.push(child);
    },
    children: [],
    isConnected: false,
    parent: null,
    remove: () => {
      if (node.parent)
        node.parent.children = node.parent.children.filter((c) => c !== node);
      node.isConnected = false;
    },
    setAttribute: () => {},
    style: { cssText: "" },
    textContent: "",
  };
  return node;
};

const usePage = (t: test.TestContext) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 10_000 });
  const body = createNode();
  body.isConnected = true;
  Object.assign(globalThis, {
    document: { body, createElement: createNode },
    window: globalThis,
  });
  t.after(() => {
    // The next test's page gets a region of its own.
    body.children.forEach((child) => child.remove());
    Reflect.deleteProperty(globalThis, "document");
    Reflect.deleteProperty(globalThis, "window");
  });
  const lines = () => body.children[0]?.children.map((line) => line.textContent) ?? [];
  return { lines };
};

test("a message is said once, after the new region has settled", (t) => {
  const { lines } = usePage(t);

  announce("Напиши имя");
  assert.deepEqual(lines(), [], "Safari misses a line added with its region");
  t.mock.timers.tick(100);
  assert.deepEqual(lines(), ["Напиши имя"]);

  // The field and its form asking for the same words in the same moment.
  announce("Напиши имя");
  assert.deepEqual(lines(), ["Напиши имя"]);

  // A later press with the same words is said again, as a line of its own.
  t.mock.timers.tick(1000);
  announce("Напиши имя");
  assert.deepEqual(lines(), ["Напиши имя", "Напиши имя"]);

  t.mock.timers.tick(5000);
  assert.deepEqual(
    lines(),
    [],
    "said lines leave so reading the page does not meet them",
  );
});

test("an empty message says nothing", (t) => {
  const { lines } = usePage(t);
  announce("");
  t.mock.timers.tick(200);
  assert.deepEqual(lines(), []);
});

test("a send keeps field errors quiet only for a moment", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 50_000 });
  assert.equal(areFieldErrorsQuiet(), false);
  quietFieldErrors();
  assert.equal(areFieldErrorsQuiet(), true);
  t.mock.timers.tick(499);
  assert.equal(areFieldErrorsQuiet(), true);
  t.mock.timers.tick(2);
  assert.equal(areFieldErrorsQuiet(), false);
});

test("without a page nothing is said and nothing breaks", () => {
  assert.doesNotThrow(() => announce("Напиши имя"));
});
