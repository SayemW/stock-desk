// The small mark on earnings per share that are a company's adjusted ones, and what the official ones say.
import { isMarked } from "../shared/shown-eps.ts";
import type { Period } from "../shared/types.ts";
import { signed } from "./format.ts";

export const ADJ = "adj. ";

/** What stands before a period's earnings: whether they are adjusted or estimated. */
export const markOf = (p: Period) => (isMarked(p) ? ADJ : p.epsEstimated ? "~" : "");

/** `shown` says more of the adjusted figure, `official` what it is by the official ones. */
export const officially = (official: string, shown = "") => `Adjusted by the company${shown}. Official (GAAP): ${official}`;

/** For pointing at a period's earnings; "" where they are the official ones. */
export function officialTitle(p: Period): string {
  if (!isMarked(p)) return "";
  const { before, eps, epsChange, epsEstimated } = p.adjusted!;
  const official = eps === null ? "none" : `${epsEstimated ? "~" : ""}${eps.toFixed(2)}${epsChange === null ? "" : `, ${signed(epsChange)}`}`;
  return officially(official, `: ${p.eps!.toFixed(2)}, and ${before.toFixed(2)} the year before`);
}
