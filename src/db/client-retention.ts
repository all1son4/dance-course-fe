import { CLIENT_ERASURES_PER_NIGHT } from "@/lib/admin/client-base";

import { listClientBase } from "./client-base";
import { erasePerson } from "./person-erasure";

/*
 * The client base's retention: a client without a
 * purchase is kept 24 months after their own last action, or until the day the admin
 * kept them to. A month before, they show in «Скоро удалятся»; on the day, the
 * nightly run erases them the way a request does, their waitlist rows aside.
 * Buyers are never touched here.
 */

/** Clients the nightly run erases within the month, the earliest first. */
export async function listSoonDeletedClients(now = new Date()) {
  return (await listClientBase(now)).clients
    .filter((client) => client.soon)
    .sort((a, b) => (a.deletesOnIso ?? "").localeCompare(b.deletesOnIso ?? ""));
}

/**
 * Nightly: erases clients whose day has come, the earliest first, at most `limit` a
 * night. Erasing cannot be undone: a mistake that made many look due goes no further
 * than one night's share, and the pulse shows who still waits. Returns how many went.
 */
export async function deleteExpiredClients(
  now = new Date(),
  limit = CLIENT_ERASURES_PER_NIGHT,
): Promise<number> {
  const due = (await listSoonDeletedClients(now))
    .filter(
      (client) => client.deletesOnIso && Date.parse(client.deletesOnIso) <= now.getTime(),
    )
    .slice(0, limit);
  let erased = 0;
  for (const client of due) {
    const id = client.key.replace("customer:", "");
    const result = await erasePerson({ id, kind: "customer" }, now, {
      keepMailingList: true,
    });
    if (result === "erased") erased += 1;
  }
  return erased;
}
