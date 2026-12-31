// The quarters around the end of a fiscal year.
import { daysAfter, daysBetween } from "./periods.ts";

/** The last day of the quarter that is `count` after the one ending on `day`: a month's last day, or 13 weeks each. */
export function quarterAfter(day: string, count: number): string {
  const [year, month] = day.split("-").map(Number) as [number, number];
  const lastOf = (m: number) => new Date(Date.UTC(year, m, 0)).toISOString().slice(0, 10);
  return day === lastOf(month) ? lastOf(month + 3 * count) : daysAfter(day, 91 * count);
}

/** The last `count` quarters that ended at least `out` days before `today`, newest first, given the end of the newest year. */
export function fiscalQuarters(yearEnd: string, today: string, out: number, count: number): string[] {
  const after = [1, 2, 3, 4].filter((n) => daysBetween(quarterAfter(yearEnd, n), today) >= out).length;
  return Array.from({ length: count }, (_, n) => quarterAfter(yearEnd, after - n));
}
