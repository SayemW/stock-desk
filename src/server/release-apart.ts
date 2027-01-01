// A quarter stands in two releases, its own and the one a year later. What they say of it is compared here.
import { daysBetween } from "../shared/periods.ts";
import { isSaidToo } from "../shared/release-eps.ts";
import type { Row } from "./adjusted.ts";

const YEAR = 365.25, NEAR = 11;

/** Texts without tables were read worse by the first two readers: it took a running total, or didn't know a row by its name. */
export const isInText = ({ how }: Pick<Row, "how">) => how.includes("In the text");
export const isFromText = (one: Pick<Row, "how">) => isInText(one) || one.how.endsWith("no row was found");

export const OPPOSITE = "not sure: a year later it has the other sign", FAR = "not sure: read in a text, and far from what the release a year apart says";
const isOpposite = (now: number, before: number) => Math.abs(now) >= 0.05 && Math.abs(now + before) < 0.0051;
const isFar = (now: number, before: number) => Math.abs(now - before) > Math.max(0.03, 0.1 * Math.abs(before)) + 1e-9;

/** What is doubted of a release `r` of a quarter and the one of a year `later`, and why. */
function doubtedOf(r: Row, later: Row): [Row, string][] {
  const { now } = r.adjusted, { before } = later.adjusted;
  if (now === null || before === null) return [];
  if (isOpposite(now, before)) return [[r, OPPOSITE], [later, OPPOSITE]];
  return isFar(now, before) ? [r, later].filter((one) => isFromText(one) && !(one === r && isSaidToo(one.how))).map((one) => [one, FAR]) : [];
}

/**
 * A quarter stands in its own release and in the one a year later. With the other sign there, one of them is misread,
 * and nobody knows which. Where they are far apart, what was read in a text gives way: a table is surer.
 */
export function withoutDoubted(rows: readonly Row[]): Row[] {
  const isYearLater = (r: Row, later: Row) => Math.abs(daysBetween(r.quarter!, later.quarter!) - YEAR) <= NEAR;
  const why = new Map(rows.flatMap((r) => rows.filter((later) => isYearLater(r, later)).flatMap((later) => doubtedOf(r, later))));
  // What a sentence says as well stays, without the year before: that can have been given anew, after a part was split off.
  return rows.map((r) => {
    const doubt = why.get(r);
    if (!doubt) return r;
    return doubt === FAR && isSaidToo(r.how) ? { ...r, adjusted: { now: r.adjusted.now, before: null } } : { ...r, adjusted: { now: null, before: null }, how: doubt };
  });
}

/** Whether something was taken from a row above; the figures it goes with are then on two footings, and don't add up. */
export const isDoubted = ({ how, adjusted }: Row) => how === OPPOSITE || how === FAR || (isSaidToo(how) && adjusted.before === null);
