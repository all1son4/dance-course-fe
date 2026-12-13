import { listClientBase } from "./client-base";
import { erasePerson } from "./person-erasure";

/*
 * The client base's retention (owner decisions 2026-12-12): a client without a
 * purchase is kept 24 months after their own last action, or until the day Anna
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

/** Nightly: erases every client whose day has come. Returns how many went. */
export async function deleteExpiredClients(now = new Date()): Promise<number> {
  const due = (await listClientBase(now)).clients.filter(
    (client) => client.deletesOnIso && Date.parse(client.deletesOnIso) <= now.getTime(),
  );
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
