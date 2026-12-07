const TIME_ZONE = "Europe/Warsaw";

const warsawTime = (value: Date) =>
  new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    hourCycle: "h23",
    minute: "2-digit",
    timeZone: TIME_ZONE,
  }).format(value);

const dayOnly = (value: Date, locale: string) =>
  new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "long",
    timeZone: TIME_ZONE,
  }).format(value);

/**
 * The round's end as the form's plate shows it, in Warsaw time: «10 декабря в
 * 20:00». An end at 23:59 or at midnight means «through that day», so it shows
 * the day alone; for midnight that is the day before, the last one to sign up.
 */
/** Whether the plate shows a time (and so a time zone), or the last day alone. */
export const signupClosesAtShowsTime = (closesAt: Date) => {
  const time = warsawTime(closesAt);
  return time !== "00:00" && time !== "23:59";
};

export const formatSignupClosesAt = (closesAt: Date, locale: string) => {
  const time = warsawTime(closesAt);
  if (time === "00:00") return dayOnly(new Date(closesAt.getTime() - 60_000), locale);
  if (time === "23:59") return dayOnly(closesAt, locale);
  return new Intl.DateTimeFormat(locale, {
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    month: "long",
    timeZone: TIME_ZONE,
  }).format(closesAt);
};
