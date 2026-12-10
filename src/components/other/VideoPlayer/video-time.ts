/** Seconds as the player shows them: "0:07", "1:12", "12:03". */
export const formatVideoTime = (seconds: number): string => {
  const whole = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  const minutes = Math.floor(whole / 60);
  return `${minutes}:${String(whole % 60).padStart(2, "0")}`;
};

/** An ISO 8601 running time ("PT1M12S", as in PAGE_VIDEOS) in seconds, or null. */
export const parseIsoDuration = (value: string | undefined): number | null => {
  const match = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/u.exec(value ?? "");
  if (!match || !(match[1] || match[2] || match[3])) return null;
  const [, hours = "0", minutes = "0", secs = "0"] = match;
  return Number(hours) * 3600 + Number(minutes) * 60 + Number(secs);
};
