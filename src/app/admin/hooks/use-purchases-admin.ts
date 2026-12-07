import { useCallback, useEffect, useRef, useState } from "react";

import { ADMIN_API_ENDPOINTS, RATE_LIMITED_STATUS_TEXT } from "../lib/admin.constants";
import type {
  AdminProductBreakdownEntry,
  AdminPurchaseEntry,
  AdminPurchasesPreviousSummary,
  AdminPurchasesResponse,
  AdminPurchasesSummary,
  MonthlySalesReportResponse,
  PolishTerminalUpdateResponse,
  ResendPurchaseEmailResponse,
  SelectOption,
  StatusMessage,
} from "../lib/admin.types";
import { requestAdminJson } from "../lib/admin-request";

type UsePurchasesAdminOptions = {
  /** Search seeded from the `?q=` deep link the purchase alert links to. */
  initialSearch?: string;
  isActive: boolean;
  isAuthorized: boolean;
  onUnauthorized: () => void;
};

// One server response = one state slot, so a deauth reset cannot forget a
// fragment and leak the previous session's data.
type PurchasesOverview = {
  months: SelectOption[];
  previousSummary: AdminPurchasesPreviousSummary | null;
  products: AdminProductBreakdownEntry[];
  purchases: AdminPurchaseEntry[];
  summary: AdminPurchasesSummary | null;
};

const INVALID_REPORT_MONTH_STATUS_TEXT = "Такого месяца нет в списке. Обнови страницу.";
const SEND_REPORT_FALLBACK_ERROR_TEXT =
  "Отчёт не отправился. Попробуй ещё раз, а если повторится, напиши разработчику.";

const LOAD_ERROR_MESSAGES: Record<string, string> = {
  network_error:
    "Покупки не загрузились: нет связи. Проверь интернет и нажми «Обновить».",
};

const RESEND_EMAIL_ERROR_MESSAGES: Record<string, string> = {
  network_error: "Письмо не отправлено: нет связи. Проверь интернет и повтори.",
  purchase_not_succeeded:
    "Эта оплата не завершилась успехом, поэтому письмо не отправляется.",
  rate_limited: RATE_LIMITED_STATUS_TEXT,
  succeeded_event_missing:
    "Это старая продажа, до переезда сайта: письмо для неё автоматически не собрать. Напиши покупателю со своей почты.",
};

const SEND_REPORT_ERROR_MESSAGES: Record<string, string> = {
  future_monthly_sales_report_month: INVALID_REPORT_MONTH_STATUS_TEXT,
  invalid_monthly_sales_report_month: INVALID_REPORT_MONTH_STATUS_TEXT,
  monthly_sales_report_stripe_data_incomplete:
    "Отчёт пока не собрать: Stripe ещё не прислал комиссию по части продаж. Попробуй позже.",
  network_error: SEND_REPORT_FALLBACK_ERROR_TEXT,
};

const DOWNLOAD_REPORT_ERROR_MESSAGES: Record<string, string> = {
  future_monthly_sales_report_month: INVALID_REPORT_MONTH_STATUS_TEXT,
  invalid_monthly_sales_report_month: INVALID_REPORT_MONTH_STATUS_TEXT,
  monthly_sales_report_stripe_data_incomplete:
    "Файл отчёта пока не собрать: Stripe ещё не прислал комиссию по части продаж. Попробуй позже.",
};

const TERMINAL_UPDATE_ERROR_MESSAGES: Record<string, string> = {
  network_error: "Отметка не сохранилась: нет связи. Повтори.",
  polish_sale_not_eligible:
    "Эта запись больше не является успешной продажей из Польши. Обнови список.",
  rate_limited: RATE_LIMITED_STATUS_TEXT,
};

export const usePurchasesAdmin = ({
  initialSearch = "",
  isActive,
  isAuthorized,
  onUnauthorized,
}: UsePurchasesAdminOptions) => {
  const seededSearch = initialSearch.trim();
  const [isLoading, setIsLoading] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  // The last load failed: the screen says so instead of showing «no data».
  const [failed, setFailed] = useState(false);
  const [overview, setOverview] = useState<PurchasesOverview | null>(null);
  const [monthValue, setMonthValue] = useState("");
  const [searchInput, setSearchInput] = useState(seededSearch);
  const [appliedSearch, setAppliedSearch] = useState(seededSearch);
  const [status, setStatus] = useState<StatusMessage>(null);
  const [resendingPaymentIntentId, setResendingPaymentIntentId] = useState("");
  const [updatingTerminalPaymentIntentId, setUpdatingTerminalPaymentIntentId] =
    useState("");
  const [isSendingReport, setIsSendingReport] = useState(false);
  const [isDownloadingReport, setIsDownloadingReport] = useState(false);
  const [reportStatus, setReportStatus] = useState<StatusMessage>(null);
  const loadSequenceRef = useRef(0);

  const load = useCallback(
    async ({ month, search }: { month?: string; search?: string } = {}) => {
      // Responses may resolve out of order on slow networks; only the latest
      // request is allowed to write state.
      const loadSequence = ++loadSequenceRef.current;

      setIsLoading(true);

      const searchParams = new URLSearchParams();

      if (month) {
        searchParams.set("month", month);
      }

      if (search) {
        searchParams.set("search", search);
      }

      const query = searchParams.toString();
      const endpoint = query
        ? `${ADMIN_API_ENDPOINTS.purchases}?${query}`
        : ADMIN_API_ENDPOINTS.purchases;

      const result = await requestAdminJson<AdminPurchasesResponse>(endpoint);

      if (loadSequence !== loadSequenceRef.current) {
        return;
      }

      if (result.unauthorized) {
        onUnauthorized();
      } else if (!result.ok) {
        setFailed(true);
        setStatus({
          text: LOAD_ERROR_MESSAGES[result.errorCode] ?? "Не удалось загрузить покупки.",
          tone: "error",
        });
      } else {
        setFailed(false);
        const { months, previousSummary, products, purchases, summary } = result.data;

        setOverview({
          months: Array.isArray(months) ? months : [],
          previousSummary: previousSummary ?? null,
          products: Array.isArray(products) ? products : [],
          purchases: Array.isArray(purchases) ? purchases : [],
          summary: summary ?? null,
        });
        setMonthValue(summary?.monthValue ?? month ?? "");
        setStatus(null);
      }

      setHasLoaded(true);
      setIsLoading(false);
    },
    [onUnauthorized],
  );

  const selectMonth = useCallback(
    async (value: string) => {
      setMonthValue(value);
      setReportStatus(null);
      await load({ month: value, search: appliedSearch });
    },
    [appliedSearch, load],
  );

  const submitSearch = useCallback(async () => {
    const normalizedSearch = searchInput.trim();

    setAppliedSearch(normalizedSearch);
    await load({ month: monthValue, search: normalizedSearch });
  }, [load, monthValue, searchInput]);

  // The top-bar search and "Покупка" buttons elsewhere: same lookup as the
  // purchase alert's deep link, across all months.
  const searchFor = useCallback(
    async (query: string) => {
      const normalizedSearch = query.trim();

      setSearchInput(normalizedSearch);
      setAppliedSearch(normalizedSearch);
      await load({ search: normalizedSearch });
    },
    [load],
  );

  const clearSearch = useCallback(async () => {
    setSearchInput("");

    if (!appliedSearch) {
      return;
    }

    setAppliedSearch("");
    await load({ month: monthValue });
  }, [appliedSearch, load, monthValue]);

  const refresh = useCallback(async () => {
    await load({ month: monthValue, search: appliedSearch });
  }, [appliedSearch, load, monthValue]);

  const resendEmail = useCallback(
    async (paymentIntentId: string) => {
      if (!paymentIntentId || resendingPaymentIntentId) {
        return;
      }

      setResendingPaymentIntentId(paymentIntentId);
      setStatus({
        text: "Отправляю письмо о покупке ещё раз…",
        tone: "progress",
      });

      const result = await requestAdminJson<ResendPurchaseEmailResponse>(
        ADMIN_API_ENDPOINTS.purchasesResendEmail,
        {
          body: { paymentIntentId },
          method: "POST",
        },
      );

      if (result.unauthorized) {
        onUnauthorized();
        setStatus(null);
      } else if (!result.ok) {
        setStatus({
          text:
            RESEND_EMAIL_ERROR_MESSAGES[result.errorCode] ??
            "Письмо не отправилось. Попробуй ещё раз.",
          tone: "error",
        });
      } else {
        setStatus(
          result.data.status === "sent"
            ? {
                text: "Письмо о покупке отправлено повторно вместе с инвойсом.",
                tone: "success",
              }
            : {
                text: "Письмо пропущено: для этой покупки отправка не требуется.",
                tone: "info",
              },
        );
      }

      setResendingPaymentIntentId("");
    },
    [onUnauthorized, resendingPaymentIntentId],
  );

  const setTerminalRecorded = useCallback(
    async (purchase: AdminPurchaseEntry, terminalRecorded: boolean) => {
      if (
        !purchase.isPolish ||
        purchase.outcome !== "succeeded" ||
        updatingTerminalPaymentIntentId
      ) {
        return;
      }

      setUpdatingTerminalPaymentIntentId(purchase.paymentIntentId);
      setStatus(null);

      const result = await requestAdminJson<PolishTerminalUpdateResponse>(
        ADMIN_API_ENDPOINTS.purchases,
        {
          body: {
            paymentIntentId: purchase.paymentIntentId,
            terminalRecorded,
          },
          method: "PATCH",
        },
      );

      if (result.unauthorized) {
        onUnauthorized();
      } else if (!result.ok) {
        setStatus({
          text:
            TERMINAL_UPDATE_ERROR_MESSAGES[result.errorCode] ??
            "Не удалось сохранить отметку о кассе.",
          tone: "error",
        });
      } else {
        const terminalRecordedAtIso = result.data.terminalRecordedAtIso ?? "";

        setOverview((currentOverview) =>
          currentOverview
            ? {
                ...currentOverview,
                purchases: currentOverview.purchases.map((entry) =>
                  entry.paymentIntentId === purchase.paymentIntentId
                    ? { ...entry, terminalRecordedAtIso }
                    : entry,
                ),
              }
            : currentOverview,
        );
        setStatus({
          text: terminalRecorded
            ? "Отмечено: внесено в кассу."
            : "Отметка снята. Продажа снова попадёт в напоминание о кассе.",
          tone: terminalRecorded ? "success" : "info",
        });
      }

      setUpdatingTerminalPaymentIntentId("");
    },
    [onUnauthorized, updatingTerminalPaymentIntentId],
  );

  const sendReport = useCallback(async () => {
    if (!monthValue || isSendingReport) {
      return;
    }

    setIsSendingReport(true);
    setReportStatus({
      text: "Собираю и отправляю отчёт…",
      tone: "progress",
    });

    const result = await requestAdminJson<MonthlySalesReportResponse>(
      ADMIN_API_ENDPOINTS.monthlySalesReport,
      {
        body: { reportMonth: monthValue },
        method: "POST",
      },
    );

    if (result.unauthorized) {
      onUnauthorized();
      setReportStatus(null);
    } else if (!result.ok) {
      setReportStatus({
        text:
          SEND_REPORT_ERROR_MESSAGES[result.errorCode] ?? SEND_REPORT_FALLBACK_ERROR_TEXT,
        tone: "error",
      });
    } else {
      const {
        deliveredTo,
        rowCount,
        skippedReason,
        status: reportResultStatus,
      } = result.data;

      setReportStatus(
        reportResultStatus === "skipped" && skippedReason === "empty"
          ? {
              text: "За выбранный период продаж нет, письмо не отправлено.",
              tone: "info",
            }
          : {
              text: `Отчёт отправлен на ${deliveredTo || "почту для ответов"}. Продаж: ${rowCount ?? 0}.`,
              tone: "success",
            },
      );
    }

    setIsSendingReport(false);
  }, [isSendingReport, monthValue, onUnauthorized]);

  const downloadReport = useCallback(async () => {
    if (!monthValue || isDownloadingReport) {
      return;
    }

    setIsDownloadingReport(true);
    setReportStatus(null);

    try {
      const response = await fetch(
        `${ADMIN_API_ENDPOINTS.monthlySalesReportDownload}?month=${encodeURIComponent(monthValue)}`,
        {
          method: "GET",
          cache: "no-store",
        },
      );

      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as {
          errorCode?: string;
        };

        if (data.errorCode === "unauthorized") {
          onUnauthorized();
          return;
        }

        setReportStatus({
          text:
            DOWNLOAD_REPORT_ERROR_MESSAGES[data.errorCode ?? ""] ??
            "Не удалось скачать отчёт. Попробуй снова.",
          tone: "error",
        });
        return;
      }

      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");

      anchor.href = objectUrl;
      anchor.download = `monthly-sales-report-${monthValue}.csv`;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(objectUrl);
      setReportStatus({
        text: "Отчёт скачивается.",
        tone: "success",
      });
    } catch {
      setReportStatus({
        text: "Отчёт не скачался: нет связи. Проверь интернет и повтори.",
        tone: "error",
      });
    } finally {
      setIsDownloadingReport(false);
    }
  }, [isDownloadingReport, monthValue, onUnauthorized]);

  useEffect(() => {
    if (!isAuthorized) {
      loadSequenceRef.current += 1;
      setHasLoaded(false);
      setIsLoading(false);
      setOverview(null);
      setMonthValue("");
      setSearchInput(seededSearch);
      setAppliedSearch(seededSearch);
      setStatus(null);
      setResendingPaymentIntentId("");
      setUpdatingTerminalPaymentIntentId("");
      setIsSendingReport(false);
      setIsDownloadingReport(false);
      setReportStatus(null);
      return;
    }

    if (!isActive || hasLoaded || isLoading) {
      return;
    }

    void load({ search: appliedSearch });
  }, [appliedSearch, hasLoaded, isActive, isAuthorized, isLoading, load, seededSearch]);

  return {
    appliedSearch,
    clearSearch,
    downloadReport,
    failed,
    isDownloadingReport,
    isLoading,
    isSendingReport,
    monthValue,
    months: overview?.months ?? [],
    previousSummary: overview?.previousSummary ?? null,
    products: overview?.products ?? [],
    purchases: overview?.purchases ?? [],
    refresh,
    reportStatus,
    resendEmail,
    resendingPaymentIntentId,
    searchFor,
    searchInput,
    selectMonth,
    sendReport,
    setTerminalRecorded,
    setSearchInput,
    status,
    submitSearch,
    summary: overview?.summary ?? null,
    updatingTerminalPaymentIntentId,
  };
};
