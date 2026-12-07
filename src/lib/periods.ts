import { addDays, addMonths, isCalendarDate } from "./dates";

/** The days a report covers, both included, as `YYYY-MM-DD`. */
export type Period = { from: string; to: string };

/** The periods the Finances reports offer. */
export const periodChoices = ["month", "year", "custom"] as const;

export type PeriodChoice = (typeof periodChoices)[number];

/** A period, with which of the choices it is. */
export type ResolvedPeriod = Period & { choice: PeriodChoice };

/** The period chosen, as the URL holds it (blank when not there). */
export type PeriodSearchParams = { period: string; from: string; to: string };

/**
 * The period `params` choose, on the day `today` (`YYYY-MM-DD`): this
 * month, this year, or a custom range of days. A range given back to front
 * is turned round; one missing a day, or with one that isn't a day, is
 * this month, as is a choice that isn't one.
 */
export function resolvePeriod(
  params: PeriodSearchParams,
  today: string,
): ResolvedPeriod {
  const year = today.slice(0, 4);
  if (params.period === "year") {
    return { choice: "year", from: `${year}-01-01`, to: `${year}-12-31` };
  }
  const { from, to } = params;
  if (
    params.period === "custom" &&
    isCalendarDate(from) &&
    isCalendarDate(to)
  ) {
    return from <= to
      ? { choice: "custom", from, to }
      : { choice: "custom", from: to, to: from };
  }
  const month = today.slice(0, 7);
  return {
    choice: "month",
    from: `${month}-01`,
    to: addDays(`${addMonths(month, 1)}-01`, -1),
  };
}
