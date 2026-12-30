// The small mark on earnings per share that are a company's adjusted ones, and what the official ones say.
import { isEstimate, isMarked } from "../shared/shown-eps.ts";
import type { Period } from "../shared/types.ts";
import { month, signed } from "./format.ts";

export const ADJ = "adj. ";

/** What stands before a change in earnings that is from a loss, and what it says for the pointer. */
export const LOSS = "L ";
export const FROM_LOSS = "From a loss: in percent of the loss a year before";

/** What stands before a figure of the last fiscal year, where others have the latest quarter's. */
export const YEAR = "FY ";

/** What stands before a figure per share as filed before a receipt's split, as long as no report tells whether the shares were split too. */
export const PRE_SPLIT = "pre-split ";
const splitTitle = ({ beforeSplit }: Period) =>
  (beforeSplit ? `As filed, before the split of ${month(beforeSplit)}. No report since tells whether the shares were split too` : "");

/** A period's change in earnings as it is written. */
export const changeText = ({ epsChange, epsFromLoss }: Pick<Period, "epsChange" | "epsFromLoss">) => (epsFromLoss ? LOSS : "") + signed(epsChange);

/** What the "~" says of a period's earnings. */
export const ESTIMATE = "~ Our estimate, from the profit and the number of shares";

/** Whether a period's earnings, and their change, are adjusted or estimated. */
export const markOf = (p: Period) => (isMarked(p) ? ADJ : isEstimate(p) ? "~" : "");
/** What stands before the earnings themselves. A change is between two on the same shares, so it has no word of the split. */
export const figureMark = (p: Period) => (p.beforeSplit ? PRE_SPLIT : "") + markOf(p);

/** `shown` says more of the adjusted figure, `official` what it is by the official ones. */
export const officially = (official: string, shown = "") => `Adjusted by the company${shown}. Official (GAAP): ${official}`;

const joined = (...texts: string[]) => texts.filter(Boolean).join(". ");
const kindTitle = (p: Period) => (isMarked(p) ? adjustedTitle(p) : isEstimate(p) ? ESTIMATE : "");
/** What the marks before a period's earnings say; "" where there are none. */
export const marksTitle = (p: Period): string => joined(kindTitle(p), splitTitle(p));
/** For pointing at a period's earnings, or their change. */
export const epsTitle = (p: Period): string => joined(kindTitle(p), !isMarked(p) && p.epsFromLoss ? FROM_LOSS : "", splitTitle(p));

function adjustedTitle(p: Period): string {
  const { before, eps, epsChange } = p.adjusted!;
  const official = eps === null ? "none" : `${isEstimate(p.adjusted!) ? "~" : ""}${eps.toFixed(2)}${epsChange === null ? "" : `, ${changeText(p.adjusted!)}`}`;
  return officially(official, `: ${p.eps!.toFixed(2)}, and ${before.toFixed(2)} the year before`);
}
