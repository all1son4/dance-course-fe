import { readAdminWrite } from "@/lib/admin/route-guard";
import { jsonErrorNoStore, jsonNoStore } from "@/lib/http-security";
import {
  generateAndDeliverMonthlySalesReport,
  toMonthlySalesReportDeliveryResponse,
} from "@/lib/monthly-sales-report";
import { logSafeError } from "@/lib/safe-error-log";

export const runtime = "nodejs";
const MAX_REPORT_BODY_BYTES = 2 * 1024;

type MonthlySalesReportRequestBody = {
  reportMonth?: unknown;
};

export async function POST(request: Request) {
  const write = await readAdminWrite<MonthlySalesReportRequestBody>(request, {
    keyPrefix: "admin:monthly-sales-report:send",
    limit: 10,
    maxBodyBytes: MAX_REPORT_BODY_BYTES,
  });
  if (write.response) return write.response;
  const { body } = write;

  try {
    const reportMonth =
      typeof body?.reportMonth === "string" ? body.reportMonth.trim() : undefined;
    const result = await generateAndDeliverMonthlySalesReport({
      force: true,
      referenceDate: new Date(),
      reportMonth,
    });

    return jsonNoStore(toMonthlySalesReportDeliveryResponse(result));
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message === "invalid_monthly_sales_report_month" ||
        error.message === "future_monthly_sales_report_month" ||
        error.message === "monthly_sales_report_stripe_data_incomplete")
    ) {
      return jsonNoStore(
        {
          errorCode: error.message,
        },
        {
          status:
            error.message === "monthly_sales_report_stripe_data_incomplete" ? 409 : 400,
        },
      );
    }

    logSafeError("Failed to generate monthly sales report from admin", error);

    return jsonErrorNoStore("monthly_sales_report_failed", { status: 500 });
  }
}
