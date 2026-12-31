// Whether what a company's releases said before a split is on the same shares as what they said after it. A split can be
// counted twice, or be none for the company itself, as where only the shares traded in America are put together anew.
import { daysBetween } from "./periods.ts";
import type { Split } from "./types.ts";

interface Said { quarter: string | null; filed: string; adjusted: { now: number | null; before: number | null } }
interface Rows<R extends Said> { rows: R[]; older: R[]; years: R[] }

/** Two figures this near each other are on the same shares, and so are those a few cents apart. */
const NEAR_TO = 1.35, CENTS = 0.03;
const YEAR = 365.25, NEAR = 11;

const isNear = (a: number, b: number) => a / b < NEAR_TO && b / a < NEAR_TO;

/** What a release said of its own period, and the one a year after it, once a split lay between; whether they are on the same shares. */
function pairsOver<R extends Said>({ date, ratio }: Split, rows: readonly R[]): { later: R; fits: boolean }[] {
  return rows.flatMap((later) => rows.flatMap((own): { later: R; fits: boolean }[] => {
    const { now } = own.adjusted, { before } = later.adjusted;
    if (!(own.filed < date && later.filed >= date) || Math.abs(daysBetween(own.quarter!, later.quarter!) - YEAR) > NEAR) return [];
    // Nothing, or the other sign, says nothing of the shares.
    if (!now || !before || now * before < 0) return [];
    if (Math.abs(now - before) <= CENTS || isNear(now, before)) return [{ later, fits: true }];
    // Apart by something else than the split, it's another reason, such as a part of the company that was sold.
    return isNear(now, before * ratio) || isNear(now * ratio, before) ? [{ later, fits: false }] : [];
  }));
}

/**
 * Without the figures that are on other shares than the rest. Where nothing from before a split fits what was said after it, all from
 * before it is left out, and `isOff`: a growth over that time is none. Where only one release doesn't fit, its year before is.
 * That takes in DuPont (DD), whose shares are right: a part went off by about the size of the split, and the figures from before are another company's.
 */
export function onSameShares<R extends Said>(splits: readonly Split[], all: Rows<R>): Rows<R> & { isOff: boolean } {
  let { rows, older, years } = all, isOff = false;
  for (const split of splits) {
    const pairs = [...pairsOver(split, [...rows, ...older].filter((r) => r.quarter)), ...pairsOver(split, years.filter((r) => r.quarter))];
    const wrong = new Set(pairs.filter((p) => !p.fits).map((p) => p.later));
    if (!wrong.size) continue;
    const isAll = pairs.every((p) => !p.fits);
    const right = (some: R[]) => (isAll ? some.filter((r) => r.filed >= split.date) : some.map((r) => (wrong.has(r) ? { ...r, adjusted: { ...r.adjusted, before: null } } : r)));
    [rows, older, years, isOff] = [right(rows), right(older), right(years), isOff || isAll];
  }
  return { rows, older, years, isOff };
}
