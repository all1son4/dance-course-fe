import {
  getAccountingCalendarDateValue,
  getAccountingMonthRange,
  getAccountingMonthValue,
} from "@/lib/accounting-month";
import { DAY_MS } from "@/lib/time";

const shiftCalendarDate = (dateValue: string, days: number) => {
  // A missing part reads as NaN, which is what Date.UTC made of it before.
  const [year = NaN, month = NaN, day = NaN] = dateValue.split("-").map(Number);
  const shifted = new Date(Date.UTC(year, month - 1, day) + days * DAY_MS);

  return shifted.toISOString().slice(0, 10);
};

export type PolishTerminalReminderPeriod = {
  /** Tonight's Europe/Warsaw calendar date: one reminder per date. */
  dateValue: string;
  endUtcIso: string;
  monthValue: string;
  reminderDateValue: string;
  startUtcIso: string;
};

/**
 * Opens the reminder window seven calendar days before the month's last day in
 * Europe/Warsaw and keeps it open through month-end: every night inside it may
 * remind once about the current month. The next month never reminds about the
 * previous one; the admin tile keeps showing those.
 */
export const getScheduledPolishTerminalReminderPeriod = (
  now: Date,
): PolishTerminalReminderPeriod | null => {
  const monthValue = getAccountingMonthValue(now);
  const range = getAccountingMonthRange(monthValue);

  if (!range) {
    return null;
  }

  const lastDayValue = shiftCalendarDate(range.endDateValue, -1);
  const reminderDateValue = shiftCalendarDate(lastDayValue, -7);
  const currentDateValue = getAccountingCalendarDateValue(now);

  if (currentDateValue < reminderDateValue) {
    return null;
  }

  return {
    dateValue: currentDateValue,
    endUtcIso: range.end.toISOString(),
    monthValue,
    reminderDateValue,
    startUtcIso: range.start.toISOString(),
  };
};
