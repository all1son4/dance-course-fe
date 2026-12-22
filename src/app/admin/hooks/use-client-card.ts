import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";

import type { ClientList } from "@/db/client-base";
import type { ClientMark } from "@/db/client-tools";
import type { PersonCard } from "@/db/person-data";
import { type HistoryEntryInput, historyToday } from "@/lib/admin/client-history";

import { adminScroller } from "../components/app-frame";
import { cardInHistory, clientCardHref, readAdminDeepLink } from "../lib/admin-deep-link";
import { type ListMemory, rememberList } from "../lib/client-list-memory";

/*
 * «Клиенты»: which card is open, and how the browser's history and the list's place
 * follow it. A card opened from a list makes its own history entry, so «Назад» and a
 * phone's back swipe close it; the arrows and linked records swap that entry. Back at
 * the list, the last person seen stands where the clicked row stood.
 */

export type CardData = { marks: ClientMark[]; person: PersonCard };

/** A new history entry being typed; the channel stays from one person to the next. */
const freshEntry = (channel: HistoryEntryInput["channel"]): HistoryEntryInput => ({
  channel,
  day: historyToday(),
  text: "",
});

/** How a row looks for the person seen last and for the one whose card is on the way. */
export type RowMarks = { cameBack: boolean; lastSeen: string; loading: string };

/** Where the list stands when it shows next: by a person's row, or at a kept offset. */
type ListPlace =
  { focus: boolean; keys: string[]; top: number | null } | { offset: number };

/** A person's row in the list on screen: the table row or the narrow card, whichever shows. */
const shownRow = (key: string) =>
  [...document.querySelectorAll(`[data-client-key="${CSS.escape(key)}"]`)].find(
    (row) => row.getClientRects().length > 0,
  );

export const useClientCard = ({
  list,
  memory,
  neighbours,
  onOpened,
  read,
}: {
  /** The list on screen: its place comes back once it is there. */
  list: ClientList | null;
  memory: Pick<ListMemory, "lastSeen" | "offset">;
  /** Who stands by the open person in the list, for when it no longer shows them. */
  neighbours: RefObject<string[]>;
  onOpened: (card: CardData) => void;
  /** Reads a card; null when it failed (the caller has said why). */
  read: (key: string) => Promise<CardData | null>;
}) => {
  const [person, setPerson] = useState<PersonCard | null>(null);
  // A card from a link, a reload or «Вперёд» is read before the list shows.
  const [opening, setOpening] = useState(cardInHistory);
  const [loading, setLoading] = useState("");
  const [lastSeen, setLastSeen] = useState(memory.lastSeen);
  const [cameBack, setCameBack] = useState(false);
  const [noteDraft, setNoteDraft] = useState<string | null>(null);
  const [entryDraft, setEntryDraft] = useState(() => freshEntry("instagram"));
  const [leaving, setLeaving] = useState<{ go: () => void; stay?: () => void } | null>(
    null,
  );
  const [announcement, setAnnouncement] = useState("");
  const place = useRef<ListPlace | null>(
    memory.offset ? { offset: memory.offset } : null,
  );
  // The card made its own history entry here, so leaving it goes back through it.
  const pushed = useRef(false);
  // Leaving was already asked about; the «Назад» it makes must not ask again.
  const leaveAsked = useRef(false);
  // Counts the cards asked for: only the latest one opens.
  const turns = useRef(0);
  const personKey = person?.key ?? "";
  const noteDirty =
    noteDraft !== null && noteDraft.trim() !== (person?.client?.note ?? "").trim();
  const entryDirty = entryDraft.text.trim() !== "";
  /** Something typed and not saved: leaving the card asks first. */
  const unsaved = noteDirty || entryDirty;

  /**
   * Opens a card. From a list it makes its own history entry and keeps where the row
   * stood; between cards it swaps the entry; from a link or the history it leaves the
   * history as it is. `say` is read out to a screen reader once the card is there.
   */
  const open = async (key: string, how: "push" | "replace" | "none", say = "") => {
    const top =
      how === "push" ? (shownRow(key)?.getBoundingClientRect().top ?? null) : null;
    setLoading(key);
    const turn = ++turns.current;
    const data = await read(key);
    // Another card was asked for meanwhile: the screen and the address are its own.
    if (turn !== turns.current) return;
    setLoading((current) => (current === key ? "" : current));
    setOpening("");
    if (!data) {
      // The entry the history or a link brought names a card that is gone: it names
      // what is on screen instead, the card still open or the list.
      if (how === "none")
        window.history.replaceState(
          person ? { clientCard: person.key } : null,
          "",
          person ? clientCardHref(person.key) : "?view=clients",
        );
      return;
    }
    // A joined record opens the person it was joined to, and the address says so.
    const own = data.person.key;
    if (how === "push") {
      place.current = { focus: true, keys: [key], top };
      // The list's place is put back below. The browser's own restore would land on the
      // row the card was opened from, not the last one seen, and Safari decides only
      // after the return, so it stays off.
      window.history.scrollRestoration = "manual";
      window.history.pushState({ clientCard: own }, "", clientCardHref(own));
      pushed.current = true;
    }
    if (how === "replace" || (how === "none" && own !== key)) {
      window.history.replaceState({ clientCard: own }, "", clientCardHref(own));
    }
    onOpened(data);
    setPerson(data.person);
    setLastSeen(own);
    setCameBack(false);
    setNoteDraft(null);
    setEntryDraft((current) => freshEntry(current.channel));
    setAnnouncement(say);
  };

  /** Back at the list, where the last person seen stands in place of the clicked row. */
  const closeCard = () => {
    const from = place.current;
    place.current = {
      focus: true,
      keys: [
        personKey,
        ...neighbours.current,
        ...(from && "keys" in from ? from.keys : []),
      ],
      top: from && "top" in from ? from.top : null,
    };
    pushed.current = false;
    setPerson(null);
    setCameBack(true);
    setNoteDraft(null);
    setEntryDraft((current) => freshEntry(current.channel));
    setAnnouncement("");
  };

  /** A typed note or entry that is not saved yet: leaving the card asks first. */
  const leaveCardThen = (go: () => void, stay?: () => void) => {
    if (unsaved) setLeaving({ go, stay });
    else go();
  };

  /** Back through the card's own history entry when it made one; asks nothing. */
  const leave = () => {
    if (pushed.current) {
      leaveAsked.current = true;
      window.history.back();
    } else {
      window.history.replaceState(null, "", "?view=clients");
      closeCard();
    }
  };

  // The browser's «Назад» and «Вперёд», and a phone's back swipe, move between the list
  // and the cards it opened.
  const onHistory = useRef(() => {});
  useLayoutEffect(() => {
    onHistory.current = () => {
      // «Назад» into another section is the page's to follow.
      if (
        readAdminDeepLink(new URLSearchParams(window.location.search)).view !== "clients"
      )
        return;
      const key = cardInHistory();
      if (key === personKey) return;
      const go = () => (key ? void open(key, "none") : closeCard());
      const asked = leaveAsked.current;
      leaveAsked.current = false;
      if (asked || !personKey) {
        go();
        return;
      }
      // The browser has already left the card: staying puts its entry back.
      leaveCardThen(go, () => {
        window.history.pushState(
          { clientCard: personKey },
          "",
          clientCardHref(personKey),
        );
        pushed.current = true;
      });
    };
  });
  useEffect(() => {
    const follow = () => onHistory.current();
    window.addEventListener("popstate", follow);
    return () => {
      window.removeEventListener("popstate", follow);
      // A card still on the way must not touch the address of the section shown next.
      turns.current += 1;
    };
  }, []);

  useEffect(() => {
    if (opening) void open(opening, "none");
    // Once, for the card the address or the history entry held at the start.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A card opens at its top.
  useLayoutEffect(() => {
    if (personKey) adminScroller().scrollTop = 0;
  }, [personKey]);

  // The list comes back where it was: by the last person seen, whose name takes the
  // keyboard focus again (its ring shows only for the keyboard), or at the kept offset.
  useLayoutEffect(() => {
    const at = place.current;
    if (personKey || opening || !list || !at) return;
    place.current = null;
    const scroller = adminScroller();
    if ("offset" in at) {
      scroller.scrollTop = at.offset;
      return;
    }
    const row = at.keys.map(shownRow).find(Boolean);
    if (!row) {
      scroller.scrollTop = 0;
      return;
    }
    if (at.top === null) row.scrollIntoView({ block: "center" });
    else scroller.scrollTop += row.getBoundingClientRect().top - at.top;
    if (at.focus)
      row
        .querySelector<HTMLElement>('a[href^="?view=clients"]')
        ?.focus({ preventScroll: true });
  }, [personKey, opening, list]);

  // The last person and the list's offset are kept for a later visit or a reload.
  useEffect(() => rememberList({ lastSeen }), [lastSeen]);
  useEffect(() => {
    if (personKey || opening || !list) return;
    const scroller = adminScroller();
    const target = scroller === document.scrollingElement ? window : scroller;
    let timer = 0;
    const keep = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => rememberList({ offset: scroller.scrollTop }), 150);
    };
    target.addEventListener("scroll", keep, { passive: true });
    return () => {
      window.clearTimeout(timer);
      target.removeEventListener("scroll", keep);
    };
  }, [personKey, opening, list]);

  return {
    announcement,
    /** «К списку». */
    back: () => leaveCardThen(leave),
    /** Leaves without asking, as after erasing the person. */
    leave,
    leaving: leaving !== null,
    entryDirty,
    entryDraft,
    noteDirty,
    noteDraft,
    unsaved,
    opening,
    /** From a card: the arrows, a linked record or a hint; a typed note asks first. */
    openFromCard: (key: string, say = "") =>
      leaveCardThen(() => void open(key, "replace", say)),
    openFromList: (key: string) => void open(key, "push"),
    /** From wherever the admin is now: the list or a card. */
    openHere: (key: string) => void open(key, person ? "replace" : "push"),
    person,
    personKey,
    /** The question about the note: go on as asked, with the note saved or not. */
    proceed: () => {
      const go = leaving?.go;
      setLeaving(null);
      go?.();
    },
    discard: () => {
      const go = leaving?.go;
      setLeaving(null);
      setNoteDraft(null);
      setEntryDraft((current) => freshEntry(current.channel));
      go?.();
    },
    rowState: { cameBack, lastSeen, loading } satisfies RowMarks,
    setEntryDraft,
    setNoteDraft,
    setPerson,
    stay: () => {
      leaving?.stay?.();
      setLeaving(null);
    },
    loading,
  };
};
