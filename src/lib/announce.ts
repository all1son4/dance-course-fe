/*
 * What a screen reader says about form errors.
 *
 * A field's error row is plain text the field points at (aria-describedby), so
 * it is read with the field whenever the focus lands there, and the field says
 * it aloud as it opens or changes (useFieldErrorAnnouncement, next to the common
 * Input): leaving an empty field, typing into one. The rows used to be live
 * regions each, so a send that opened five of them read five alerts at once, on
 * top of the focus moving to the first. A send now keeps its errors quiet and
 * points at the first one instead: the focus moves there, or, where it cannot,
 * that one message is said.
 */

/** Long enough for any screen reader to pick the line up, then it leaves. */
const LINE_LIFETIME_MS = 5000;
/** Two callers asking for the same words in the same moment: said once. */
const REPEAT_WINDOW_MS = 1000;
/** A send's errors reach the page within a frame or two; this is generous. */
const SEND_QUIET_MS = 500;

let region: HTMLElement | null = null;
let lastLine = { at: 0, text: "" };
let quietUntil = 0;

/** The page's one live region; isNew when it has just been put there. */
const liveRegion = () => {
  if (region?.isConnected) return { isNew: false, node: region };
  region = document.createElement("div");
  // aria-live rather than role="alert": a dialog that hides the rest of the
  // page from screen readers leaves [aria-live] nodes visible.
  region.setAttribute("aria-live", "assertive");
  region.style.cssText =
    "position:absolute;width:1px;height:1px;margin:-1px;padding:0;border:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap";
  document.body.append(region);
  return { isNew: true, node: region };
};

/**
 * Puts the region on the page ahead of the first message (fields call it as
 * they appear): Safari does not read a line added in the same moment as its
 * region, and a late line would come after the next field is read.
 */
export const prepareAnnouncements = () => {
  if (typeof document !== "undefined") liveRegion();
};

/** Says the message once, without moving the focus. */
export const announce = (message: string) => {
  if (!message || typeof document === "undefined") return;
  const now = Date.now();
  if (lastLine.text === message && now - lastLine.at < REPEAT_WINDOW_MS) return;
  lastLine = { at: now, text: message };

  const { isNew, node } = liveRegion();
  // Each message is a line of its own, so the same words twice are said twice.
  const line = document.createElement("p");
  line.textContent = message;
  const say = () => {
    node.append(line);
    window.setTimeout(() => line.remove(), LINE_LIFETIME_MS);
  };
  if (isNew) window.setTimeout(say, 100);
  else say();
};

/**
 * A send is about to show every error at once: their fields keep quiet, and
 * the form points at the first one itself (focus, or announce where the focus
 * cannot move). Call it before the errors are rendered.
 */
export const quietFieldErrors = () => {
  quietUntil = Date.now() + SEND_QUIET_MS;
};

export const areFieldErrorsQuiet = () => Date.now() < quietUntil;
