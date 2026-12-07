/*
 * The answers table as a CSV file: UTF-8 with a BOM, every cell quoted, cells
 * separated by «;» (owner, 2026-12-07). Excel splits a double-clicked file by the
 * system's list separator, which is «;» with Polish or Russian settings, so a
 * comma file opened there as one column; Numbers and a Google Sheets import
 * detect «;» on their own. Text people typed can start with «=», «+», «-» or
 * «@», which a spreadsheet would run as a formula, so such a cell gets a leading
 * apostrophe.
 */

const FORMULA_START = /^[=+\-@\t\r]/u;

export const csvCell = (value: string | number | null | undefined) => {
  const raw = value === null || value === undefined ? "" : String(value);
  const safe = FORMULA_START.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/gu, '""')}"`;
};

export const buildCsv = (rows: Array<Array<string | number | null | undefined>>) =>
  `\uFEFF${rows.map((row) => row.map(csvCell).join(";")).join("\r\n")}\r\n`;
