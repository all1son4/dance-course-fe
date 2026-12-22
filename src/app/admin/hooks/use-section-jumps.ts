import { useEffect, useLayoutEffect, useRef } from "react";

import { adminScroller } from "../components/app-frame";
import type { AdminFeatureId } from "../lib/admin.types";
import { readAdminDeepLink } from "../lib/admin-deep-link";

/*
 * Links between sections: a person's name to their card, a card's purchase to
 * «Покупки». Each makes its own browser history entry, so «Назад» and a phone's back
 * swipe return to the section and the place the link was in. The menu does not: it
 * only renames the entry it is on.
 *
 * A jump inside the section on screen (the top bar's search) starts the section over at
 * the new address. «Клиенты» follow «Назад» between their own cards, so there it makes
 * an entry too; the other sections do not, and keep the one they are on.
 */

export const useSectionJumps = ({
  activeId,
  leaveThen,
  onShow,
  onShowAgain,
  unsaved,
}: {
  activeId: AdminFeatureId;
  /** Asks about unsaved edits first; `stay` runs when the admin chooses to stay. */
  leaveThen: (go: () => void, stay?: () => void) => void;
  onShow: (id: AdminFeatureId) => void;
  /** The section on screen has a new address to read. */
  onShowAgain: () => void;
  /** Truthy while something typed is not saved. */
  unsaved: unknown;
}) => {
  const top = useRef<number | null>(null);
  // Nothing moves the address while something is unsaved, so it names the place to stay.
  const unsavedAt = useRef("");
  useLayoutEffect(() => {
    if (unsaved) unsavedAt.current = window.location.search;
  }, [unsaved]);

  const jump = (
    id: AdminFeatureId,
    href: string,
    {
      backTo,
      before,
      state = null,
    }: { backTo?: string; before?: () => void; state?: unknown } = {},
  ) =>
    leaveThen(() => {
      before?.();
      if (id === activeId) {
        if (id === "clients") window.history.pushState(state, "", href);
        else window.history.replaceState(state, "", href);
        adminScroller().scrollTop = 0;
        onShowAgain();
        return;
      }
      window.history.scrollRestoration = "manual";
      window.history.replaceState(
        { ...window.history.state, sectionTop: adminScroller().scrollTop },
        "",
        backTo ?? window.location.search,
      );
      window.history.pushState(state, "", href);
      top.current = 0;
      onShow(id);
    });

  const onHistory = useRef(() => {});
  useLayoutEffect(() => {
    onHistory.current = () => {
      const { view } = readAdminDeepLink(new URLSearchParams(window.location.search));
      const id = view || "overview";
      if (id === activeId) return;
      const state = window.history.state as { sectionTop?: unknown } | null;
      const kept = typeof state?.sectionTop === "number" ? state.sectionTop : 0;
      leaveThen(
        () => {
          top.current = kept;
          onShow(id);
        },
        // The browser has already moved: staying puts the entry back.
        () => window.history.pushState(null, "", unsavedAt.current),
      );
    };
  });
  useEffect(() => {
    const follow = () => onHistory.current();
    window.addEventListener("popstate", follow);
    return () => window.removeEventListener("popstate", follow);
  }, []);

  useLayoutEffect(() => {
    if (top.current === null) return;
    adminScroller().scrollTop = top.current;
    top.current = null;
  }, [activeId]);

  return jump;
};
