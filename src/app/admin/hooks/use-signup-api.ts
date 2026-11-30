import { useCallback } from "react";

import { requestAdminJson } from "../lib/admin-request";
import { signupErrorText } from "../lib/signup-forms";
import { useToast } from "../ui/feedback";

type Options = { body?: unknown; method?: "DELETE" | "GET" | "PATCH" | "POST" };

/**
 * The «Формы записи» screens' one way to call the API: a lost session sends the
 * admin back to the login, and results are toasts (errors inside a dialog are the
 * dialog's own, so the caller decides whether to `fail`).
 */
export const useSignupApi = (onUnauthorized: () => void) => {
  const toast = useToast();

  const call = useCallback(
    async <T>(endpoint: string, options: Options = {}) => {
      const result = await requestAdminJson<
        T & { details?: Record<string, number | string | null>; errorCode?: string }
      >(endpoint, options);
      if (result.unauthorized) onUnauthorized();
      return result;
    },
    [onUnauthorized],
  );

  const done = useCallback((title: string) => toast({ tone: "success", title }), [toast]);

  const fail = useCallback(
    (code: string, fallback?: string) =>
      toast({ tone: "danger", title: signupErrorText(code, fallback) }),
    [toast],
  );

  return { call, done, fail };
};
