import { useEffect, useLayoutEffect, useRef } from "react";

import { adminScroller } from "../components/app-frame";
import type { AdminFeatureId } from "../lib/admin.types";
import { readAdminDeepLink } from "../lib/admin-deep-link";

/*
 * Links between sections: a person's name to their card, a card's purchase to
 * «Покупки». Each makes its own browser history entry, so «Назад» and a phone's back
 * swipe return to the section and the place the link was in. The menu does not: it
 * only renames the entry it is on.
 */

export const useSectionJumps = ({
  activeId,
  leaveThen,
  onShow,
  unsaved,
}: {
  activeId: AdminFeatureId;
  /** Asks about unsaved edits first; `stay` runs when the admin chooses to stay. */
  leaveThen: (go: () => void, stay?: () => void) => void;
  onShow: (id: AdminFeatureId) => void;
  /** Truthy while something typed is not saved. */
  unsaved: unknown;
}) => {
  const top = useRef<number | null>(null);
  // Nothing moves the address while something is unsaved, so it names the place to stay.
  const unsavedAt = useRef("");
  useEffect(() => {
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
        window.history.replaceState(state, "", href);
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
