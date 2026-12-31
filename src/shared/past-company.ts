// A company as it was known at the end of a day, today or a past one, made from its figures as filed. The app at home
// and the page with its ready-made files both go by this, so that a past day is the same in both.
import { companyOn, REPORT_TIME } from "./as-of.ts";
import { estimated } from "./eps-estimate.ts";
import { allFigures, type ShortFigures } from "./older-figures.ts";
import { inSingleShares } from "./share-units.ts";
import { officialOnly, withAdjusted, type Releases } from "./shown-eps.ts";
import type { Company, Financials, Period, YahooCount } from "./types.ts";
import { sharesNow } from "./usable-count.ts";

const DAY = 86_400_000;
/** An older count says nothing about the company now: a year's report and the time to file it. */
export const USED_FOR = 500 * DAY;

/** Yahoo's count, while it can be used. On a past `day` it has to have been out: its own day is the end of a quarter. */
export function countOn(count: YahooCount | null | undefined, day?: string, now = day ? Date.parse(day) : Date.now()): number | null {
  if (!count) return null;
  const age = now - Date.parse(count.day);
  return age > USED_FOR || (day && age < REPORT_TIME * DAY) ? null : count.shares;
}

/** Figures as filed, as they were known by a past `day`. SEC's share count comes before Yahoo's, and earnings per share are estimated where none are filed. The unit of a count is told by all its figures: by the few known on an early day it often can't be. */
export function companyFrom(filed: Company, count: YahooCount | null | undefined, day?: string): Company {
  const single = inSingleShares(filed), company = day ? companyOn(single, day) : single, counted = { ...company, shares: sharesNow(company, day ?? new Date().toISOString().slice(0, 10)) ?? countOn(count, day) };
  return estimated(counted, counted);
}

type FiledEps = Pick<Period, "end" | "eps" | "epsChange" | "epsDerived" | "epsFromLoss">;

/** Undefined where no estimate stands in the place of a filed figure. */
export function filedBeside({ quarters, years }: Company, shown: Company): CompanyFile["filed"] {
  const under = (filed: readonly Period[], now: readonly Period[]) => filed.flatMap(({ end, eps, epsChange, epsDerived, epsFromLoss }, i): FiledEps[] =>
    (eps !== null && now[i]!.epsEstimated ? [{ end, eps, epsChange, epsDerived, ...(epsFromLoss && { epsFromLoss }) }] : []));
  const found = { quarters: under(quarters, shown.quarters), years: under(years, shown.years) };
  return found.quarters.length + found.years.length ? found : undefined;
}

/** What a stock's file has of its company. */
export interface CompanyFile {
  /** As it's shown today: with estimates, and by its adjusted earnings. Null for a stock that SEC has no figures of. */
  company: Company | null;
  /** The quarters and years from before the company's own; null until they are stored. */
  older: ShortFigures | null;
  /** The company's own earnings per share as filed, where today estimates stand in their place. A past day may have had others, or none. */
  filed?: Record<"quarters" | "years", FiledEps[]>;
  /** Yahoo's count of the shares, for the days for which SEC has none. */
  yahooCount?: YahooCount;
}

/** The releases that the adjusted earnings shown today are from. */
function releasesOf({ quarters, years, trailing }: Pick<Company, "quarters" | "years" | "trailing">): Releases {
  const rows = (periods: readonly Period[]) => periods.flatMap(({ end, eps, adjusted }) => (adjusted && eps !== null ? [{ end, now: eps, before: adjusted.before, filed: adjusted.filed }] : []));
  const growth = trailing?.eps?.official === undefined ? null : trailing.eps;
  return { quarters: rows(quarters), older: [], years: rows(years), growth };
}

/** Without the estimates, and with what was filed where they stand. */
function asFiled(shown: Company, filed: CompanyFile["filed"]): Company {
  const company = officialOnly(shown);
  const back = (periods: readonly Period[], own: readonly FiledEps[] = []) => periods.map((period) => {
    if (!period.epsEstimated) return period;
    const bare: Period = { ...period, eps: null, epsChange: null };
    delete bare.epsEstimated;
    delete bare.epsFromLoss;
    return { ...bare, ...own.find((f) => f.end === bare.end) };
  });
  return { ...company, quarters: back(company.quarters, filed?.quarters), years: back(company.years, filed?.years) };
}

/** The company of a file by a past `day`. */
export function pastCompany({ company, filed, yahooCount }: CompanyFile, day: string): Company | null {
  return company && withAdjusted(companyFrom(asFiled(company, filed), yahooCount, day), releasesOf(company), day);
}

/** `all` quarters and years as filed, cut to those known by a past `day`, with the same estimates as the company itself has then. */
export function figuresFrom(all: Financials, filed: Company, count: YahooCount | null | undefined, day: string): Financials {
  const { quarters, years } = companyOn({ ...filed, quarters: all.quarters, years: all.years }, day);
  return estimated({ ...all, quarters, years, missing: all.missing?.filter((m) => m.filed <= day) }, companyFrom(filed, count, day));
}

/** All its quarters and years by then, the older ones too; null where the file lacks those. */
export function pastFigures({ company, older, filed, yahooCount }: CompanyFile, day: string): Financials | null {
  if (!company || !older) return null;
  const own = asFiled(company, filed), all = officialOnly(allFigures(own, older));
  return withAdjusted(figuresFrom(all, own, yahooCount, day), releasesOf(allFigures(company, older)), day);
}
