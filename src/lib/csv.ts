// A tab or carriage return in front also starts a formula in some spreadsheets.
const SPREADSHEET_FORMULA_PREFIX_PATTERN = /^[=+\-@\t\r]/u;
const CSV_QUOTING_PATTERN = /[";,]/u;

const normalizeCsvCell = (value: string) => value.replace(/\r\n|\r|\n/gu, " ").trim();

/**
 * Puts an apostrophe in front of text a spreadsheet would run as a formula. Excel with
 * a semicolon list separator (the PL/RU default) splits a cell at ";" even inside
 * quotes, so a formula after a semicolon is neutralised too. Shared by every CSV the
 * site builds (audit 2026-12-08, М19).
 */
export const neutralizeSpreadsheetFormula = (value: string) =>
  (SPREADSHEET_FORMULA_PREFIX_PATTERN.test(value) ? `'${value}` : value).replace(
    /;(\s*)([=+\-@])/gu,
    ";$1'$2",
  );

/**
 * Encodes one CSV cell for spreadsheet consumption. A leading apostrophe is
 * interpreted as a text marker by spreadsheet applications, so formula-like input
 * remains visible as text instead of being evaluated.
 */
export const escapeSpreadsheetCsvCell = (value: string) => {
  const safeValue = neutralizeSpreadsheetFormula(normalizeCsvCell(value));

  if (CSV_QUOTING_PATTERN.test(safeValue)) {
    return `"${safeValue.replaceAll('"', '""')}"`;
  }

  return safeValue;
};
