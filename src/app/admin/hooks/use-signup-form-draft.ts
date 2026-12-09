import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { type Draft, draftOf, type Loaded } from "../lib/signup-form-editor";
import { signupFormEndpoint } from "../lib/signup-forms";
import { useSignupApi } from "./use-signup-api";

/**
 * The form a card shows and the draft being edited: loaded on arrival, compared
 * for unsaved edits (the page is told, and closing the tab asks first). Only a
 * first load that fails shows as `failed`.
 */
export const useSignupFormDraft = ({
  formId,
  onDirtyChange,
  onUnauthorized,
}: {
  formId: string;
  onDirtyChange: (dirty: boolean) => void;
  onUnauthorized: () => void;
}) => {
  const { call, fail } = useSignupApi(onUnauthorized);
  const [data, setData] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);

  /**
   * Reads the form again. After a question or a mark, which save on their own,
   * the texts being edited stay as they are: only a save or a round action
   * brings the draft back to what is stored. `sent` is the draft a save sent:
   * whatever was typed while it was on its way stays (and shows as unsaved).
   */
  const everLoaded = useRef(false);
  const load = useCallback(
    async ({ keepDraft = false, sent }: { keepDraft?: boolean; sent?: Draft } = {}) => {
      const result = await call<Partial<Loaded>>(signupFormEndpoint(formId));
      if (result.unauthorized) return;
      if (!result.ok || !result.data.form || !result.data.bindings) {
        // A refresh after an action that fails keeps the editor and the draft.
        if (everLoaded.current) {
          fail(result.ok ? "signup_forms_unavailable" : result.errorCode);
        } else {
          setFailed(true);
        }
        return;
      }
      const loaded = result.data as Loaded;
      everLoaded.current = true;
      setFailed(false);
      setData(loaded);
      setDraft((current) =>
        current && (keepDraft || (sent && current !== sent))
          ? current
          : draftOf(loaded.form),
      );
    },
    [call, fail, formId],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const form = data?.form ?? null;
  const dirty = useMemo(
    () =>
      Boolean(form && draft && JSON.stringify(draftOf(form)) !== JSON.stringify(draft)),
    [draft, form],
  );

  useEffect(() => {
    onDirtyChange(dirty);
    if (!dirty) return;
    // Closing or reloading the tab with unsaved edits asks first.
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, onDirtyChange]);

  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);

  return { data, dirty, draft, failed, form, load, setDraft, setFailed };
};
