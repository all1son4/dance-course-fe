import { revalidateTag } from "next/cache";

import { listClientBase } from "@/db/client-base";
import { readPersonCard, searchPeople } from "@/db/person-data";
import { erasePerson } from "@/db/person-erasure";
import { parsePersonKey } from "@/lib/admin/person-key";
import { readAdminWrite } from "@/lib/admin/route-guard";
import { jsonErrorNoStore, jsonNoStore } from "@/lib/http-security";
import { logSafeError } from "@/lib/safe-error-log";
import { SIGNUP_FORMS_CACHE_TAG } from "@/lib/signup-forms/public-links";

export const runtime = "nodejs";

const MAX_BODY_BYTES = 4 * 1024;
const MAX_SEARCH_LENGTH = 120;

type ClientsBody = { action?: unknown; key?: unknown; query?: unknown };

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

    const key = parsePersonKey(body.key);
    if (!key) return jsonErrorNoStore("invalid_request_body", { status: 400 });

    if (body.action === "read") {
      const person = await readPersonCard(key, String(body.key));
      return person
        ? jsonNoStore({ person })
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
