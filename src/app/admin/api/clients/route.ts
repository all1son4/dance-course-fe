import { revalidateTag } from "next/cache";

import { listClientBase } from "@/db/client-base";
import {
  addHistoryEntry,
  deleteHistoryEntry,
  editHistoryEntry,
} from "@/db/client-history";
import {
  markClientsDistinct,
  mergeClients,
  unmarkClientsDistinct,
  unmergeClient,
} from "@/db/client-merge";
import { findClientsLike, listSimilarPairs } from "@/db/client-similar";
import {
  addClientByHand,
  addClientMark,
  type ClientToolResult,
  deleteClientMark,
  dismissClientValue,
  keepClientOneMoreYear,
  listClientMarks,
  renameClientMark,
  saveClientNote,
  setClientMark,
  takeClientValue,
  updateClientContacts,
} from "@/db/client-tools";
import { readPersonCard, searchPeople } from "@/db/person-data";
import { erasePerson } from "@/db/person-erasure";
import { parseHistoryEntry } from "@/lib/admin/client-history";
import {
  parseClientContacts,
  parseClientKeepReason,
  parseClientMarkLabel,
  parseClientNote,
} from "@/lib/admin/client-input";
import { parsePersonKey } from "@/lib/admin/person-key";
import { readAdminWrite } from "@/lib/admin/route-guard";
import { jsonErrorNoStore, jsonNoStore } from "@/lib/http-security";
import { logSafeError } from "@/lib/safe-error-log";
import { SIGNUP_FORMS_CACHE_TAG } from "@/lib/signup-forms/public-links";
import { isUuid } from "@/lib/uuid";

export const runtime = "nodejs";

// A note of 4000 Cyrillic letters is 8 KB of UTF-8.
const MAX_BODY_BYTES = 16 * 1024;
const MAX_SEARCH_LENGTH = 120;

type ClientsBody = {
  a?: unknown;
  action?: unknown;
  b?: unknown;
  confirmed?: unknown;
  contacts?: unknown;
  entry?: unknown;
  entryId?: unknown;
  field?: unknown;
  id?: unknown;
  key?: unknown;
  label?: unknown;
  main?: unknown;
  markId?: unknown;
  note?: unknown;
  reason?: unknown;
  on?: unknown;
  other?: unknown;
  query?: unknown;
  value?: unknown;
};

const CHOICE_FIELDS = new Set(["country", "fullName", "instagram", "telegram"]);
const choiceField = (value: unknown) =>
  typeof value === "string" && CHOICE_FIELDS.has(value)
    ? (value as "country" | "fullName" | "instagram" | "telegram")
    : null;

/**
 * The answer to one of the admin's tools: done, or why not (a field error, a taken
 * email).
 */
const errorWith = (errorCode: string, details: object | undefined, status: number) =>
  jsonNoStore({ errorCode, ...(details ? { details } : {}) }, { status });

const toolAnswer = (result: ClientToolResult<object>) =>
  result.ok
    ? jsonNoStore(result)
    : errorWith(result.error, result.details, result.error === "not_found" ? 404 : 422);

/** «Клиенты». Always a POST: an email never ends up in an address or a request log. */
export async function POST(request: Request) {
  const write = await readAdminWrite<ClientsBody>(request, {
    keyPrefix: "admin:clients",
    limit: 60,
    maxBodyBytes: MAX_BODY_BYTES,
  });
  if (write.response) return write.response;
  const { body } = write;

  try {
    if (body.action === "list") {
      return jsonNoStore(await listClientBase());
    }

    if (body.action === "search") {
      const query = typeof body.query === "string" ? body.query : "";
      return jsonNoStore({
        people: await searchPeople(query.slice(0, MAX_SEARCH_LENGTH)),
      });
    }

    if (body.action === "marks") {
      if (typeof body.label === "string" && typeof body.id !== "string") {
        const label = parseClientMarkLabel(body.label);
        return label
          ? toolAnswer(await addClientMark(label))
          : jsonErrorNoStore("mark_label_invalid", { status: 422 });
      }
      if (typeof body.id === "string" && isUuid(body.id)) {
        if (body.label === null) return toolAnswer(await deleteClientMark(body.id));
        const label = parseClientMarkLabel(body.label);
        return label
          ? toolAnswer(await renameClientMark(body.id, label))
          : jsonErrorNoStore("mark_label_invalid", { status: 422 });
      }
      return jsonErrorNoStore("invalid_request_body", { status: 400 });
    }

    if (body.action === "similar") {
      return jsonNoStore(await listSimilarPairs());
    }

    if (body.action === "distinct" || body.action === "merge") {
      const first = parsePersonKey(body.action === "merge" ? body.main : body.a);
      const second = parsePersonKey(body.action === "merge" ? body.other : body.b);
      if (first?.kind !== "customer" || second?.kind !== "customer") {
        return jsonErrorNoStore("invalid_request_body", { status: 400 });
      }
      if (body.action === "merge")
        return toolAnswer(await mergeClients(first.id, second.id));
      return toolAnswer(
        body.on === false
          ? await unmarkClientsDistinct(first.id, second.id)
          : await markClientsDistinct(first.id, second.id),
      );
    }

    if (body.action === "add") {
      const { contacts, errors } = parseClientContacts(body.contacts);
      if (Object.keys(errors).length) return errorWith("fields_invalid", errors, 422);
      // Before the first save the admin sees who may already be this person; the same
      // address is refused by the save itself, with its holder.
      if (body.confirmed !== true) {
        const similar = (
          await findClientsLike({
            emails: contacts.email ? [contacts.email] : [],
            instagram: contacts.instagram,
            name: contacts.fullName,
            telegram: contacts.telegram,
            telegramUserId: null,
          })
        ).filter((client) => !contacts.email || client.email !== contacts.email);
        if (similar.length) return jsonNoStore({ similar });
      }
      return toolAnswer(await addClientByHand(contacts));
    }

    const key = parsePersonKey(body.key);
    if (!key) return jsonErrorNoStore("invalid_request_body", { status: 400 });

    // The client history: the admin's own entries; each one answers with the entry.
    if (
      body.action === "history-add" ||
      body.action === "history-edit" ||
      body.action === "history-delete"
    ) {
      if (key.kind !== "customer") {
        return jsonErrorNoStore("invalid_request_body", { status: 400 });
      }
      const entryId =
        typeof body.entryId === "string" && isUuid(body.entryId) ? body.entryId : null;
      if (body.action === "history-delete") {
        return entryId
          ? toolAnswer(await deleteHistoryEntry(key.id, entryId))
          : jsonErrorNoStore("invalid_request_body", { status: 400 });
      }
      const parsed = parseHistoryEntry(body.entry);
      if (!parsed.ok) return jsonErrorNoStore(parsed.error, { status: 422 });
      if (body.action === "history-add") {
        return toolAnswer(await addHistoryEntry(key.id, parsed.entry));
      }
      return entryId
        ? toolAnswer(await editHistoryEntry(key.id, entryId, parsed.entry))
        : jsonErrorNoStore("invalid_request_body", { status: 400 });
    }

    if (
      body.action === "note" ||
      body.action === "contacts" ||
      body.action === "take" ||
      body.action === "dismiss" ||
      body.action === "mark" ||
      body.action === "keep" ||
      body.action === "unmerge"
    ) {
      if (key.kind !== "customer")
        return jsonErrorNoStore("invalid_request_body", { status: 400 });
      if (body.action === "unmerge") return toolAnswer(await unmergeClient(key.id));
      if (body.action === "keep") {
        const reason = parseClientKeepReason(body.reason);
        return reason
          ? toolAnswer(await keepClientOneMoreYear(key.id, reason))
          : jsonErrorNoStore("keep_reason_required", { status: 422 });
      }
      if (body.action === "note") {
        const note = parseClientNote(body.note);
        return note === undefined
          ? jsonErrorNoStore("text_too_long", { status: 422 })
          : toolAnswer(await saveClientNote(key.id, note ?? ""));
      }
      if (body.action === "contacts") {
        const { contacts, errors } = parseClientContacts(body.contacts);
        return Object.keys(errors).length
          ? errorWith("fields_invalid", errors, 422)
          : toolAnswer(await updateClientContacts(key.id, contacts));
      }
      if (body.action === "dismiss") {
        const field = choiceField(body.field);
        const value = typeof body.value === "string" ? body.value.trim() : "";
        return field && value && value.length <= 200
          ? toolAnswer(await dismissClientValue(key.id, field, value))
          : jsonErrorNoStore("invalid_request_body", { status: 400 });
      }
      if (body.action === "take") {
        const field = choiceField(body.field);
        if (!field || typeof body.value !== "string") {
          return jsonErrorNoStore("invalid_request_body", { status: 400 });
        }
        const { contacts, errors } = parseClientContacts({
          fullName: field === "fullName" ? body.value : "x",
          [field]: body.value,
        });
        const value = contacts[field];
        // Checked like the contacts dialog: a name is not a Telegram handle.
        return !value || errors[field]
          ? jsonErrorNoStore(`${field}_invalid`, { status: 422 })
          : toolAnswer(await takeClientValue(key.id, field, value));
      }
      return typeof body.markId === "string" &&
        isUuid(body.markId) &&
        typeof body.on === "boolean"
        ? toolAnswer(await setClientMark(key.id, body.markId, body.on))
        : jsonErrorNoStore("invalid_request_body", { status: 400 });
    }

    if (body.action === "read") {
      const [person, marks] = await Promise.all([
        readPersonCard(key, String(body.key)),
        listClientMarks(),
      ]);
      return person
        ? jsonNoStore({ marks, person })
        : jsonErrorNoStore("not_found", { status: 404 });
    }

    if (body.action === "erase") {
      const result = await erasePerson(key);
      if (result === "not_found") return jsonErrorNoStore("not_found", { status: 404 });
      if (result === "blocked") return jsonErrorNoStore("blocked", { status: 409 });
      // An erased answer frees its seat in an open round: the site's cards count it.
      revalidateTag(SIGNUP_FORMS_CACHE_TAG, { expire: 0 });
      return jsonNoStore({ status: result });
    }

    return jsonErrorNoStore("invalid_action", { status: 400 });
  } catch (error) {
    logSafeError("Failed to serve the clients section", error);
    return jsonErrorNoStore("clients_failed", { status: 500 });
  }
}
