/**
 * The winter holiday look — one place to turn it on and off.
 *
 * While it runs, the root layout marks <html> with `data-festive`, and every holiday
 * detail hangs on that mark (src/styles/mixins/festive.ts, the block in globals.css).
 * Without the mark the site looks as it always does.
 *
 * The root layout already runs for every request (the language comes from a cookie),
 * so the date is read there and no page becomes dynamic because of it.
 */

/** Master switch. False ends the holiday look at once, whatever the date says. */
export const FESTIVE_ENABLED = true;

/** Exclusive: the last moment is 31.01.2027 23:59:59 in Warsaw. It starts with the release. */
export const FESTIVE_ENDS_AT = new Date("2027-02-01T00:00:00+01:00");

export const isFestive = (now: Date = new Date()) =>
  FESTIVE_ENABLED && now.getTime() < FESTIVE_ENDS_AT.getTime();
