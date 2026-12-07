/**
 * The day `YYYY-MM-DD` (a date column, without a time) as the instant it
 * starts in UTC: format it with `timeZone: "UTC"` to show that same day
 * wherever the user is.
 */
export function startOfDay(day: string): Date {
  return new Date(`${day}T00:00:00Z`);
}

/** Whether `text` is a day as `YYYY-MM-DD`, one that exists. */
export function isCalendarDate(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const day = startOfDay(text);
  return !Number.isNaN(day.getTime()) && day.toISOString().startsWith(text);
}

/** The day `days` after `day` (before, if negative), both `YYYY-MM-DD`. */
export function addDays(day: string, days: number): string {
  const start = startOfDay(day);
  start.setUTCDate(start.getUTCDate() + days);
  return start.toISOString().slice(0, 10);
}

/**
 * The day of `now` in the local time zone, as `YYYY-MM-DD`: the user's in
 * the browser, the server's (UTC on Vercel) on the server.
 */
export function today(now = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** The month `months` after `month` (before, if negative), both `YYYY-MM`. */
export function addMonths(month: string, months: number): string {
  const index = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1;
  const shifted = index + months;
  const pad = (value: number, width: number) =>
    String(value).padStart(width, "0");
  return `${pad(Math.floor(shifted / 12), 4)}-${pad((shifted % 12) + 1, 2)}`;
}
