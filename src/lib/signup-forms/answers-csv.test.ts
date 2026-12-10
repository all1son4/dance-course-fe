import assert from "node:assert/strict";
import test from "node:test";

import { buildCsv, csvCell } from "./answers-csv";

test("every cell is quoted and inner quotes are doubled", () => {
  assert.equal(csvCell('Она сказала "да"'), '"Она сказала ""да"""');
  assert.equal(csvCell(null), '""');
  assert.equal(csvCell(12), '"12"');
});

test("text that a spreadsheet would run as a formula stays text", () => {
  assert.equal(csvCell('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"');
  assert.equal(csvCell("@maria"), '"\'@maria"');
  assert.equal(csvCell("+48 600"), '"\'+48 600"');
  assert.equal(csvCell("\t=1+1"), '"\'\t=1+1"');
});

test("a formula after «;» stays text too, as in the sales report", () => {
  assert.equal(csvCell("Ola; =HYPERLINK(1)"), '"Ola; \'=HYPERLINK(1)"');
  assert.equal(csvCell("a;@b"), '"a;\'@b"');
});

test("line breaks in a long answer stay inside the cell", () => {
  assert.equal(csvCell("раз\nдва"), '"раз\nдва"');
});

test("the file starts with a BOM, splits cells by «;» and uses CRLF rows", () => {
  assert.equal(
    buildCsv([
      ["Имя", "Email"],
      ["Ola", "ola@example.com"],
    ]),
    '\uFEFF"Имя";"Email"\r\n"Ola";"ola@example.com"\r\n',
  );
});
