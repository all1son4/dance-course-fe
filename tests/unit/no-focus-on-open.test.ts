import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import test from "node:test";

/*
 * Nothing takes the focus by itself (owner, 2026-12-07). A window that opens
 * must not put the cursor, with its ring, in its first field: admin windows open
 * through `openDialog` (the window holds the focus), the site's Radix window
 * focuses its own content, and no element asks for autofocus. The lint rule
 * `jsx-a11y/no-autofocus` covers the JSX prop; this covers the two other ways.
 */

const root = process.cwd();
const sourceFiles = (directory: string): string[] =>
  readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/u.test(path) && !/\.test\.tsx?$/u.test(path) ? [path] : [];
  });
const files = sourceFiles(join(root, "src")).map((path) => ({
  path: relative(root, path),
  text: readFileSync(path, "utf8"),
}));

test("a modal window opens only through openDialog, which focuses the window", () => {
  const callers = files
    .filter(({ text }) => /\.showModal\(\)/u.test(text))
    .map(({ path }) => path);
  assert.deepEqual(callers, ["src/app/admin/ui/feedback.tsx"]);

  const feedback = files.find(
    ({ path }) => path === "src/app/admin/ui/feedback.tsx",
  )!.text;
  // The one call sits inside openDialog, after the window is marked autofocus.
  const opener = /export const openDialog = [\s\S]*?\n\};/u.exec(feedback)?.[0] ?? "";
  assert.ok(opener, "openDialog is defined in feedback.tsx");
  assert.match(opener, /setAttribute\("autofocus", ""\)[\s\S]*\.showModal\(\)/u);
  assert.equal((feedback.match(/\.showModal\(\)/gu) ?? []).length, 1);
});

test("the site's Radix window focuses its own content, not its first control", () => {
  const radixUsers = files
    .filter(({ text }) => text.includes('from "@radix-ui/react-dialog"'))
    .map(({ path }) => path)
    .sort();
  assert.deepEqual(radixUsers, [
    "src/components/common/Dialog/Dialog.styles.ts",
    "src/components/common/Dialog/Dialog.tsx",
  ]);
  const dialog = files.find(
    ({ path }) => path === "src/components/common/Dialog/Dialog.tsx",
  )!.text;
  assert.match(dialog, /onOpenAutoFocus=\{\(event\) => \{\s*event\.preventDefault\(\);/u);
});

test("no element asks the browser for autofocus", () => {
  const asking = files
    .filter(({ text }) => /\bautoFocus\b|\bautofocus=/u.test(text))
    .map(({ path }) => path);
  assert.deepEqual(asking, []);
});
