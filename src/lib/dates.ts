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

/** Today in the user's time zone, as `YYYY-MM-DD`. */
export function today(): string {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
