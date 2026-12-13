import { isUuid } from "@/lib/uuid";

/*
 * How «Клиенты» names one person: by their client record, by an email nobody's
 * record holds (a waitlist address), or, where a record has neither (an access
 * given by hand, an answer typed in by hand), by that one record.
 */

export type PersonKey =
  | { kind: "customer"; id: string }
  | { kind: "email"; email: string }
  | { kind: "purchase"; id: string }
  | { kind: "answer"; id: string };

export const parsePersonKey = (value: unknown): PersonKey | null => {
  if (typeof value !== "string" || value.length > 400) return null;
  const separator = value.indexOf(":");
  const kind = value.slice(0, separator);
  const rest = value.slice(separator + 1).trim();

  if (kind === "email") {
    return rest.includes("@") ? { kind, email: rest.toLowerCase() } : null;
  }
  if (kind === "customer" || kind === "purchase" || kind === "answer") {
    return isUuid(rest) ? { kind, id: rest } : null;
  }
  return null;
};

/** The name a purchase keeps once its buyer's data is erased. */
export const ERASED_PERSON_NAME = "Данные стёрты";

/** What the operator types to confirm: the email, or the name of someone without one. */
export const personConfirmationText = (person: { emails: string[]; names: string[] }) =>
  person.emails[0] ?? person.names[0] ?? "стереть";
