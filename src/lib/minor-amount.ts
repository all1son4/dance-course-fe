// Compact money rendering for the admin UI, one format on every screen:
// Russian grouping and decimal comma, whole amounts drop the decimals
// ("12 345 PLN"), fractional ones keep two ("349,50 PLN"). The monthly CSV
// report deliberately keeps its own always-two-decimals accounting format.
const wholeFormat = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 });
const fractionalFormat = new Intl.NumberFormat("ru-RU", {
  maximumFractionDigits: 2,
  minimumFractionDigits: 2,
});

export const formatMinorAmount = (amountMinor: number, currency: string) => {
  const major = amountMinor / 100;
  const formattedMajor = Number.isInteger(major)
    ? wholeFormat.format(major)
    : fractionalFormat.format(major);

  return `${formattedMajor} ${currency.toUpperCase()}`;
};

export const formatMinorDelta = (deltaMinor: number, currency: string) =>
  `${deltaMinor > 0 ? "+" : "−"}${formatMinorAmount(Math.abs(deltaMinor), currency)}`;
