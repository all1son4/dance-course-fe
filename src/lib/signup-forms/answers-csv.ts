/*
 * The answers table as a CSV file that Excel, Numbers and Google Sheets open as
 * is: UTF-8 with a BOM, comma-separated, every cell quoted. Text people typed can
 * start with «=», «+», «-» or «@», which a spreadsheet would run as a formula, so
 * such a cell gets a leading apostrophe.
 */

const FORMULA_START = /^[=+\-@\t\r]/u;

export const csvCell = (value: string | number | null | undefined) => {
  const raw = value === null || value === undefined ? "" : String(value);
  const safe = FORMULA_START.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/gu, '""')}"`;
};

export const buildCsv = (rows: Array<Array<string | number | null | undefined>>) =>
  `\uFEFF${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}\r\n`;
